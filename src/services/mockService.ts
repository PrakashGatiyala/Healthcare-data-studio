import type {
  AnalyticsResult,
  CanonicalField,
  CanonicalFields,
  CanonicalRow,
  DuplicateEvidence,
  FieldChange,
  MatchEvidence,
  ProcessingIssue,
  ProcessingStage,
  QuarantineRecord,
  ReviewCase,
  SilverValidation,
  Source,
  SurvivorshipDecision,
  ConnectorDefinition,
  ConnectorId,
  ConnectorScan,
  DataRow,
  ExtractInspection,
  GoldRecord,
  MasterRecord,
  PrivacyOptions,
  PrivacyResult,
  PrivacyFinding,
  PrivacyTransformation,
  PrivacyValidation,
  ProcessingResult,
  SourceFile,
} from "../types";

// Replace these browser-only operations with REST calls when a backend is available.
// Synthetic records and questions stay in this module's in-memory workflow.
const delay = () => new Promise<void>((resolve) => setTimeout(resolve, 500));
export const formatNumber = (value: number) => value.toLocaleString();
export const formatSize = (bytes: number) =>
  bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`;
const unique = <T>(values: T[]) => [...new Set(values)];

// These platform-to-feed assignments are illustrative, not real integrations.
export const CONNECTORS: ConnectorDefinition[] = [
  {
    id: "salesforce",
    name: "Salesforce",
    source: "EHR",
    description: "Patient, provider and encounter records",
    extracts: ["ehr_synthetic.csv", "ehr_corrupted.json"],
  },
  {
    id: "siebel",
    name: "Oracle Siebel",
    source: "Claims",
    description: "Medical claims and practice attribution",
    extracts: ["claims_synthetic.csv", "claims_unsupported.xml"],
  },
  {
    id: "sap",
    name: "SAP",
    source: "Pharmacy",
    description: "Medication dispense history",
    extracts: ["pharmacy_synthetic.csv"],
  },
];

export function summarizeInspections(inspections: ExtractInspection[]) {
  return {
    checked: inspections.length,
    valid: inspections.filter((file) => file.status === "valid").length,
    corrupted: inspections.filter((file) => file.status === "corrupted").length,
    unsupported: inspections.filter((file) => file.status === "unsupported")
      .length,
    records: inspections.reduce((sum, file) => sum + file.recordCount, 0),
  };
}

export async function connectSource(connectorId: ConnectorId): Promise<void> {
  await delay();
  if (!CONNECTORS.some((connector) => connector.id === connectorId)) {
    throw new Error("Unknown source connector.");
  }
}

// A small CSV parser that handles quoted commas, escaped quotes and multiline fields.
export function parseCsv(text: string): DataRow[] {
  const rows: string[][] = [];
  let row: string[] = [],
    field = "",
    quoted = false,
    closedQuote = false;
  const pushRow = () => {
    row.push(field);
    if (row.some((value) => value.trim() !== "")) rows.push(row);
    row = [];
    field = "";
    closedQuote = false;
  };
  const input = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < input.length; i++) {
    const char = input[i];
    if (quoted) {
      if (char === '"' && input[i + 1] === '"') {
        field += '"';
        i++;
      } else if (char === '"') {
        quoted = false;
        closedQuote = true;
      } else field += char;
    } else if (char === '"') {
      if (field || closedQuote) throw new Error("Invalid quote in CSV field.");
      quoted = true;
    } else if (char === ",") {
      row.push(field);
      field = "";
      closedQuote = false;
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && input[i + 1] === "\n") i++;
      pushRow();
    } else if (closedQuote) {
      if (!/\s/.test(char))
        throw new Error("Unexpected text after a quoted CSV field.");
    } else field += char;
  }
  if (quoted) throw new Error("CSV contains an unclosed quoted field.");
  if (field || row.length) pushRow();
  if (rows.length < 2)
    throw new Error("CSV needs a header and at least one data row.");
  const headers = rows[0].map((value) => value.trim());
  if (
    headers.some((value) => !value) ||
    new Set(headers).size !== headers.length
  ) {
    throw new Error("CSV column names must be nonempty and unique.");
  }
  return rows.slice(1).map((values, index) => {
    if (values.length !== headers.length)
      throw new Error(
        `CSV row ${index + 2} has ${values.length} fields; expected ${headers.length}.`,
      );
    return Object.fromEntries(headers.map((key, i) => [key, values[i]]));
  });
}

export function parseDataset(text: string, filename: string): DataRow[] {
  if (/\.csv$/i.test(filename)) return parseCsv(text);
  if (!/\.json$/i.test(filename))
    throw new Error(
      "Unsupported extract format. Supported formats: CSV and JSON.",
    );
  let parsed: unknown;
  try {
    parsed = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    throw new Error("JSON is not valid. Check its syntax and try again.");
  }
  const object =
    parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as DataRow)
      : null;
  const records: unknown[] = Array.isArray(parsed)
    ? parsed
    : object && Array.isArray(object.entry)
      ? object.entry
      : object && Array.isArray(object.records)
        ? object.records
        : object
          ? [object]
          : [];
  if (
    !records.length ||
    records.some(
      (value) =>
        !value ||
        typeof value !== "object" ||
        Array.isArray(value) ||
        !Object.keys(value).length,
    )
  ) {
    throw new Error(
      "JSON must contain nonempty record objects (an array, object, or records/entry array).",
    );
  }
  return records as DataRow[];
}

export async function scanSource(
  connectorId: ConnectorId,
): Promise<ConnectorScan> {
  await delay();
  const connector = CONNECTORS.find((item) => item.id === connectorId);
  if (!connector) throw new Error("Unknown source connector.");
  const results = await Promise.all(
    connector.extracts.map(async (name) => {
      let text: string;
      try {
        const response = await fetch(
          `${import.meta.env?.BASE_URL || "/"}sample-data/${name}`,
        );
        if (
          !response.ok ||
          response.headers.get("content-type")?.includes("text/html")
        ) {
          throw new Error("Extract unavailable");
        }
        text = await response.text();
      } catch {
        // Retrieval failures fail the scan; they are not reported as corrupt data.
        throw new Error(
          `Could not retrieve ${name} from ${connector.name}'s demo extracts. Recheck to retry.`,
        );
      }
      const id = `${connectorId}:${name}`;
      const size = new TextEncoder().encode(text).length;
      const inspection: ExtractInspection = {
        id,
        connectorId,
        name,
        size,
        status: "valid",
        recordCount: 0,
        reason: "CSV/JSON parsing passed. Ready for Bronze.",
      };
      if (!/\.(csv|json)$/i.test(name)) {
        return {
          inspection: {
            ...inspection,
            status: "unsupported" as const,
            reason:
              "Unsupported format. Only CSV and JSON extracts are accepted.",
          },
          file: null,
        };
      }
      try {
        const rows = parseDataset(text, name);
        const file: SourceFile = {
          id,
          connectorId,
          source: connector.source,
          name,
          size,
          rows,
        };
        return {
          inspection: { ...inspection, recordCount: rows.length },
          file,
        };
      } catch (error) {
        return {
          inspection: {
            ...inspection,
            status: "corrupted" as const,
            reason:
              error instanceof Error
                ? error.message
                : "The extract could not be parsed.",
          },
          file: null,
        };
      }
    }),
  );
  return {
    inspections: results.map((result) => result.inspection),
    files: results.flatMap((result) => (result.file ? [result.file] : [])),
  };
}

export async function ingestBronze(files: SourceFile[]) {
  await delay();
  if (!files.length)
    throw new Error(
      "Connect a source and complete its checks with at least one valid extract first.",
    );
}

const sourcePriority: Record<Source, number> = {
  EHR: 0,
  Claims: 1,
  Pharmacy: 2,
};
const collapse = (value: string) => value.trim().replace(/\s+/g, " ");
const normalizeKey = (value: string) =>
  value
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
const aliases: Record<CanonicalField, string[]> = {
  patient_id: ["patient_id", "patientid", "patient_identifier"],
  patient_name: ["full_name__c", "patient_name", "name", "full_name"],
  dob: ["birth_date__c", "dob", "date_of_birth", "birth_date"],
  phone: ["phone", "phone_number"],
  email: ["email__c", "email"],
  diagnosis: ["diagnosis", "diagnosis_code"],
  practice: ["practice", "practice_name", "provider_practice"],
  claim_id: ["claim_id"],
  amount: ["amount", "claim_amount"],
  rx_id: ["rx_id"],
  medication: ["medication", "drug", "drug_name"],
  dispense_date: ["dispense_date", "event_date", "date"],
};

