import { inspectReferences } from "./referenceService";
import {
  datasetKind,
  isClinicalDataset,
  SURVIVOR_PRIORITY,
  SNAPSHOT_DATE,
} from "../model/registry";
import { nameSimilarity, scoreCandidate } from "./matching";
import type {
  AnalyticsResult,
  AnalyticsSnapshot,
  AnalyticsIntent,
  AgentQueryContext,
  ImpactScenario,
  ImpactResult,
  KpiDefinition,
  KpiId,
  PatientAttribute,
  AttributeOrigin,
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
    description: "Patient details, recorded diagnoses and care practices",
    extracts: ["ehr_synthetic.csv", "ehr_corrupted.json"],
  },
  {
    id: "siebel",
    name: "Oracle Siebel",
    source: "Claims",
    description:
      "Submitted medical claims, billed services and supplied payment decisions",
    extracts: [
      "claims_synthetic.csv",
      "claim_lines.csv",
      "providers.csv",
      "claims_unsupported.xml",
    ],
  },
  {
    id: "sap",
    name: "SAP",
    source: "Pharmacy",
    description: "Medications dispensed and recorded dispensing dates",
    extracts: ["pharmacy_synthetic.csv"],
  },
  {
    id: "membership",
    name: "Membership & Eligibility",
    source: "Membership",
    description:
      "Member enrollment, health plans and recorded coverage periods",
    extracts: ["members.json", "coverage.json"],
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
          datasetKind: datasetKind({ name, source: connector.source }),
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

const sourcePriority = Object.fromEntries(
  SURVIVOR_PRIORITY.map((source, i) => [source, i]),
) as Record<Source, number>;
const collapse = (value: string) => value.trim().replace(/\s+/g, " ");
const normalizeKey = (value: string) =>
  value
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
const aliases: Record<CanonicalField, string[]> = {
  first_name: ["first_name", "first_name__c"],
  last_name: ["last_name", "last_name__c"],
  address: ["address", "address__c"],
  postal_code: ["postal_code", "postal_code__c"],
  gender: ["gender", "gender__c"],
  member_id: ["member_id"],
  payer_id: ["payer_id"],
  provider_id: ["provider_id"],
  service_date: ["service_date"],
  allowed_amount: ["allowed_amount"],
  paid_amount: ["paid_amount"],
  outcome: ["outcome"],
  enterprise_person_key: ["enterprise_person_key"],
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
    Field: "first_name / last_name / address / postal_code / gender",
    Type: "string | null",
    Required: "Optional",
    Rule: "Use supplied attributes only. Collapse whitespace; uppercase address/postal/gender comparison labels. Do not infer missing names, address or gender.",
    Mapping: "Explicit source aliases; Salesforce supports __c fields",
  },
  {
    Field: "<attribute>_updated_at",
    Type: "ISO timestamp with timezone | null",
    Required: "Optional",
    Rule: "Reliable field-level source update at or before the analytical snapshot; separate from business payload and event/ingestion times.",
    Mapping: "Explicit source attribute history; never inferred",
  },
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
    Field: "attributes / attributeOrigins",
    Type: "private patient attributes + source provenance",
    Required: "Optional",
    Rule: "First/last names are explicit source fields, never split from a full name. Retain address, postal code, gender, source file, record and reliable per-field update time; never expose to agent products.",
    Mapping:
      "EHR, Claims, Member and Pharmacy supplied attributes and <attribute>_updated_at columns",
  },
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
    Rule: "Valid values; newest only with comparable field times, otherwise EHR → Claims → Member → Pharmacy; evidence retained",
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
    title: "Align patient and healthcare details",
    rules: [
      "Give patient details, claims and medication records consistent business meanings while keeping the original supplied values.",
      "Attach connector, feed, native record key, extract and original row locator. Unmapped columns stay in the raw snapshot.",
    ],
  },
  {
    id: "cleansing",
    title: "Check and clean supplied details",
    rules: [
      "Trim/collapse whitespace; lowercase email; uppercase diagnosis and patient ID; normalize supported phones and year-first dates.",
      "Normalize medication label casing against this demo's label list; this is not clinical terminology mapping.",
      "Quarantine missing required keys, invalid supplied dates or invalid claim amounts. Set invalid optional contacts to null and record warnings.",
    ],
  },
  {
    id: "deduplication",
    title: "Recognize repeated submissions",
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
      "ID-001: link only supplied verified enterprise keys with nonconflicting DOB evidence; native identifiers remain source-scoped.",
      "Compare first name, last name, DOB, phone, address, postal code and gender. Show the supplying source for each attribute. Conflicting DOBs require manual verification.",
      "Weights: first name 15%, last name 15%, DOB 30%, phone 20%, address 10%, postal code 5%, gender 5%. Missing evidence is unavailable, not disagreement. Scores >=60 enter review; >=85 recommend verification. Different identities never merge without approval.",
    ],
  },
  {
    id: "survivorship",
    title: "Survivorship: choose trusted patient details",
    rules: [
      "Valid values first. Compare newest field update times only when every competing candidate has a reliable time; ties or unavailable times use EHR → Claims → Member → Pharmacy. Native record ID breaks same-source ties. Never use ingestion or event dates.",
      "Retain distinct diagnoses, practices, claims and medication events. Preserve input locators and duplicate provenance.",
      "Approved reviews join master groups; rejected reviews keep them separate. Undo rebuilds from the original retained rows.",
    ],
  },
];