export const CANONICAL_SCHEMA = [
  {
    Field: "patient_id",
    Type: "string",
    Required: "All feeds",
    Rule: "Nonempty; trim and uppercase; never infer from name",
    Mapping: "All connectors: patient_id",
  },
  {
    Field: "patient_name",
    Type: "string | null",
    Required: "Optional",
    Rule: "Trim/collapse whitespace; preserve display spelling",
    Mapping: "Salesforce: Full_Name__c; Siebel/SAP: patient_name",
  },
  {
    Field: "dob",
    Type: "ISO date | null",
    Required: "Optional; valid when supplied",
    Rule: "YYYY-MM-DD or YYYY/MM/DD; real calendar date; not future",
    Mapping: "Salesforce: Birth_Date__c; Siebel/SAP: dob",
  },
  {
    Field: "phone",
    Type: "string | null",
    Required: "Optional",
    Rule: "10-digit US → +1; explicit international +8–15 digits; invalid → null + warning",
    Mapping: "All connectors: phone",
  },
  {
    Field: "email",
    Type: "string | null",
    Required: "Optional",
    Rule: "Trim/lowercase; basic syntax check; invalid → null + warning",
    Mapping: "Salesforce: Email__c; Siebel/SAP: email",
  },
  {
    Field: "diagnosis / practice",
    Type: "string | null",
    Required: "Optional",
    Rule: "Diagnosis uppercase; practice whitespace collapsed; no clinical code certification",
    Mapping: "Salesforce/Siebel: diagnosis, practice",
  },
  {
    Field: "claim_id / amount",
    Type: "string / number",
    Required: "Claims only",
    Rule: "Nonempty claim key; finite nonnegative decimal amount, at most 2 decimal places",
    Mapping: "Oracle Siebel: claim_id, amount",
  },
  {
    Field: "rx_id / medication / dispense_date",
    Type: "string / string / ISO date",
    Required: "Pharmacy only",
    Rule: "Nonempty Rx key and medication; valid event date; label casing only",
    Mapping: "SAP: rx_id, medication, dispense_date",
  },
  {
    Field: "sourceRecordId / source / connectorId / extract / rowNumber",
    Type: "provenance",
    Required: "All feeds",
    Rule: "Native key = patient_id (EHR), claim_id (Claims), rx_id (Pharmacy); retain immutable row locator",
    Mapping: "Source native key + connector/extract/row metadata",
  },
];
export const MASTER_SCHEMA = [
  {
    Field: "id / patientId / patientIds",
    Type: "string / string / string[]",
    Required: "Yes",
    Rule: "Unique master ID; surviving patient ID plus all approved aliases",
    Mapping: "Retained canonical patient IDs",
  },
  {
    Field: "name / dob / phone / email",
    Type: "string (empty if absent)",
    Required: "Optional",
    Rule: "Valid EHR → Claims → Pharmacy; native key breaks ties; selection evidence retained",
    Mapping: "Canonical patient_name, dob, phone, email",
  },
  {
    Field: "diagnosis / practices / medications",
    Type: "string[]",
    Required: "Arrays; may be empty",
    Rule: "Distinct normalized labels; no invented clinical equivalence",
    Mapping: "Retained canonical source values",
  },
  {
    Field: "claims[]",
    Type: "id, amount, diagnosis, practice, provenance[]",
    Required: "Array; may be empty",
    Rule: "Preserve distinct accepted claims, including different claims on the same patient",
    Mapping: "Retained Claims rows",
  },
  {
    Field: "events[]",
    Type: "id, medication, date, provenance[]",
    Required: "Array; may be empty",
    Rule: "Preserve distinct Rx events; do not collapse repeat dispensing",
    Mapping: "Retained Pharmacy rows",
  },
  {
    Field: "sources / sourceRecords / canonicalRowIds / confidence",
    Type: "provenance + heuristic score",
    Required: "Yes",
    Rule: "All retained inputs accounted for; duplicate locators remain traceable; score is not clinical probability",
    Mapping: "Canonical row locators, duplicate evidence and review decisions",
  },
];
export const SILVER_STEPS: Omit<
  ProcessingStage,
  "inputCount" | "outputCount" | "inputUnit" | "outputUnit" | "summary"
>[] = [
  {
    id: "schema",
    title: "Preprocessing & schema standardization",
    rules: [
      "Map source field aliases into a canonical record without cleaning its values yet.",
      "Attach connector, feed, native record key, extract and original row locator. Unmapped columns stay in the raw snapshot.",
    ],
  },
  {
    id: "cleansing",
    title: "Data cleansing & normalization",
    rules: [
      "Trim/collapse whitespace; lowercase email; uppercase diagnosis and patient ID; normalize supported phones and year-first dates.",
      "Normalize medication label casing against this demo's label list; this is not clinical terminology mapping.",
      "Quarantine missing required keys, invalid supplied dates or invalid claim amounts. Set invalid optional contacts to null and record warnings.",
    ],
  },
  {
    id: "deduplication",
    title: "Record deduplication",
    rules: [
      "Group by connector + feed + native record key, then compare the entire normalized canonical payload.",
      "Keep one identical record and retain every duplicate's provenance. Quarantine all records sharing a key with conflicting payloads.",
      "Different claim/Rx IDs remain distinct events even when their patient and medication match.",
    ],
  },
  {
    id: "matching",
    title: "Patient identity matching",
    rules: [
      "Link shared patient IDs when supplied DOB values do not conflict. Missing DOB alone does not contradict an ID link.",
      "Separate shared IDs with conflicting DOBs and require review. Different IDs with name similarity ≥75 enter the queue with DOB evidence.",
      "Candidate score = name similarity +10 for an equal supplied DOB, capped at 99. Name similarity alone never triggers an automatic merge.",
    ],
  },
  {
    id: "survivorship",
    title: "Survivorship & master record merge",
    rules: [
      "Select valid demographics/contact values from EHR, then Claims, then Pharmacy. Native record ID breaks source ties; no recency is inferred.",
      "Retain distinct diagnoses, practices, claims and medication events. Preserve input locators and duplicate provenance.",
      "Approved reviews join master groups; rejected reviews keep them separate. Undo rebuilds from the original retained rows.",
    ],
  },
];

function compareRows(a: CanonicalRow, b: CanonicalRow) {
  return (
    sourcePriority[a.source] - sourcePriority[b.source] ||
    a.sourceRecordId.localeCompare(b.sourceRecordId) ||
    a.connectorId.localeCompare(b.connectorId) ||
    a.extract.localeCompare(b.extract) ||
    a.rowNumber - b.rowNumber
  );
}
function validDate(value: string): string | null {
  const iso = value.replaceAll("/", "-");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const date = new Date(`${iso}T00:00:00Z`);
  return Number.isFinite(date.getTime()) &&
    date.toISOString().slice(0, 10) === iso &&
    iso <= new Date().toISOString().slice(0, 10)
    ? iso
    : null;
}
function normalizedPhone(value: string): string | null {
  if (!/^[+\d\s().-]+$/.test(value)) return null;
  if (
    (value.match(/\+/g)?.length || 0) > 1 ||
    (value.includes("+") && !value.startsWith("+"))
  )
    return null;
  const digits = value.replace(/\D/g, "");
  if (value.startsWith("+") && /^[1-9]\d{7,14}$/.test(digits))
    return `+${digits}`;
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith("1")) return `+${digits}`;
  return null;
}
function nameSimilarity(a: string, b: string) {
  a = a.toLowerCase().replace(/[^a-z0-9]/g, "");
  b = b.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (!a || !b) return 0;
  const distances = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let previous = distances[0];
    distances[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const saved = distances[j];
      distances[j] = Math.min(
        distances[j] + 1,
        distances[j - 1] + 1,
        previous + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      previous = saved;
    }
  }
  return Math.round(
    (1 - distances[b.length] / Math.max(a.length, b.length)) * 100,
  );
}

function canonicalize(
  file: SourceFile,
  raw: DataRow,
  index: number,
  issues: ProcessingIssue[],
): CanonicalRow {
  const id = `${file.connectorId}:${file.name}:${index + 1}`;
  const mappings: CanonicalRow["mappings"] = [];
  const entries = Object.entries(raw);
  const fields = Object.fromEntries(
    Object.entries(aliases).map(([field, names]) => {
      const entry = names
        .map((name) => entries.find(([key]) => normalizeKey(key) === name))
        .find(Boolean);
      if (entry)
        mappings.push({
          sourceField: entry[0],
          canonicalField: field as CanonicalField,
        });
      const value = entry?.[1];
      if (
        value !== undefined &&
        value !== null &&
        typeof value !== "string" &&
        typeof value !== "number"
      ) {
        issues.push({
          rowId: id,
          field,
          code: "type",
          severity: [
            "patient_id",
            "dob",
            "claim_id",
            "amount",
            "rx_id",
            "medication",
            "dispense_date",
          ].includes(field)
            ? "error"
            : "warning",
          message: `${field} must be a scalar source value; received an object or boolean.`,
        });
      }
      return [
        field,
        typeof value === "string"
          ? value
          : typeof value === "number"
            ? String(value)
            : null,
      ];
    }),
  ) as unknown as CanonicalFields;
  const native =
    file.source === "EHR"
      ? fields.patient_id
      : file.source === "Claims"
        ? fields.claim_id
        : fields.rx_id;
  return {
    id,
    connectorId: file.connectorId,
    source: file.source,
    extract: file.name,
    rowNumber: index + 1,
    sourceRecordId: native?.trim() || "",
    raw: structuredClone(raw),
    fields,
    mappings,
  };
}
function cleanse(
  row: CanonicalRow,
  changes: FieldChange[],
  issues: ProcessingIssue[],
): CanonicalRow {
  const fields = { ...row.fields };
  const addIssue = (
    field: string,
    code: ProcessingIssue["code"],
    severity: ProcessingIssue["severity"],
    message: string,
  ) => issues.push({ rowId: row.id, field, code, severity, message });
  const set = (
    field: CanonicalField,
    value: string | number | null,
    rule: string,
  ) => {
    if (fields[field] !== value) {
      changes.push({
        rowId: row.id,
        patientId: row.fields.patient_id?.trim().toUpperCase() || "Missing ID",
        field,
        before: fields[field],
        after: value,
        rule,
      });
      Object.assign(fields, { [field]: value });
    }
  };
  for (const field of Object.keys(fields) as CanonicalField[]) {
    const value = fields[field];
    if (typeof value === "string")
      set(
        field,
        collapse(value) || null,
        "Trim leading/trailing whitespace; collapse repeated whitespace; blank → null",
      );
  }
  if (fields.patient_id)
    set(
      "patient_id",
      fields.patient_id.toUpperCase(),
      "Uppercase patient identifier",
    );
  if (fields.diagnosis)
    set(
      "diagnosis",
      fields.diagnosis.toUpperCase(),
      "Uppercase diagnosis label (not clinical code validation)",
    );
  for (const field of ["dob", "dispense_date"] as const) {
    if (!fields[field]) continue;
    const date = validDate(fields[field]);
    if (date)
      set(
        field,
        date,
        "Normalize a real, nonfuture year-first date to YYYY-MM-DD",
      );
    else
      addIssue(
        field,
        "date",
        "error",
        `${field}: invalid, future or ambiguous date '${fields[field]}'; expected YYYY-MM-DD or YYYY/MM/DD.`,
      );
  }
  if (fields.phone) {
    const value = normalizedPhone(fields.phone);
    if (!value)
      addIssue(
        "phone",
        "contact",
        "warning",
        "Invalid optional phone omitted; no country or missing digits inferred beyond the stated US-format demo rule.",
      );
    set(
      "phone",
      value,
      value
        ? "Normalize supported phone punctuation and country prefix"
        : "Invalid optional phone → null",
    );
  }
  if (fields.email) {
    const value = fields.email.toLowerCase();
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value))
      set("email", value, "Lowercase email after whitespace trimming");
    else {
      addIssue(
        "email",
        "contact",
        "warning",
        "Invalid optional email omitted; source row remains eligible.",
      );
      set("email", null, "Invalid optional email → null");
    }
  }
  if (fields.medication) {
    const labels: Record<string, string> = {
      metformin: "Metformin",
      semaglutide: "Semaglutide",
      lisinopril: "Lisinopril",
      empagliflozin: "Empagliflozin",
      insulin: "Insulin",
      amlodipine: "Amlodipine",
    };
    set(
      "medication",
      labels[fields.medication.toLowerCase()] || fields.medication,
      "Normalize known demo medication label casing; no therapy equivalence inferred",
    );
  }
  const required: CanonicalField[] = [
    "patient_id",
    ...(row.source === "Claims"
      ? (["claim_id", "amount"] as const)
      : row.source === "Pharmacy"
        ? (["rx_id", "medication", "dispense_date"] as const)
        : []),
  ];
  for (const field of required)
    if (fields[field] === null)
      addIssue(
        field,
        "required",
        "error",
        `${field} is required for ${row.source} records.`,
      );
  if (fields.amount !== null) {
    const value = String(fields.amount);
    if (/^\d+(?:\.\d{1,2})?$/.test(value) && Number.isFinite(Number(value)))
      set(
        "amount",
        Number(value),
        "Parse a finite nonnegative amount with at most two decimal places",
      );
    else
      addIssue(
        "amount",
        "amount",
        "error",
        `Invalid claim amount '${value}'; expected a finite nonnegative decimal.`,
      );
  }
  return {
    ...row,
    fields,
    sourceRecordId:
      row.source === "EHR"
        ? fields.patient_id || ""
        : row.source === "Claims"
          ? fields.claim_id || ""
          : fields.rx_id || "",
  };
}

function buildMasters(
  groups: {
    id: string;
    patientId: string;
    rows: CanonicalRow[];
    confidence: number;
  }[],
  duplicates: DuplicateEvidence[],
) {
  const survivorship: SurvivorshipDecision[] = [];
  const records = groups.map((group): MasterRecord => {
    const rows = [...group.rows].sort(compareRows);
    const selected = { name: "", dob: "", phone: "", email: "" };
    for (const field of ["name", "dob", "phone", "email"] as const) {
      const canonicalField = field === "name" ? "patient_name" : field;
      const candidates = rows
        .filter((row) => row.fields[canonicalField])
        .map((row) => ({
          value: row.fields[canonicalField]!,
          source: row.source,
          rowId: row.id,
          sourceRecordId: row.sourceRecordId,
        }));
      selected[field] = candidates[0]?.value || "";
      survivorship.push({
        masterId: group.id,
        patientId: group.patientId,
        field,
        candidates,
        value: selected[field],
        winnerRowId: candidates[0]?.rowId || null,
        reason: candidates.length
          ? `Valid ${candidates[0].source} value wins: EHR → Claims → Pharmacy; native record ID breaks source ties.`
          : "No valid supplied value; field remains absent.",
      });
    }
    const provenance = (row: CanonicalRow) =>
      [
        row.id,
        ...duplicates
          .filter((item) => item.retainedRowId === row.id)
          .map((item) => item.duplicateRowId),
      ].sort();
    const labels = (field: "diagnosis" | "practice" | "medication") =>
      unique(
        rows
          .map((row) => row.fields[field])
          .filter((value): value is string => !!value),
      ).sort();
    return {
      id: group.id,
      patientId: group.patientId,
      ...selected,
      diagnosis: labels("diagnosis"),
      practices: labels("practice"),
      medications: labels("medication"),
      claims: rows
        .filter((row) => row.source === "Claims")
        .map((row) => ({
          id: row.fields.claim_id!,
          amount:
            typeof row.fields.amount === "number" ? row.fields.amount : null,
          diagnosis: row.fields.diagnosis || "",
          practice: row.fields.practice || "",
          provenance: provenance(row),
        })),
      events: rows
        .filter((row) => row.source === "Pharmacy")
        .map((row) => ({
          id: row.fields.rx_id!,
          medication: row.fields.medication!,
          date: row.fields.dispense_date!,
          provenance: provenance(row),
        })),
      sources: unique(rows.map((row) => row.source)),
      sourceRecords: rows.flatMap(provenance).sort(),
      canonicalRowIds: rows.map((row) => row.id),
      patientIds: unique(rows.map((row) => row.fields.patient_id!)).sort(),
      confidence: group.confidence,
    };
  });
  return { records, survivorship };
}