export const PATIENT_ATTRIBUTES: PatientAttribute[] = [
  "name",
  "dob",
  "phone",
  "email",
  "first_name",
  "last_name",
  "address",
  "postal_code",
  "gender",
];
function sourceUpdateTime(value: unknown): string | null {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(
      value,
    )
  )
    return null;
  const calendar = value.slice(0, 10);
  const day = new Date(`${calendar}T00:00:00Z`);
  const instant = new Date(value);
  if (
    !Number.isFinite(day.getTime()) ||
    day.toISOString().slice(0, 10) !== calendar ||
    !Number.isFinite(instant.getTime()) ||
    instant.toISOString() > `${SNAPSHOT_DATE}T23:59:59.999Z`
  )
    return null;
  return instant.toISOString();
}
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
        : file.source === "Membership"
          ? fields.member_id
          : fields.rx_id;
  return {
    id,
    connectorId: file.connectorId,
    source: file.source,
    extract: file.name,
    rowNumber: index + 1,
    sourceRecordId: native?.trim() || "",
    raw: structuredClone(raw),
    attributeUpdatedAt: Object.fromEntries(
      PATIENT_ATTRIBUTES.map((field) => [
        field,
        sourceUpdateTime(raw[`${field}_updated_at`]),
      ]),
    ),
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
  for (const field of ["address", "postal_code", "gender"] as const) {
    if (fields[field])
      set(
        field,
        fields[field].toUpperCase(),
        "Normalize supplied comparison label; no inference or address verification",
      );
  }
  for (const field of PATIENT_ATTRIBUTES) {
    const supplied = row.raw[`${field}_updated_at`];
    if (supplied && !sourceUpdateTime(supplied))
      addIssue(
        `${field}_updated_at`,
        "type",
        "warning",
        "Unreliable field update time; survivorship uses source preference when times cannot be compared.",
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
  for (const field of ["dob", "dispense_date", "service_date"] as const) {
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
          : row.source === "Membership"
            ? `${fields.payer_id}:${fields.member_id}`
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
  contributions: CanonicalRow[] = [],
) {
  const survivorship: SurvivorshipDecision[] = [];
  const keys = (rows: CanonicalRow[]) =>
    unique(rows.map((r) => r.fields.enterprise_person_key).filter(Boolean));
  const records = groups.map((group): MasterRecord => {
    const rows = [...group.rows].sort(compareRows);
    const groupKeys = keys(rows);
    const dobs = unique(rows.map((r) => r.fields.dob).filter(Boolean));
    const memberRows = contributions.filter((r) => {
      const key = r.fields.enterprise_person_key;
      return (
        key &&
        groupKeys.includes(key) &&
        groups.filter((g) => keys(g.rows).includes(key)).length === 1 &&
        (!r.fields.dob ||
          !dobs.length ||
          (dobs.length === 1 && dobs[0] === r.fields.dob))
      );
    });
    const allCandidates = [...rows, ...memberRows];
    const selected = { name: "", dob: "", phone: "", email: "" };
    const attributes: Partial<Record<PatientAttribute, string>> = {};
    const attributeOrigins: Partial<Record<PatientAttribute, AttributeOrigin>> =
      {};
    for (const field of PATIENT_ATTRIBUTES) {
      const canonicalField = field === "name" ? "patient_name" : field;
      const candidates = allCandidates
        .filter((row) => row.fields[canonicalField])
        .map((row) => ({
          value: String(row.fields[canonicalField]),
          source: row.source,
          rowId: row.id,
          sourceRecordId: row.sourceRecordId,
          extract: row.extract,
          updatedAt: row.attributeUpdatedAt?.[field] || null,
          selected: false,
        }));
      const comparable =
        candidates.length > 0 && candidates.every((c) => !!c.updatedAt);
      candidates.sort(
        (a, b) =>
          (comparable ? b.updatedAt!.localeCompare(a.updatedAt!) : 0) ||
          SURVIVOR_PRIORITY.indexOf(a.source) -
            SURVIVOR_PRIORITY.indexOf(b.source) ||
          a.sourceRecordId.localeCompare(b.sourceRecordId) ||
          a.extract.localeCompare(b.extract) ||
          a.rowId.localeCompare(b.rowId),
      );
      const winner = candidates[0];
      if (winner) {
        winner.selected = true;
        attributes[field] = winner.value;
        attributeOrigins[field] = {
          source: winner.source,
          extract: winner.extract,
          rowId: winner.rowId,
          sourceRecordId: winner.sourceRecordId,
          updatedAt: winner.updatedAt,
        };
      }
      if (field in selected)
        Object.assign(selected, { [field]: winner?.value || "" });
      const newestUnique =
        comparable &&
        candidates.length > 1 &&
        winner.updatedAt !== candidates[1].updatedAt;
      const method = !winner
        ? ("absent" as const)
        : newestUnique
          ? ("newest" as const)
          : ("source-priority" as const);
      survivorship.push({
        masterId: group.id,
        patientId: group.patientId,
        field,
        candidates,
        value: winner?.value || "",
        winnerRowId: winner?.rowId || null,
        method,
        timestampsComparable: comparable,
        reason: !winner
          ? "No valid supplied value; patient detail remains absent."
          : newestUnique
            ? `Newest valid ${winner.source === "Membership" ? "Member" : winner.source} field update wins (${winner.updatedAt}); all competing times are comparable.`
            : `${comparable ? "Field update times tie or only one value is available" : "One or more field update times are unavailable or unreliable"}; EHR → Claims → Member → Pharmacy preference selects ${winner.source === "Membership" ? "Member" : winner.source}. Stable native record order resolves same-source ties.`,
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
      attributes,
      attributeOrigins,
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
      sourceRecords: [
        ...rows.flatMap(provenance),
        ...memberRows.map((r) => r.id),
      ].sort(),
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
          (issue) =>
            issue.severity === "error" &&
            codes.includes(issue.code) &&
            result.canonicalRows.some((row) => row.id === issue.rowId),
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
  const retainedById = new Map(
    [...result.retainedRows, ...(result.demographicContributions || [])].map(
      (row) => [row.id, row],
    ),
  );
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
        .length !== PATIENT_ATTRIBUTES.length ||
      result.survivorship.some(
        (item) =>
          item.masterId === record.id &&
          !!item.value &&
          (!item.winnerRowId ||
            !record.sourceRecords.includes(item.winnerRowId) ||
            retainedById.get(item.winnerRowId)?.fields[
              item.field === "name" ? "patient_name" : item.field
            ] !== item.value ||
            (item.field in record
              ? record[item.field as "name" | "dob" | "phone" | "email"]
              : record.attributes?.[item.field]) !== item.value),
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
    result.demographicContributions || [],
  );
  const stages = result.stages.map((stage) =>
    stage.id === "matching"
      ? {
          ...stage,
          summary: `${result.reviews.length} identity candidates; ${result.reviews.filter((item) => !item.decision).length} pending stewardship decisions. Exact links use verified enterprise crosswalks.`,
        }
      : stage.id === "survivorship"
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
    .filter(isClinicalDataset)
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
    byPatient.set(
      row.fields.enterprise_person_key
        ? `enterprise:${row.fields.enterprise_person_key}`
        : `${row.connectorId}:${row.fields.patient_id}`,
      [
        ...(byPatient.get(
          row.fields.enterprise_person_key
            ? `enterprise:${row.fields.enterprise_person_key}`
            : `${row.connectorId}:${row.fields.patient_id}`,
        ) || []),
        row,
      ],
    );
  const groups: { patientId: string; rows: CanonicalRow[] }[] = [];
  for (const [, rows] of [...byPatient].sort(([a], [b]) =>
    a.localeCompare(b),
  )) {
    const patientId = [...rows].sort(compareRows)[0].fields.patient_id!;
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
  const { references } = inspectReferences(files);
  const demographicContributions = (references.members || []).flatMap(
    (member) => {
      const file = files.find((f) =>
        member.id.startsWith(`${f.connectorId}:${f.name}:`),
      )!;
      const rowNumber = Number(member.id.slice(member.id.lastIndexOf(":") + 1));
      const raw = file.rows[rowNumber - 1];
      const beforeIssues = issues.length;
      const mapped = canonicalize(
        file,
        { ...raw, patient_id: raw.member_id },
        rowNumber - 1,
        issues,
      );
      const row = cleanse(mapped, changes, issues);
      return issues.slice(beforeIssues).some((i) => i.severity === "error")
        ? []
        : [row];
    },
  );
  const built = buildMasters(
    groups.map((group) => ({
      ...group,
      id: (() => {
        const anchor = (rows: CanonicalRow[]) =>
          rows
            .map(
              (row) =>
                row.fields.enterprise_person_key ||
                `${row.connectorId}-${row.fields.patient_id}`,
            )
            .sort()[0];
        const key = anchor(group.rows);
        if (groups.filter((other) => anchor(other.rows) === key).length === 1)
          return `HCP-${key}`;
        let suffix = 2166136261;
        for (const char of group.rows
          .map((row) => row.fields.dob || "undated")
          .sort()
          .join("|"))
          suffix = Math.imul(suffix ^ char.charCodeAt(0), 16777619);
        return `HCP-${key}-conflict-${(suffix >>> 0).toString(16)}`;
      })(),
      confidence: group.rows.length > 1 ? 100 : 0,
    })),
    duplicates,
    demographicContributions,
  );
  const reviews: ReviewCase[] = [];
  for (let i = 0; i < built.records.length; i++)
    for (let j = i + 1; j < built.records.length; j++) {
      const left = built.records[i],
        right = built.records[j];
      const similarity = nameSimilarity(left.name, right.name),
        sharedId = left.patientId === right.patientId;
      const model = scoreCandidate(left, right);
      const keys = (record: MasterRecord) =>
        unique(
          record.canonicalRowIds
            .map(
              (id) =>
                retainedRows.find((row) => row.id === id)?.fields
                  .enterprise_person_key,
            )
            .filter(Boolean),
        );
      const sharedEnterprise = keys(left).some((key) =>
        keys(right).includes(key),
      );
      if (!sharedEnterprise && model.score < 60 && !model.conflict) continue;
      // A DOB disagreement creates review only when the names also support candidacy.
      if (!sharedEnterprise && model.conflict && similarity < 60) continue;
      const sameDob = !!left.dob && left.dob === right.dob;
      reviews.push({
        id: `review-${left.id}-${right.id}`,
        leftId: left.id,
        rightId: right.id,
        leftName: left.name,
        rightName: right.name,
        confidence: model.score,
        model,
        decision: null,
        reason: sharedEnterprise
          ? "Verified enterprise identity has conflicting or ambiguous DOB evidence; automatic linking withheld."
          : "ID-002 · Simulated model recommendation; different source identities require manual verification.",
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
              ? "Exact agreement (+30 simulated contribution)"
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
        ? `ID-001 · Verified enterprise crosswalk; source-scoped IDs retained and supplied DOBs do not conflict.`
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
      `${changes.filter((c) => canonicalRows.some((r) => r.id === c.rowId)).length} field changes; ${quarantine.filter(({ row }) => !eligible.some((item) => item.id === row.id)).length} invalid rows quarantined; ${issues.filter((issue) => issue.severity === "warning").length} optional-field warnings.`,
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
      "Patient details selected using comparable field updates or explained source preference; distinct healthcare events retained.",
    ],
  ];
  const result: ProcessingResult = {
    inputCount: canonicalRows.length,
    uniqueCount: retainedRows.length,
    duplicateCount: duplicates.length,
    standardizedCount: new Set(
      changes
        .filter((c) => canonicalRows.some((r) => r.id === c.rowId))
        .map((change) => change.rowId),
    ).size,
    baseRecords: built.records,
    records: built.records,
    reviews,
    canonicalRows,
    demographicContributions,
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
  if (general.startsWith("attributeOrigins."))
    return {
      classification: "Direct identifier",
      action: "exclude",
      targetPath: null,
      reason:
        "Source file, record and field update evidence is private and excluded from published products.",
    };
  if (general.startsWith("attributes."))
    return {
      classification:
        general === "attributes.dob" ||
        general === "attributes.gender" ||
        general === "attributes.postal_code"
          ? "Quasi-identifier"
          : "Direct identifier",
      action: "exclude",
      targetPath: null,
      reason:
        "Additional matching attributes are private evidence; only the approved analytics projection is published.",
    };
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

export const KPI_DEFINITIONS: KpiDefinition[] = [
  {
    id: "patients",
    label: "Patient masters",
    unit: "count",
    group: "overview",
    fields: ["patient_id", "dob", "patient_name"],
    silver: "Exact-ID links → identity review → master merge",
    gold: "One Gold record per published master",
  },
  {
    id: "sources",
    label: "Represented source feeds",
    unit: "count",
    group: "overview",
    fields: ["connector", "source"],
    silver: "Retained-row source attribution",
    gold: "sources[]",
  },
  {
    id: "diabetes",
    label: "Diabetes cohort patients",
    unit: "count",
    group: "cohort",
    fields: ["patient_id", "diagnosis"],
    silver:
      "Diagnosis normalization → identity matching → unique master diagnoses",
    gold: "diagnoses[] · E10–E14 prefix · count each patient once",
  },
  {
    id: "practices",
    label: "Distinct practices",
    unit: "count",
    group: "practice",
    fields: ["patient_id", "practice"],
    silver: "Whitespace normalization → practice attribution → consolidation",
    gold: "Unique practices[] labels",
  },
  {
    id: "medicated",
    label: "Patients with medication data",
    unit: "count",
    group: "medication",
    fields: ["patient_id", "medication"],
    silver: "Identity matching → medication consolidation",
    gold: "Nonempty medications[]",
  },
  {
    id: "multiple",
    label: "Multiple dated medications",
    unit: "count",
    group: "medication",
    fields: ["patient_id", "medication", "dispense_date"],
    silver: "Identity matching → distinct medication events",
    gold: "More than one case-insensitive medication label in medication_events[]",
  },
  {
    id: "switchRate",
    label: "Therapy-switch demo proxy",
    unit: "percent",
    group: "medication",
    fields: ["patient_id", "medication", "dispense_date"],
    silver: "Identity matching → medication event consolidation",
    gold: "Multiple dated medications ÷ patients with medication data",
  },
];

export function calculateAnalytics(records: GoldRecord[]): AnalyticsSnapshot {
  const eligible = records.filter((row) => row.medications.length > 0);
  const multiple = eligible.filter(
    (row) =>
      new Set(
        row.medication_events.map((event) => event.medication.toLowerCase()),
      ).size > 1,
  ).length;
  const distributions = {
    diagnosis: distribution(records.flatMap((row) => unique(row.diagnoses))),
    practice: distribution(records.flatMap((row) => unique(row.practices))),
    medication: distribution(records.flatMap((row) => unique(row.medications))),
    source: distribution(records.flatMap((row) => unique(row.sources))),
  };
  return {
    values: {
      patients: records.length,
      sources: distributions.source.length,
      diabetes: records.filter((row) =>
        row.diagnoses.some((code) => /^E1[0-4]/i.test(code)),
      ).length,
      practices: distributions.practice.length,
      medicated: eligible.length,
      multiple,
      switchRate: eligible.length ? (multiple / eligible.length) * 100 : null,
    },
    distributions,
  };
}

export function formatKpi(id: KpiId, value: number | null): string {
  return value === null
    ? "N/A"
    : id === "switchRate"
      ? `${value.toFixed(1)}%`
      : formatNumber(value);
}
export function formatKpiDelta(id: KpiId, value: number | null): string {
  if (value === null) return "N/A";
  return `${value > 0 ? "+" : ""}${id === "switchRate" ? value.toFixed(1) : formatNumber(value)}${id === "switchRate" ? " pp" : ""}`;
}

function reviewIdentity(result: ProcessingResult, review: ReviewCase): string {
  return [review.leftId, review.rightId]
    .map((id) => {
      const row = result.baseRecords.find((record) => record.id === id)!;
      return JSON.stringify([
        row.patientId,
        row.dob,
        row.name.trim().toLowerCase().replace(/\s+/g, " "),
      ]);
    })
    .sort()
    .join("|");
}
function sarahReview(result: ProcessingResult) {
  return result.reviews.find((review) => {
    const ids = [review.leftId, review.rightId].map(
      (id) => result.baseRecords.find((record) => record.id === id)?.patientId,
    );
    return ids.includes("PAT-1001") && ids.includes("PAT-1099");
  });
}

export function impactUnavailable(
  scenario: ImpactScenario,
  files: SourceFile[],
  result: ProcessingResult | null,
): string | null {
  if (!result) return "Run Silver processing and publish Gold first.";
  if (scenario.kind === "remove-source")
    return files.some((file) => file.connectorId === scenario.connectorId)
      ? null
      : "This connector has no checked data in the published baseline.";
  if (scenario.kind === "reverse-merge")
    return sarahReview(result)?.decision
      ? null
      : "No resolved Sarah / Sara identity review exists in this baseline.";
  if (scenario.kind === "diagnosis")
    return result.cleansedRows.some(
      (row) =>
        row.fields.patient_id === "PAT-1001" &&
        row.fields.diagnosis === "E11.9" &&
        row.source !== "Pharmacy",
    )
      ? null
      : "Sarah has no E11.9 EHR or Claims row to correct.";
  return result.cleansedRows.some(
    (row) =>
      row.source === "Pharmacy" &&
      row.sourceRecordId === "RX-002" &&
      row.fields.medication?.toLowerCase() === "semaglutide",
  )
    ? null
    : "Pharmacy event RX-002 with Semaglutide is absent.";
}

export async function previewImpact(
  files: SourceFile[],
  processing: ProcessingResult,
  privacy: PrivacyResult,
  scenario: ImpactScenario,
): Promise<ImpactResult> {
  if (!canPublishSilver(processing) || !canPublishGold(privacy))
    throw new Error("A valid published Silver and Gold baseline is required.");
  const unavailable = impactUnavailable(scenario, files, processing);
  if (unavailable) throw new Error(unavailable);
  let copied = structuredClone(files);
  const changes: ImpactResult["changes"] = [];
  let title = "";
  if (scenario.kind === "remove-source") {
    const connector = CONNECTORS.find(
      (row) => row.id === scenario.connectorId,
    )!;
    title = `Remove ${connector.name} / ${connector.source}`;
    for (const file of copied.filter(
      (row) => row.connectorId === scenario.connectorId,
    ))
      changes.push({
        record: file.name,
        field: "source membership",
        before: `${file.rows.length} rows`,
        after: "Excluded from preview",
      });
    copied = copied.filter((row) => row.connectorId !== scenario.connectorId);
  } else if (scenario.kind !== "reverse-merge") {
    title =
      scenario.kind === "diagnosis"
        ? "Correct Sarah’s diagnosis: E11.9 → I10"
        : "Correct RX-002: Semaglutide → Metformin";
    for (const row of processing.cleansedRows) {
      const matches =
        scenario.kind === "diagnosis"
          ? row.fields.patient_id === "PAT-1001" &&
            row.fields.diagnosis === "E11.9" &&
            row.source !== "Pharmacy"
          : row.source === "Pharmacy" &&
            row.sourceRecordId === "RX-002" &&
            row.fields.medication?.toLowerCase() === "semaglutide";
      if (!matches) continue;
      const field = scenario.kind === "diagnosis" ? "diagnosis" : "medication";
      const sourceField = row.mappings.find(
        (mapping) => mapping.canonicalField === field,
      )!.sourceField;
      const file = copied.find(
        (file) =>
          file.connectorId === row.connectorId && file.name === row.extract,
      )!;
      const raw = file.rows[row.rowNumber - 1];
      const after = field === "diagnosis" ? "I10" : "Metformin";
      changes.push({
        record: `${row.extract} · row ${row.rowNumber} · ${row.sourceRecordId}`,
        field: sourceField,
        before: String(raw[sourceField]),
        after,
      });
      raw[sourceField] = after;
    }
  }
  let projectedSilver = await processSilver(copied);
  const decisions = new Map(
    processing.reviews.map((review) => [
      reviewIdentity(processing, review),
      review.decision,
    ]),
  );
  projectedSilver = applyReviews({
    ...projectedSilver,
    reviews: projectedSilver.reviews.map((review) => ({
      ...review,
      decision: decisions.get(reviewIdentity(projectedSilver, review)) ?? null,
    })),
  });
  if (scenario.kind === "reverse-merge") {
    const previous = sarahReview(processing)!;
    const target = sarahReview(projectedSilver);
    if (!target)
      throw new Error(
        "Sarah’s review could not be reproduced; no projection was produced.",
      );
    const decision = previous.decision === "approved" ? "rejected" : "approved";
    title = `Sarah / Sara identity merge: ${previous.decision} → ${decision}`;
    changes.push({
      record: "PAT-1001 ↔ PAT-1099",
      field: "stewardship decision",
      before: previous.decision!,
      after: decision,
    });
    projectedSilver = applyReviews({
      ...projectedSilver,
      reviews: projectedSilver.reviews.map((review) =>
        review.id === target.id ? { ...review, decision } : review,
      ),
    });
  }
  const silverReady = canPublishSilver(projectedSilver);
  const projectedPrivacy = silverReady
    ? await processPrivacy(
        projectedSilver.records,
        privacy.options,
        new Date(privacy.processedAt),
      )
    : null;
  const ready = !!projectedPrivacy && canPublishGold(projectedPrivacy);
  const blockedReason = !silverReady
    ? "Projected Silver has unresolved identity reviews or blocking validation failures. Projected Gold KPIs are unavailable."
    : !ready
      ? "Projected Gold validation failed. KPIs are unavailable."
      : null;
  const baseline = calculateAnalytics(privacy.records);
  const projected = ready
    ? calculateAnalytics(projectedPrivacy!.records)
    : null;
  const affected = (id: KpiId) =>
    scenario.kind === "remove-source" ||
    (scenario.kind === "reverse-merge" && id !== "sources") ||
    (scenario.kind === "diagnosis" && id === "diabetes") ||
    (scenario.kind === "medication" &&
      ["medicated", "multiple", "switchRate"].includes(id));
  const inputCount = copied.reduce((sum, file) => sum + file.rows.length, 0);
  const originSilver = scenario.kind === "reverse-merge";
  return {
    id: crypto.randomUUID(),
    scenario: { ...scenario },
    title,
    processedAt: privacy.processedAt,
    baseline,
    projected,
    changes,
    blockedReason,
    comparisons: KPI_DEFINITIONS.map((definition) => {
      const before = baseline.values[definition.id],
        after = projected?.values[definition.id] ?? null;
      const changed = !!projected && before !== after;
      const status = !projected
        ? "blocked"
        : changed
          ? "changed"
          : affected(definition.id)
            ? "affected"
            : "unaffected";
      return {
        id: definition.id,
        before,
        after,
        delta: before === null || after === null ? null : after - before,
        status,
        reason:
          status === "blocked"
            ? blockedReason!
            : status === "changed"
              ? `${title}. ${definition.silver}; ${definition.gold}.`
              : status === "affected"
                ? `The changed input is on this KPI’s dependency path; recalculation produces the same value. ${definition.gold}.`
                : `This scenario does not change the fields or identity inputs used by this KPI. ${definition.gold}.`,
      };
    }),
    stages: [
      {
        name: "Sources",
        affected: !originSilver,
        before: files.reduce((sum, file) => sum + file.rows.length, 0),
        after: inputCount,
        detail: originSilver
          ? "Raw extracts unchanged"
          : `${changes.length} source ${scenario.kind === "remove-source" ? "extracts excluded" : "rows corrected"}`,
      },
      {
        name: "Bronze",
        affected: !originSilver,
        before: processing.inputCount,
        after: projectedSilver.inputCount,
        detail: originSilver
          ? "Bronze rows unchanged"
          : "Copied raw input; existing parsing and mappings preserved",
      },
      {
        name: "Silver",
        affected: true,
        before: processing.records.length,
        after: projectedSilver.records.length,
        detail: `${projectedSilver.inputCount} input − ${projectedSilver.quarantine.length} quarantined − ${projectedSilver.duplicateCount} duplicate = ${projectedSilver.retainedRows.length} retained rows; ${projectedSilver.reviews.filter((row) => !row.decision).length} pending reviews`,
      },
      {
        name: "Gold",
        affected: true,
        before: privacy.records.length,
        after: projected?.values.patients ?? null,
        detail: ready
          ? `Recomputed allowlist and tokens at ${privacy.processedAt}; no identity merge in Gold`
          : blockedReason!,
      },
      {
        name: "KPIs",
        affected: true,
        before: KPI_DEFINITIONS.length,
        after: projected ? KPI_DEFINITIONS.length : null,
        detail: projected
          ? "Aggregate metrics recalculated; values and dependencies compared"
          : "Projection blocked; published baseline preserved",
      },
    ],
  };
}

export async function runAnalytics(
  question: string,
  records: GoldRecord[],
  context: AgentQueryContext = { published: true },
): Promise<AnalyticsResult> {
  await delay();
  const answer = (
    text: string,
    kind: AnalyticsResult["kind"] = "explanation",
    intent: AnalyticsIntent = "workflow",
  ): AnalyticsResult => ({
    text,
    kind,
    intent,
    provenance: "workflow",
    lineage: "overview",
  });
  if (
    /\b(names?|phone|address|identif(?:y|iers?)|individual|raw|ssn|emails?|birth|tokens?|PAT-\d+|Sarah|Sara)\b/i.test(
      question,
    )
  )
    return answer(
      "This local agent provides aggregate analytics and workflow explanations. Individual patient records and identifiers are available only in the internal processing evidence views.",
      "blocked",
    );
  const impactRequested =
    /\b(what.if|impact|changed?|difference|delta)\b/i.test(question) ||
    /^(?:show|explain) (?:the )?(?:selected )?(?:preview|scenario)/i.test(
      question,
    );
  if (impactRequested) {
    const impact = context.impact;
    const implicitFollowup =
      /\b(why|that|it)\b/i.test(question) &&
      !/\b(selected|new|current|this)\b/i.test(question);
    if (
      implicitFollowup &&
      context.previousProvenance === "projected" &&
      context.previousScenarioId !== impact?.id
    ) {
      return answer(
        "The projection discussed earlier is no longer selected. Ask about the selected impact explicitly, or run the earlier scenario again before continuing.",
        "clarification",
        "impact",
      );
    }
    if (!impact)
      return answer(
        "Select a scenario in Lineage and run Preview impact first. The preview compares copied data with published Gold without changing the workspace.",
        "clarification",
        "impact",
      );
    if (!impact.projected)
      return {
        ...answer(
          impact.blockedReason || "The projection is blocked.",
          "explanation",
          "impact",
        ),
        provenance: "projected",
        scenarioId: impact.id,
      };
    return {
      text: `${impact.title}. ${impact.comparisons.filter((row) => row.status === "changed").length} KPIs change. Other dependencies may be affected while their values stay the same. These are projected values; published Gold is unchanged.`,
      kind: "calculated",
      intent: "impact",
      provenance: "projected",
      scenarioId: impact.id,
      lineage: "overview",
      kpi:
        impact.comparisons.find((row) => row.status === "changed")?.id ||
        "patients",
      columns: ["KPI", "Published", "Projected", "Delta", "Reason"],
      rows: impact.comparisons.map((row) => ({
        KPI: KPI_DEFINITIONS.find((def) => def.id === row.id)!.label,
        Published: formatKpi(row.id, row.before),
        Projected: formatKpi(row.id, row.after),
        Delta: formatKpiDelta(row.id, row.delta),
        Reason: row.reason,
      })),
    };
  }
  // Workflow explanations contain rules only, never source snapshots or token mappings.
  if (
    /\b(explain|how (?:does|do|is|are)|what is|what are|why)\b/i.test(question)
  ) {
    if (/connector|bronze|extract|pre.ingestion/i.test(question))
      return answer(
        "Connect retrieves bundled synthetic extracts. Checks parse supported CSV/JSON and separate corrupted and unsupported files. Only valid extracts can enter Bronze; raw values are preserved for Silver.",
      );
    if (
      /silver|cleans|dedup|quarantin|surviv|matching|merge|standardiz/i.test(
        question,
      )
    )
      return answer(
        "Silver maps source fields, normalizes whitespace/contact/date values, quarantines invalid required data and removes identical duplicate keys. Conflicting keys are quarantined. Exact-ID demographic links and manual candidate reviews feed field-update-aware EHR → Claims → Member → Pharmacy survivorship. Unresolved reviews or blocking validation prevent publication.",
      );
    if (/gold|privacy|de.identif|tokeniz|sensitive/i.test(question))
      return answer(
        "Gold identifies populated fields throughout the master, excludes direct identifiers and trace metadata, generalizes DOB to an age band and event dates to months, then assigns sequential demonstration tokens by master ID. All three steps and publication validation must pass. Only the allowlisted records enter analytics.",
      );
    if (/lineage|kpi|workflow|process/i.test(question))
      return answer(
        "Lineage traces source fields through Bronze, Silver and Gold into aggregate KPIs. Run a curated what-if preview to see stage counts, changed values, affected dependencies and explanations. Published data stays unchanged.",
      );
  }
  let intent: AnalyticsIntent | undefined;
  if (/switch|multiple dated/i.test(question)) intent = "switch";
  else if (/practice|provider/i.test(question)) intent = "practice";
  else if (/diabet/i.test(question)) intent = "diabetes";
  else if (/diagnos|cohort/i.test(question)) intent = "cohort";
  else if (/medication|drug|therap/i.test(question)) intent = "medication";
  else if (/source|feed|coverage/i.test(question)) intent = "source";
  else if (/how many|count|overview|summary|patients/i.test(question))
    intent = "overview";
  else if (
    /^(and |also |again|what about|show (it|that)|break (it|that) down|why\??$)/i.test(
      question.trim(),
    )
  ) {
    const previous = context.previousIntent;
    if (previous === "impact")
      return runAnalytics("Explain the selected impact", records, context);
    if (previous && !["workflow", "overview"].includes(previous))
      intent = previous;
    else
      return answer(
        "Which breakdown would you like: diagnoses, practices, medications or source coverage?",
        "clarification",
      );
  }
  if (!intent)
    return answer(
      "I can explain the workflow or calculate patient counts, diagnosis/diabetes cohorts, practices, medications, source coverage and the therapy-switch demo proxy. Try a topic or select a suggestion; no language model is connected.",
      "unsupported",
    );
  if (!context.published)
    return answer(
      "Publish Gold to calculate dataset metrics. You can ask about connector checks, Silver processing, Gold privacy or lineage now.",
      "explanation",
      intent,
    );
  const explicitProjection = /\b(projected?|preview|scenario)\b/i.test(
    question,
  );
  const explicitPublished =
    !explicitProjection && /\b(published|gold|current)\b/i.test(question);
  const projectedScope =
    !explicitPublished &&
    (explicitProjection || context.previousProvenance === "projected");
  if (
    projectedScope &&
    (!context.impact?.projected ||
      (!explicitProjection && context.previousScenarioId !== context.impact.id))
  )
    return answer(
      "The previous projection is no longer selected or is blocked. Run a lineage preview, then ask about its projected KPIs, or ask for published Gold metrics.",
      "clarification",
    );
  const data = projectedScope
      ? context.impact!.projected!
      : calculateAnalytics(records),
    values = data.values;
  let chart: { label: string; value: number }[] = [],
    text = "",
    lineage: AnalyticsResult["lineage"] = "overview";
  let metrics: AnalyticsResult["metrics"];
  let kpi: KpiId = "patients";
  if (intent === "switch") {
    lineage = "medication";
    kpi = "switchRate";
    text = `${values.multiple} of ${values.medicated} patients with medication data have multiple distinct dated medications. This is a demonstration proxy across the entire dataset, not a clinically validated switch definition or a six-month filter.`;
    metrics = ["medicated", "multiple", "switchRate"].map((id) => ({
      label: KPI_DEFINITIONS.find((def) => def.id === id)!.label,
      value: formatKpi(id as KpiId, values[id as KpiId]),
    }));
    chart = projectedScope
      ? []
      : distribution(
          records
            .filter(
              (row) =>
                new Set(
                  row.medication_events.map((event) =>
                    event.medication.toLowerCase(),
                  ),
                ).size > 1,
            )
            .map((row) => {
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
  } else if (intent === "practice") {
    lineage = "practice";
    kpi = "practices";
    chart = data.distributions.practice;
    text = `${values.practices} distinct practice labels. Patient counts can overlap across practices. Ownership is unavailable, so independence cannot be inferred.`;
    metrics = [
      {
        label: "Distinct practices",
        value: formatKpi("practices", values.practices),
      },
    ];
  } else if (intent === "cohort" || intent === "diabetes") {
    lineage = "cohort";
    kpi = "diabetes";
    chart = data.distributions.diagnosis.filter(
      (row) => intent !== "diabetes" || /^E1[0-4]/i.test(row.label),
    );
    text =
      "Patient counts by diagnosis code. Patients can contribute to multiple codes. The illustrative diabetes cohort counts each patient once when any diagnosis has an E10–E14 prefix.";
    metrics = [
      {
        label: "Diabetes cohort patients",
        value: formatKpi("diabetes", values.diabetes),
      },
    ];
  } else if (intent === "medication") {
    lineage = "medication";
    kpi = "medicated";
    chart = data.distributions.medication;
    text =
      "Patient counts by medication label; labels are not clinically reconciled.";
  } else {
    chart = data.distributions.source;
    kpi = intent === "source" ? "sources" : "patients";
    text = `${values.patients} published patient masters across ${values.sources} feeds. Source coverage overlaps because a patient may have records in several feeds.`;
    metrics = [
      {
        label: "Published patient records",
        value: formatKpi("patients", values.patients),
      },
      { label: "Source feeds", value: formatKpi("sources", values.sources) },
    ];
  }
  return {
    text: `${projectedScope ? `Projected scenario: ${context.impact!.title}. Published Gold is unchanged. ` : ""}${chart.length || (projectedScope && intent === "switch") ? text : `${text} No matching categories or dated events.`}`,
    kind: "calculated",
    intent,
    provenance: projectedScope ? "projected" : "published",
    scenarioId: projectedScope ? context.impact!.id : undefined,
    metrics,
    columns: ["Category", "Patients"],
    rows: chart.map((row) => ({ Category: row.label, Patients: row.value })),
    chart,
    lineage,
    kpi,
  };
}