export function validateSilver(result: ProcessingResult): SilverValidation[] {
  const quarantinedIds = new Set(result.quarantine.map(({ row }) => row.id));
  const rowIssues = (codes: ProcessingIssue["code"][]) =>
    unique(
      result.issues
        .filter(
          (issue) => issue.severity === "error" && codes.includes(issue.code),
        )
        .map((issue) => issue.rowId),
    );
  const rowCheck = (
    id: string,
    rule: string,
    codes: ProcessingIssue["code"][],
  ): SilverValidation => {
    const acceptedInvalid = result.retainedRows
      .filter((row) => {
        const fields = row.fields;
        if (
          codes.includes("required") &&
          (!fields.patient_id ||
            !row.sourceRecordId ||
            (row.source === "Claims" &&
              (!fields.claim_id || typeof fields.amount !== "number")) ||
            (row.source === "Pharmacy" &&
              (!fields.rx_id || !fields.medication || !fields.dispense_date)))
        )
          return true;
        if (
          codes.includes("date") &&
          [fields.dob, fields.dispense_date].some(
            (value) => value && !validDate(value),
          )
        )
          return true;
        if (
          codes.includes("amount") &&
          fields.amount !== null &&
          (typeof fields.amount !== "number" ||
            !Number.isFinite(fields.amount) ||
            fields.amount < 0)
        )
          return true;
        return false;
      })
      .map((row) => row.id);
    const invalid = unique([...rowIssues(codes), ...acceptedInvalid]),
      leaked = invalid.filter((rowId) => !quarantinedIds.has(rowId));
    return {
      id,
      rule,
      severity: "blocking",
      population: result.inputCount,
      issueCount: invalid.length,
      status: leaked.length
        ? "blocked"
        : invalid.length
          ? "quarantined"
          : "pass",
      disposition: leaked.length
        ? `${leaked.length} invalid rows were not quarantined.`
        : invalid.length
          ? `${invalid.length} invalid source rows quarantined; valid rows can publish.`
          : "All checked rows satisfy this rule.",
    };
  };
  const publishedRows = result.records.flatMap(
    (record) => record.canonicalRowIds,
  );
  const retainedIds = new Set(result.retainedRows.map((row) => row.id));
  const retainedById = new Map(result.retainedRows.map((row) => [row.id, row]));
  const provenanceErrors = result.records.filter(
    (record) =>
      !record.canonicalRowIds.length ||
      record.sourceRecords.length < record.canonicalRowIds.length ||
      record.canonicalRowIds.some((id) => !retainedIds.has(id)) ||
      result.duplicates.some(
        (duplicate) =>
          record.canonicalRowIds.includes(duplicate.retainedRowId) &&
          !record.sourceRecords.includes(duplicate.duplicateRowId),
      ) ||
      record.canonicalRowIds.some((id) => !record.sourceRecords.includes(id)) ||
      result.survivorship.filter((item) => item.masterId === record.id)
        .length !== 4 ||
      result.survivorship.some(
        (item) =>
          item.masterId === record.id &&
          !!item.value &&
          (!item.winnerRowId ||
            !record.canonicalRowIds.includes(item.winnerRowId) ||
            retainedById.get(item.winnerRowId)?.fields[
              item.field === "name" ? "patient_name" : item.field
            ] !== item.value ||
            record[item.field] !== item.value),
      ),
  ).length;
  const allIds = new Set(result.canonicalRows.map((row) => row.id));
  const partitionIds = [
    ...retainedIds,
    ...result.duplicates.map((item) => item.duplicateRowId),
    ...quarantinedIds,
  ];
  const hasReconciliationError =
    result.canonicalRows.length !== result.inputCount ||
    result.duplicateCount !== result.duplicates.length ||
    partitionIds.length !== allIds.size ||
    new Set(partitionIds).size !== allIds.size ||
    partitionIds.some((id) => !allIds.has(id)) ||
    result.inputCount !==
      result.retainedRows.length +
        result.duplicates.length +
        result.quarantine.length ||
    publishedRows.length !== result.retainedRows.length ||
    new Set(publishedRows).size !== retainedIds.size ||
    publishedRows.some((id) => !retainedIds.has(id));
  const requiredErrors =
    result.records.filter(
      (record) =>
        !record.id || !record.patientId || !record.sourceRecords.length,
    ).length +
    result.records.length -
    new Set(result.records.map((record) => record.id)).size;
  const unresolved = result.reviews.filter((review) => !review.decision).length;
  const contradicted = result.reviews.filter(
    (review) =>
      review.decision === "rejected" &&
      result.records.some((record) => {
        const left = result.baseRecords.find(
          (item) => item.id === review.leftId,
        )!;
        const right = result.baseRecords.find(
          (item) => item.id === review.rightId,
        )!;
        return (
          left.canonicalRowIds.some((id) =>
            record.canonicalRowIds.includes(id),
          ) &&
          right.canonicalRowIds.some((id) =>
            record.canonicalRowIds.includes(id),
          )
        );
      }),
  ).length;
  const warnings = result.issues.filter(
    (issue) => issue.severity === "warning",
  ).length;
  const gate = (
    id: string,
    rule: string,
    population: number,
    issueCount: number,
    pass: string,
    fail: string,
  ): SilverValidation => ({
    id,
    rule,
    severity: "blocking",
    population,
    issueCount,
    status: issueCount ? "blocked" : "pass",
    disposition: issueCount ? fail : pass,
  });
  return [
    rowCheck("schema", "Required canonical keys & scalar types", [
      "required",
      "type",
    ]),
    rowCheck("dates", "Supplied dates are real, unambiguous & nonfuture", [
      "date",
    ]),
    rowCheck("amounts", "Claim amounts are valid nonnegative decimals", [
      "amount",
    ]),
    rowCheck("duplicate-conflicts", "Conflicting payloads under a source key", [
      "duplicate_conflict",
    ]),
    gate(
      "unique-keys",
      "Retained source keys are unique",
      result.retainedRows.length,
      result.retainedRows.length -
        new Set(
          result.retainedRows.map(
            (row) => `${row.connectorId}:${row.source}:${row.sourceRecordId}`,
          ),
        ).size,
      `${result.duplicateCount} identical duplicates removed; duplicate provenance retained.`,
      "Duplicate native keys remain in accepted rows.",
    ),
    {
      id: "contacts",
      rule: "Optional contact format checks",
      severity: "warning",
      population: result.inputCount,
      issueCount: warnings,
      status: warnings ? "warning" : "pass",
      disposition: warnings
        ? `${warnings} optional source-field issues logged; invalid values omitted.`
        : "No optional-field warnings.",
    },
    gate(
      "reviews",
      "Identity reviews resolved",
      result.reviews.length,
      unresolved,
      "All identity candidates have an explicit decision.",
      "Approve or reject each candidate before publication.",
    ),
    gate(
      "decisions",
      "Steward decisions are mutually consistent",
      result.reviews.length,
      contradicted,
      "No rejected pair was merged through another approval.",
      "Conflicting decisions join a rejected pair. Undo an approval or revise the rejection.",
    ),
    gate(
      "masters",
      "Required master fields & unique master IDs",
      result.records.length,
      requiredErrors + (result.records.length ? 0 : 1),
      "Every output master has its required fields.",
      "No masters, missing required fields or duplicate master IDs.",
    ),
    gate(
      "provenance",
      "Field winners and source provenance are traceable",
      result.records.length,
      provenanceErrors,
      "Each master and selected field traces to accepted source rows.",
      "A master or selected field has missing provenance.",
    ),
    gate(
      "reconciliation",
      "Input, quarantine, duplicates & master inputs reconcile",
      result.inputCount,
      Number(hasReconciliationError),
      `${result.inputCount} input = ${result.quarantine.length} quarantined + ${result.duplicateCount} duplicate + ${result.retainedRows.length} retained source rows.`,
      "Source-row counts or master membership do not reconcile.",
    ),
  ];
}
export function canPublishSilver(result: ProcessingResult | null): boolean {
  return (
    !!result &&
    result.records.length > 0 &&
    validateSilver(result).every((check) => check.status !== "blocked")
  );
}
export async function publishSilverResult(result: ProcessingResult | null) {
  if (!canPublishSilver(result))
    throw new Error(
      "Resolve identity reviews and blocking Silver validation failures before publication.",
    );
  await delay();
}

export function applyReviews(result: ProcessingResult): ProcessingResult {
  const parents = new Map(
    result.baseRecords.map((record) => [record.id, record.id]),
  );
  const byId = new Map(result.baseRecords.map((record) => [record.id, record]));
  const rowById = new Map(result.retainedRows.map((row) => [row.id, row]));
  const find = (id: string): string => {
    const parent = parents.get(id)!;
    return parent === id ? id : find(parent);
  };
  const preference = (id: string) =>
    Math.min(...byId.get(id)!.sources.map((source) => sourcePriority[source]));
  for (const review of result.reviews) {
    if (review.decision !== "approved") continue;
    const a = find(review.leftId),
      b = find(review.rightId);
    if (a === b) continue;
    const first =
      preference(a) - preference(b) ||
      byId.get(a)!.patientId.localeCompare(byId.get(b)!.patientId) ||
      a.localeCompare(b);
    parents.set(first <= 0 ? b : a, first <= 0 ? a : b);
  }
  const groups = new Map<string, MasterRecord[]>();
  for (const record of result.baseRecords) {
    const root = find(record.id);
    groups.set(root, [...(groups.get(root) || []), record]);
  }
  const built = buildMasters(
    [...groups]
      .map(([id, records]) => ({
        id,
        patientId: byId.get(id)!.patientId,
        rows: records.flatMap((record) =>
          record.canonicalRowIds.map((rowId) => rowById.get(rowId)!),
        ),
        confidence:
          records.length > 1
            ? Math.min(
                ...result.reviews
                  .filter(
                    (review) =>
                      review.decision === "approved" &&
                      find(review.leftId) === id,
                  )
                  .map((review) => review.confidence),
              )
            : records[0].confidence,
      }))
      .sort((a, b) => a.id.localeCompare(b.id)),
    result.duplicates,
  );
  const stages = result.stages.map((stage) =>
    stage.id === "survivorship"
      ? {
          ...stage,
          outputCount: built.records.length,
          summary: `${result.reviews.filter((item) => item.decision === "approved").length} approved merges; ${result.reviews.filter((item) => item.decision === "rejected").length} rejected candidates; ${result.reviews.filter((item) => !item.decision).length} pending. Field selection rebuilt from retained source rows.`,
        }
      : stage,
  );
  const updated = { ...result, ...built, stages };
  return { ...updated, validations: validateSilver(updated) };
}

export async function processSilver(
  files: SourceFile[],
): Promise<ProcessingResult> {
  await delay();
  const issues: ProcessingIssue[] = [],
    changes: FieldChange[] = [];
  const canonicalRows = files
    .flatMap((file) =>
      file.rows.map((raw, index) => canonicalize(file, raw, index, issues)),
    )
    .sort(compareRows);
  const cleansedRows = canonicalRows
    .map((row) => cleanse(row, changes, issues))
    .sort(compareRows);
  const quarantine: QuarantineRecord[] = [];
  const eligible = cleansedRows.filter((row) => {
    const errors = issues.filter(
      (issue) => issue.rowId === row.id && issue.severity === "error",
    );
    if (errors.length)
      quarantine.push({ row, reasons: errors.map((issue) => issue.message) });
    return errors.length === 0;
  });
  const byKey = new Map<string, CanonicalRow[]>();
  for (const row of eligible) {
    const key = `${row.connectorId}:${row.source}:${row.sourceRecordId}`;
    byKey.set(key, [...(byKey.get(key) || []), row]);
  }
  const retainedRows: CanonicalRow[] = [],
    duplicates: DuplicateEvidence[] = [];
  for (const [businessKey, rows] of byKey) {
    const fingerprints = new Set(rows.map((row) => JSON.stringify(row.fields)));
    if (fingerprints.size > 1) {
      for (const row of rows) {
        const message = `Conflicting normalized payloads share source key ${businessKey}; all versions quarantined.`;
        quarantine.push({ row, reasons: [message] });
        issues.push({
          rowId: row.id,
          field: "sourceRecordId",
          code: "duplicate_conflict",
          severity: "error",
          message,
        });
      }
    } else {
      retainedRows.push(rows[0]);
      for (const duplicate of rows.slice(1))
        duplicates.push({
          businessKey,
          retainedRowId: rows[0].id,
          duplicateRowId: duplicate.id,
        });
    }
  }
  retainedRows.sort(compareRows);
  const byPatient = new Map<string, CanonicalRow[]>();
  for (const row of retainedRows)
    byPatient.set(row.fields.patient_id!, [
      ...(byPatient.get(row.fields.patient_id!) || []),
      row,
    ]);
  const groups: { patientId: string; rows: CanonicalRow[] }[] = [];
  for (const [patientId, rows] of [...byPatient].sort(([a], [b]) =>
    a.localeCompare(b),
  )) {
    const dobs = unique(rows.map((row) => row.fields.dob).filter(Boolean));
    if (dobs.length <= 1) groups.push({ patientId, rows });
    else {
      // Ambiguous undated records remain separate from contradictory DOB clusters.
      for (const dob of [
        ...unique(rows.map((row) => row.fields.dob || "")),
      ].sort())
        groups.push({
          patientId,
          rows: rows.filter((row) => (row.fields.dob || "") === dob),
        });
    }
  }
  const built = buildMasters(
    groups.map((group, index) => ({
      ...group,
      id: `HCP-${String(index + 1).padStart(4, "0")}`,
      confidence: group.rows.length > 1 ? 100 : 0,
    })),
    duplicates,
  );
  const reviews: ReviewCase[] = [];
  for (let i = 0; i < built.records.length; i++)
    for (let j = i + 1; j < built.records.length; j++) {
      const left = built.records[i],
        right = built.records[j];
      const similarity = nameSimilarity(left.name, right.name),
        sharedId = left.patientId === right.patientId;
      if (!sharedId && similarity < 75) continue;
      const sameDob = !!left.dob && left.dob === right.dob;
      reviews.push({
        id: `review-${left.id}-${right.id}`,
        leftId: left.id,
        rightId: right.id,
        leftName: left.name,
        rightName: right.name,
        confidence: Math.min(99, similarity + (sameDob ? 10 : 0)),
        decision: null,
        reason: sharedId
          ? "Shared patient ID has conflicting or ambiguous DOB evidence; automatic linking withheld."
          : "Different patient IDs with similar names; manual identity verification required.",
        evidence: [
          {
            field: "Patient ID",
            left: left.patientId,
            right: right.patientId,
            result: sharedId
              ? "Shared identifier; demographic conflict"
              : "Different identifiers",
          },
          {
            field: "Name",
            left: left.name || "Missing",
            right: right.name || "Missing",
            result: `${similarity}/100 normalized edit similarity`,
          },
          {
            field: "DOB",
            left: left.dob || "Missing",
            right: right.dob || "Missing",
            result: sameDob
              ? "Exact agreement (+10 demo score)"
              : left.dob && right.dob
                ? "Conflict; verify before approval"
                : "Insufficient DOB evidence",
          },
        ],
      });
    }
  const matches = built.records.map((record): MatchEvidence => ({
    masterId: record.id,
    rowIds: record.canonicalRowIds,
    rule:
      record.canonicalRowIds.length > 1
        ? `Exact patient ID ${record.patientId}; supplied DOBs do not conflict.`
        : "Single source row; no automatic identity merge.",
  }));
  const counts: [number, number, string, string, string][] = [
    [
      canonicalRows.length,
      canonicalRows.length,
      "source rows",
      "canonical rows",
      "Source aliases mapped; raw values and original row provenance retained.",
    ],
    [
      canonicalRows.length,
      eligible.length,
      "canonical rows",
      "eligible rows",
      `${changes.length} field changes; ${quarantine.filter(({ row }) => !eligible.some((item) => item.id === row.id)).length} invalid rows quarantined; ${issues.filter((issue) => issue.severity === "warning").length} optional-field warnings.`,
    ],
    [
      eligible.length,
      retainedRows.length,
      "eligible rows",
      "retained rows",
      `${duplicates.length} identical duplicates removed; ${quarantine.filter(({ row }) => eligible.some((item) => item.id === row.id)).length} conflicting-key rows quarantined.`,
    ],
    [
      retainedRows.length,
      built.records.length,
      "retained rows",
      "candidate masters",
      `${reviews.length} identity candidates require manual decisions. Exact links are shown with their accepted row membership.`,
    ],
    [
      built.records.length,
      built.records.length,
      "candidate masters",
      "output masters",
      "Field winners selected by explicit source priority; review decisions not yet applied.",
    ],
  ];
  const result: ProcessingResult = {
    inputCount: canonicalRows.length,
    uniqueCount: retainedRows.length,
    duplicateCount: duplicates.length,
    standardizedCount: new Set(changes.map((change) => change.rowId)).size,
    baseRecords: built.records,
    records: built.records,
    reviews,
    canonicalRows,
    cleansedRows,
    retainedRows,
    changes,
    issues,
    duplicates,
    quarantine,
    matches,
    survivorship: built.survivorship,
    stages: SILVER_STEPS.map((step, index) => ({
      ...step,
      inputCount: counts[index][0],
      outputCount: counts[index][1],
      inputUnit: counts[index][2],
      outputUnit: counts[index][3],
      summary: counts[index][4],
    })),
    validations: [],
  };
  return applyReviews(result);
}

export const GOLD_STEPS = [
  {
    id: "identify" as const,
    title: "Sensitive data identification",
    rules: [
      "Inspect populated scalar fields throughout each published Silver master, including nested claims, events, ID aliases and provenance arrays.",
      "Classify every field path and record its actual value, intended treatment, target field and reason. Empty fields are not counted.",
      "Counts describe field occurrences, not distinct values or patients. The same ID at multiple paths counts multiple times. Retained clinical text is not inspected for embedded identifiers.",
    ],
  },
  {
    id: "deidentify" as const,
    title: "De-identification",
    rules: [
      "Build a new analytics record from an explicit allowlist. Exclude names, phones, emails, original/alias/master IDs, native claim/Rx IDs and source row locators.",
      "Calculate age bands on the captured processing date; convert exact medication-event dates to months. Keep diagnosis, practice, medication and source-feed summaries.",
      "Keep Silver and audit evidence unchanged. Missing or invalid DOB becomes Unknown with a warning; invalid medication dates block publication. This is not certified de-identification.",
    ],
  },
  {
    id: "tokenize" as const,
    title: "Patient tokenization",
    rules: [
      "Sort the published patient masters by master ID and assign PTK-000001, PTK-000002, and so on: exactly one token for each master, without further identity merges.",
      "Keep master-to-token and original-ID mappings in the internal evidence view only. Add only patient_token to the allowlisted analytics record.",
      "Sequential tokens are deterministic within the same input batch, non-cryptographic and not persistent across dataset changes. No token vault exists; tokenization alone does not establish anonymity.",
    ],
  },
];

function privacyDate(value: string, processedAt: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return (
    Number.isFinite(date.getTime()) &&
    date.toISOString().slice(0, 10) === value &&
    value <= processedAt.slice(0, 10)
  );
}
export function goldAgeBand(dob: string, processedAt: string): string {
  if (!privacyDate(dob, processedAt)) return "Unknown";
  const birth = new Date(`${dob}T00:00:00Z`),
    now = new Date(processedAt);
  let age = now.getUTCFullYear() - birth.getUTCFullYear();
  if (
    now.getUTCMonth() < birth.getUTCMonth() ||
    (now.getUTCMonth() === birth.getUTCMonth() &&
      now.getUTCDate() < birth.getUTCDate())
  )
    age--;
  if (age > 120) return "Unknown";
  return age < 18
    ? "0–17"
    : age < 35
      ? "18–34"
      : age < 50
        ? "35–49"
        : age < 65
          ? "50–64"
          : "65+";
}
function privacyProjection(
  row: MasterRecord,
  processedAt: string,
): Omit<GoldRecord, "patient_token"> {
  return {
    age_band: goldAgeBand(row.dob, processedAt),
    diagnoses: [...row.diagnosis],
    practices: [...row.practices],
    medications: [...row.medications],
    medication_events: row.events.map((event) => ({
      medication: event.medication,
      month: privacyDate(event.date, processedAt) ? event.date.slice(0, 7) : "",
    })),
    sources: [...row.sources],
  };
}
function fieldPrivacyPolicy(
  path: string,
): Omit<PrivacyFinding, "masterId" | "path" | "value"> {
  const general = path.replace(/\[\d+\]/g, "[]");
  if (general === "patientId")
    return {
      classification: "Direct identifier",
      action: "replace",
      targetPath: "patient_token",
      reason:
        "Remove the surviving source patient ID; assign a demonstration token in the next step.",
    };
  if (
    [
      "id",
      "name",
      "phone",
      "email",
      "patientIds[]",
      "claims[].id",
      "events[].id",
      "sourceRecords[]",
      "canonicalRowIds[]",
      "claims[].provenance[]",
      "events[].provenance[]",
    ].includes(general)
  ) {
    return {
      classification: "Direct identifier",
      action: "exclude",
      targetPath: null,
      reason:
        "An identity or source-trace identifier is internal to the workspace and excluded from Gold.",
    };
  }
  if (general === "dob")
    return {
      classification: "Quasi-identifier",
      action: "generalize",
      targetPath: "age_band",
      reason:
        "Replace exact DOB with an age band calculated at this run's processing date.",
    };
  if (general === "events[].date")
    return {
      classification: "Quasi-identifier",
      action: "generalize",
      targetPath: path
        .replace("events[", "medication_events[")
        .replace(/\.date$/, ".month"),
      reason:
        "Replace the exact dispense date with YYYY-MM; a valid source date is required.",
    };
  if (general === "practices[]")
    return {
      classification: "Quasi-identifier",
      action: "retain",
      targetPath: path,
      reason:
        "Keep the approved practice label for aggregate attribution; no claim of anonymity is made.",
    };
  if (["diagnosis[]", "medications[]", "events[].medication"].includes(general))
    return {
      classification: "Clinical/financial",
      action: "retain",
      targetPath: path
        .replace(/^diagnosis\[/, "diagnoses[")
        .replace(/^events\[/, "medication_events["),
      reason:
        "Retain the approved clinical label for aggregate analytics. Embedded identifiers in free text are not inspected.",
    };
  if (general.startsWith("claims[]."))
    return {
      classification:
        general === "claims[].practice"
          ? "Quasi-identifier"
          : "Clinical/financial",
      action: "exclude",
      targetPath: null,
      reason:
        "Detailed claims are outside the Gold contract; approved diagnosis/practice summary arrays are handled separately.",
    };
  if (general === "sources[]")
    return {
      classification: "Operational metadata",
      action: "retain",
      targetPath: path,
      reason:
        "Retain only the feed label (EHR, Claims or Pharmacy), not its record-level provenance.",
    };
  return {
    classification: "Operational metadata",
    action: "exclude",
    targetPath: null,
    reason:
      "Internal or unmapped metadata is outside the explicit Gold output allowlist.",
  };
}
function inspectPrivacyFields(row: MasterRecord): PrivacyFinding[] {
  const findings: PrivacyFinding[] = [];
  function walk(value: unknown, path: string) {
    if (Array.isArray(value)) {
      value.forEach((item, index) => walk(item, `${path}[${index}]`));
      return;
    }
    if (value && typeof value === "object") {
      Object.entries(value).forEach(([key, item]) =>
        walk(item, path ? `${path}.${key}` : key),
      );
      return;
    }
    if (
      value === null ||
      value === undefined ||
      (typeof value === "string" && !value.trim())
    )
      return;
    if (
      typeof value === "string" ||
      typeof value === "number" ||
      typeof value === "boolean"
    )
      findings.push({
        masterId: row.id,
        path,
        value,
        ...fieldPrivacyPolicy(path),
      });
  }
  walk(row, "");
  return findings;
}
function fieldAtPath(record: unknown, path: string): unknown {
  return path
    .replace(/\[(\d+)\]/g, ".$1")
    .split(".")
    .reduce<unknown>(
      (value, key) =>
        value && typeof value === "object"
          ? (value as Record<string, unknown>)[key]
          : undefined,
      record,
    );
}

export function validateGold(result: PrivacyResult): PrivacyValidation[] {
  const snapshots = result.inputSnapshots;
  const check = (
    id: string,
    label: string,
    checked: number,
    issues: number,
    impact: string,
    severity: PrivacyValidation["severity"] = "blocking",
  ): PrivacyValidation => ({
    id,
    label,
    checked,
    issues,
    severity,
    passed: severity === "warning" || issues === 0,
    impact,
  });
  const stagesIncomplete = GOLD_STEPS.filter(
    (step) =>
      !result.options[step.id] ||
      result.stages.find((stage) => stage.id === step.id)?.status !==
        "complete",
  ).length;
  const allowedKeys = [
    "patient_token",
    "age_band",
    "diagnoses",
    "practices",
    "medications",
    "medication_events",
    "sources",
  ].sort();
  const validOutputShape = (record: GoldRecord) =>
    JSON.stringify(Object.keys(record).sort()) ===
      JSON.stringify(allowedKeys) &&
    [
      record.diagnoses,
      record.practices,
      record.medications,
      record.sources,
    ].every(
      (values) =>
        Array.isArray(values) &&
        values.every((value) => typeof value === "string"),
    ) &&
    Array.isArray(record.medication_events) &&
    record.medication_events.every(
      (event) =>
        event &&
        typeof event === "object" &&
        JSON.stringify(Object.keys(event).sort()) ===
          JSON.stringify(["medication", "month"]) &&
        typeof event.medication === "string" &&
        typeof event.month === "string",
    );
  const forbidden = new Set([
    "name",
    "patientId",
    "patientIds",
    "id",
    "phone",
    "email",
    "dob",
    "sourceRecords",
    "canonicalRowIds",
    "provenance",
    "claims",
    "masterId",
    "tokenMappings",
  ]);
  const hasForbidden = (value: unknown): boolean =>
    !!value &&
    typeof value === "object" &&
    (Array.isArray(value)
      ? value.some(hasForbidden)
      : Object.entries(value).some(
          ([key, child]) => forbidden.has(key) || hasForbidden(child),
        ));
  const tokenValues = result.records.map((record) => record.patient_token);
  const invalidTokens =
    tokenValues.filter(
      (token) => typeof token !== "string" || !/^PTK-\d{6,}$/.test(token),
    ).length +
    tokenValues.length -
    new Set(tokenValues).size;
  const bandValues = new Set([
    "0–17",
    "18–34",
    "35–49",
    "50–64",
    "65+",
    "Unknown",
  ]);
  const dateIssues = result.records.filter(
    (record) =>
      !bandValues.has(record.age_band) ||
      !Array.isArray(record.medication_events) ||
      record.medication_events.some(
        (event) => !/^\d{4}-(0[1-9]|1[0-2])$/.test(event.month),
      ),
  ).length;
  const missingAges = snapshots.filter(
    (record) => goldAgeBand(record.dob, result.processedAt) === "Unknown",
  ).length;
  const sorted = [...snapshots].sort((a, b) => a.id.localeCompare(b.id));
  const mappingsIncorrect = sorted.filter((source, index) => {
    const token = `PTK-${String(index + 1).padStart(6, "0")}`;
    const mapping = result.tokenMappings.find(
      (item) => item.masterId === source.id,
    );
    return (
      !mapping ||
      mapping.token !== token ||
      mapping.patientId !== source.patientId ||
      JSON.stringify(mapping.patientIds) !==
        JSON.stringify(source.patientIds) ||
      result.records[index]?.patient_token !== token
    );
  }).length;
  const outputMismatch = sorted.filter(
    (source, index) =>
      JSON.stringify(result.records[index]) !==
      JSON.stringify({
        ...privacyProjection(source, result.processedAt),
        patient_token: `PTK-${String(index + 1).padStart(6, "0")}`,
      }),
  ).length;
  const expectedFindings = sorted.flatMap(inspectPrivacyFields);
  const findingKey = (row: PrivacyFinding) => `${row.masterId}:${row.path}`;
  const actualFindings = new Map(
    result.findings.map((row) => [findingKey(row), row]),
  );
  const actualTreatments = new Map(
    result.transformations.map((row) => [findingKey(row), row]),
  );
  const expectedProjections = new Map(
    sorted.map((row) => [row.id, privacyProjection(row, result.processedAt)]),
  );
  const evidenceIssues =
    expectedFindings.filter((expected) => {
      const found = actualFindings.get(findingKey(expected));
      const treatment = actualTreatments.get(findingKey(expected));
      const after =
        expected.action === "exclude" || expected.action === "replace"
          ? null
          : (fieldAtPath(
              expectedProjections.get(expected.masterId),
              expected.targetPath!,
            ) ?? null);
      return (
        !found ||
        JSON.stringify(found) !== JSON.stringify(expected) ||
        !treatment ||
        JSON.stringify(treatment) !== JSON.stringify({ ...expected, after })
      );
    }).length +
    Math.abs(result.findings.length - expectedFindings.length) +
    Math.abs(result.transformations.length - expectedFindings.length) +
    sorted.filter(
      (row) =>
        JSON.stringify(
          result.intermediate.find((item) => item.masterId === row.id)?.record,
        ) !== JSON.stringify(expectedProjections.get(row.id)),
    ).length;
  const reconciled =
    snapshots.length > 0 &&
    new Set(snapshots.map((row) => row.id)).size === snapshots.length &&
    result.records.length === snapshots.length &&
    result.intermediate.length === snapshots.length &&
    result.tokenMappings.length === snapshots.length;
  return [
    check(
      "steps",
      "All three privacy steps completed",
      3,
      stagesIncomplete,
      stagesIncomplete
        ? "Skipped or blocked steps prevent publication. Select all three steps and rerun."
        : "All required steps executed in order.",
    ),
    check(
      "allowlist",
      "Gold record and nested-event allowlists",
      result.records.length,
      result.records.filter((record) => !validOutputShape(record)).length,
      "Only the documented analytics fields and medication/month event pairs are permitted.",
    ),
    check(
      "identifiers",
      "Explicit identity and trace fields excluded",
      result.records.length,
      result.records.filter(hasForbidden).length,
      "Original IDs, contacts, DOB, claim/Rx IDs, source locators and internal token mappings must stay outside Gold.",
    ),
    check(
      "dates",
      "Age-band and medication-month representations",
      result.records.length,
      dateIssues,
      "Age bands must use the defined categories and medication months must be valid YYYY-MM values.",
    ),
    check(
      "tokens",
      "Nonempty unique demonstration tokens",
      result.records.length,
      invalidTokens,
      "Each output record requires a unique sequential PTK token.",
    ),
    check(
      "mapping",
      "Exactly one ordered token per Silver master",
      snapshots.length,
      mappingsIncorrect +
        Math.abs(result.tokenMappings.length - snapshots.length),
      "The internal mapping must cover each published master once and agree with output ordering.",
    ),
    check(
      "projection",
      "Output agrees with recorded Silver inputs and rules",
      snapshots.length,
      outputMismatch,
      "Recalculate the allowlisted projection using this run's captured processing date.",
    ),
    check(
      "evidence",
      "Field inspection and transformation evidence is complete",
      expectedFindings.length,
      evidenceIssues,
      "Every populated source path must match its classification, treatment and intermediate output; internal evidence remains separate from Gold.",
    ),
    check(
      "reconciliation",
      "Silver, intermediate, token and Gold counts reconcile",
      snapshots.length,
      Number(!reconciled),
      `${snapshots.length} input masters → ${result.intermediate.length} intermediate records → ${result.tokenMappings.length} mappings → ${result.records.length} Gold records. No new identity merges occur here.`,
    ),
    check(
      "unknown-age",
      "Missing or invalid DOB represented as Unknown",
      snapshots.length,
      missingAges,
      missingAges
        ? `${missingAges} masters have no usable age band; Unknown is retained without guessing an age.`
        : "Every master has a usable DOB for age-band generalization.",
      "warning",
    ),
  ];
}
export function canPublishGold(result: PrivacyResult | null): boolean {
  return (
    !!result &&
    result.records.length > 0 &&
    validateGold(result).every((check) => check.passed)
  );
}
export async function publishGoldResult(result: PrivacyResult | null) {
  if (!canPublishGold(result))
    throw new Error(
      "Complete all three privacy steps and resolve blocking Gold validation failures before publication.",
    );
  await delay();
}

export async function processPrivacy(
  records: MasterRecord[],
  options: PrivacyOptions,
  asOf: Date = new Date(),
): Promise<PrivacyResult> {
  const processedAt = asOf.toISOString();
  await delay();
  const inputSnapshots = structuredClone(records).sort((a, b) =>
    a.id.localeCompare(b.id),
  );
  const identified = options.identify;
  const deidentified = identified && options.deidentify;
  const tokenized = deidentified && options.tokenize;
  const findings = identified
    ? inputSnapshots.flatMap(inspectPrivacyFields)
    : [];
  const intermediate = deidentified
    ? inputSnapshots.map((row) => ({
        masterId: row.id,
        record: privacyProjection(row, processedAt),
      }))
    : [];
  const byMaster = new Map(
    intermediate.map((row) => [row.masterId, row.record]),
  );
  const transformations: PrivacyTransformation[] = deidentified
    ? findings.map((finding) => ({
        ...finding,
        after:
          finding.action === "exclude" || finding.action === "replace"
            ? null
            : (fieldAtPath(
                byMaster.get(finding.masterId),
                finding.targetPath!,
              ) ?? null),
      }))
    : [];
  const tokenMappings = tokenized
    ? inputSnapshots.map((row, index) => ({
        masterId: row.id,
        patientId: row.patientId,
        patientIds: [...row.patientIds],
        token: `PTK-${String(index + 1).padStart(6, "0")}`,
      }))
    : [];
  const goldRecords = tokenMappings.map((mapping): GoldRecord => ({
    ...structuredClone(byMaster.get(mapping.masterId)!),
    patient_token: mapping.token,
  }));
  const completed = {
    identify: identified,
    deidentify: deidentified,
    tokenize: tokenized,
  };
  const result: PrivacyResult = {
    records: goldRecords,
    processedAt,
    inputSnapshots,
    findings,
    transformations,
    intermediate,
    tokenMappings,
    stages: GOLD_STEPS.map((step) => ({
      ...step,
      status: !options[step.id]
        ? "skipped"
        : completed[step.id]
          ? "complete"
          : "blocked",
      inputCount:
        step.id === "identify"
          ? inputSnapshots.length
          : step.id === "deidentify"
            ? identified
              ? inputSnapshots.length
              : 0
            : intermediate.length,
      outputCount: completed[step.id] ? inputSnapshots.length : 0,
      inputUnit:
        step.id === "identify"
          ? "Silver masters"
          : step.id === "deidentify"
            ? "classified masters"
            : "analytics records",
      outputUnit:
        step.id === "identify"
          ? "classified masters"
          : step.id === "deidentify"
            ? "analytics records"
            : "tokenized Gold records",
    })),
    sensitiveValues: findings.filter(
      (finding) => finding.classification !== "Operational metadata",
    ).length,
    removedValues: transformations.filter(
      (item) =>
        item.classification === "Direct identifier" &&
        (item.action === "exclude" || item.action === "replace"),
    ).length,
    datesGeneralized: transformations.filter(
      (item) =>
        item.action === "generalize" && item.after && item.after !== "Unknown",
    ).length,
    options: { ...options },
    validations: [],
  };
  return { ...result, validations: validateGold(result) };
}

export async function publishLayer() {
  await delay();
}

function distribution(values: string[]): { label: string; value: number }[] {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) || 0) + 1);
  return [...counts]
    .map(([label, value]) => ({ label, value }))
    .sort((a, b) => b.value - a.value || a.label.localeCompare(b.label));
}

export async function runAnalytics(
  question: string,
  records: GoldRecord[],
): Promise<AnalyticsResult> {
  await delay();
  if (
    /\b(names?|phone|address|identif(?:y|iers?)|individual|raw|ssn|emails?|birth|tokens?)\b/i.test(
      question,
    )
  ) {
    return {
      kind: "blocked",
      text: "This demo provides aggregate analytics only. Requests for direct identifiers or individual records are blocked by a simple local keyword rule.",
      lineage: "overview",
    };
  }
  let chart: { label: string; value: number }[] = [];
  let text = "",
    lineage: AnalyticsResult["lineage"] = "overview";
  let metrics: AnalyticsResult["metrics"];
  if (/switch/i.test(question)) {
    lineage = "medication";
    const eligible = records.filter((row) => row.medications.length > 0);
    const switched = eligible.filter(
      (row) =>
        new Set(
          row.medication_events.map((event) => event.medication.toLowerCase()),
        ).size > 1,
    );
    text = `${switched.length} of ${eligible.length} patients with medication data have more than one distinct dated medication in the loaded dataset. This is a demonstration proxy for therapy switching, not a clinically validated switch definition or a six-month filter.`;
    metrics = [
      {
        label: "Patients with medication data",
        value: formatNumber(eligible.length),
      },
      {
        label: "Multiple dated medications",
        value: formatNumber(switched.length),
      },
      {
        label: "Demo proxy rate",
        value: eligible.length
          ? `${((switched.length / eligible.length) * 100).toFixed(1)}%`
          : "N/A",
      },
    ];
    chart = distribution(
      switched.map((row) => {
        const events = [...row.medication_events].sort((a, b) =>
          a.month.localeCompare(b.month),
        );
        return (
          events.find(
            (event) =>
              event.medication.toLowerCase() !==
              events[0]?.medication.toLowerCase(),
          )?.month || "Unknown"
        );
      }),
    );
  } else if (/practice|provider/i.test(question)) {
    lineage = "practice";
    chart = distribution(records.flatMap((row) => unique(row.practices)));
    text = `The published Gold dataset contains ${chart.length} distinct practice labels. Counts below show patients associated with each practice; a patient may appear in several practices. Practice ownership is not available, so independence cannot be established.`;
    metrics = [
      { label: "Distinct practices", value: formatNumber(chart.length) },
      { label: "Published patients", value: formatNumber(records.length) },
    ];
  } else if (/diagnos|diabet|cohort/i.test(question)) {
    lineage = "cohort";
    chart = distribution(records.flatMap((row) => unique(row.diagnoses)));
    if (/diabet/i.test(question))
      chart = chart.filter((item) => /^E1[0-4]/i.test(item.label));
    text =
      "Patient counts by diagnosis code, calculated from published Gold records. Patients with multiple codes can contribute to multiple rows. Diabetes uses the illustrative ICD-10 prefix E10–E14 filter.";
  } else if (/medication|drug|therap/i.test(question)) {
    lineage = "medication";
    chart = distribution(records.flatMap((row) => unique(row.medications)));
    text =
      "Patient counts by medication label, calculated from published Gold records. Labels are not clinically reconciled.";
  } else if (
    /how many|count|overview|summary|patients|source/i.test(question)
  ) {
    chart = distribution(records.flatMap((row) => row.sources));
    text = `There are ${formatNumber(records.length)} patient master records in the published Gold dataset. Source coverage below overlaps because patients can have records in several feeds.`;
    metrics = [
      {
        label: "Published patient records",
        value: formatNumber(records.length),
      },
      { label: "Source systems", value: String(chart.length) },
    ];
  } else {
    return {
      kind: "unsupported",
      text: "This local demo supports patient counts, diagnosis cohorts, practice counts, medication summaries and an illustrative therapy-switch proxy. Try one of the example questions. No LLM is connected.",
      lineage: "overview",
    };
  }
  return {
    kind: "calculated",
    text: chart.length
      ? text
      : `${text} No matching categories or dated events are available.`,
    metrics,
    columns: ["Category", "Patients"],
    rows: chart.map((row) => ({ Category: row.label, Patients: row.value })),
    chart,
    lineage,
  };
}
