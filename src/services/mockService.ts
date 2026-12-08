import type {
  AnalyticsResult,
  ConnectorDefinition,
  ConnectorId,
  ConnectorScan,
  DataRow,
  ExtractInspection,
  GoldRecord,
  MasterRecord,
  PrivacyOptions,
  PrivacyResult,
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
    return Object.fromEntries(headers.map((key, i) => [key, values[i].trim()]));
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

const normalizeKey = (key: string) =>
  key
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
function normalized(row: DataRow): DataRow {
  return Object.fromEntries(
    Object.entries(row).map(([key, value]) => [
      normalizeKey(key),
      typeof value === "string" ? value.trim() : value,
    ]),
  );
}
function get(row: DataRow, ...keys: string[]): string {
  for (const key of keys) {
    const value = row[key];
    if (
      (typeof value === "string" || typeof value === "number") &&
      String(value).trim()
    )
      return String(value).trim();
  }
  return "";
}
function nameSimilarity(a: string, b: string) {
  const clean = (value: string) =>
    value.toLowerCase().replace(/[^a-z0-9]/g, "");
  a = clean(a);
  b = clean(b);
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

function mergeRecords(
  left: MasterRecord,
  right: MasterRecord,
  confidence: number,
): MasterRecord {
  return {
    ...left,
    name: left.name || right.name,
    dob: left.dob || right.dob,
    phone: left.phone || right.phone,
    email: left.email || right.email,
    diagnosis: unique([...left.diagnosis, ...right.diagnosis]),
    practices: unique([...left.practices, ...right.practices]),
    medications: unique([...left.medications, ...right.medications]),
    events: [...left.events, ...right.events],
    sources: unique([...left.sources, ...right.sources]),
    sourceRecords: [...left.sourceRecords, ...right.sourceRecords],
    confidence,
  };
}

export function applyReviews(result: ProcessingResult): ProcessingResult {
  const records = result.baseRecords.map((record) => ({ ...record }));
  for (const review of result.reviews) {
    if (review.decision !== "approved") continue;
    const left = records.findIndex((record) => record.id === review.leftId);
    const right = records.findIndex((record) => record.id === review.rightId);
    if (left >= 0 && right >= 0) {
      records[left] = mergeRecords(
        records[left],
        records[right],
        review.confidence,
      );
      records.splice(right, 1);
    }
  }
  return { ...result, records };
}

export async function processSilver(
  files: SourceFile[],
): Promise<ProcessingResult> {
  await delay();
  const grouped = new Map<string, MasterRecord>();
  const seen = new Set<string>();
  let duplicateCount = 0,
    standardizedCount = 0;
  for (const file of files) {
    file.rows.forEach((raw, index) => {
      const row = normalized(raw);
      if (JSON.stringify(raw) !== JSON.stringify(row)) standardizedCount++;
      const fingerprint = JSON.stringify([
        file.source,
        Object.entries(row).sort(([a], [b]) => a.localeCompare(b)),
      ]);
      if (seen.has(fingerprint)) {
        duplicateCount++;
        return;
      }
      seen.add(fingerprint);
      const patientId = get(
        row,
        "patient_id",
        "patientid",
        "patient_identifier",
      );
      const name =
        get(row, "patient_name", "name", "full_name") ||
        [get(row, "first_name"), get(row, "last_name")]
          .filter(Boolean)
          .join(" ");
      // Missing IDs are kept separate; names alone never cause an automatic merge.
      const key = patientId
        ? `patient:${patientId.toUpperCase()}`
        : `row:${file.id}:${index}`;
      const medication = get(row, "medication", "drug", "drug_name");
      const date = get(row, "dispense_date", "event_date", "date");
      const record: MasterRecord = {
        id:
          grouped.get(key)?.id ||
          `HCP-${String(grouped.size + 1).padStart(4, "0")}`,
        patientId: patientId || "Unspecified",
        name,
        dob: get(row, "dob", "date_of_birth", "birth_date"),
        phone: get(row, "phone", "phone_number"),
        email: get(row, "email"),
        diagnosis: [get(row, "diagnosis", "diagnosis_code")]
          .filter(Boolean)
          .map((value) => value.toUpperCase()),
        practices: [
          get(row, "practice", "practice_name", "provider_practice"),
        ].filter(Boolean),
        medications: [medication].filter(Boolean),
        events: medication && date ? [{ medication, date }] : [],
        sources: [file.source],
        sourceRecords: [`${file.name}:${index + 1}`],
        confidence: patientId ? 100 : 0,
      };
      const previous = grouped.get(key);
      grouped.set(key, previous ? mergeRecords(previous, record, 100) : record);
    });
  }
  const records = [...grouped.values()];
  const reviews: ProcessingResult["reviews"] = [];
  const used = new Set<string>();
  // Keep this intentionally bounded: illustrative matching, not an MDM engine.
  const candidates = records.slice(0, 500);
  for (let i = 0; i < candidates.length && reviews.length < 20; i++) {
    const left = candidates[i];
    if (used.has(left.id)) continue;
    for (let j = i + 1; j < candidates.length; j++) {
      const right = candidates[j];
      if (used.has(right.id)) continue;
      const confidence = Math.min(95, nameSimilarity(left.name, right.name));
      if (confidence >= 75) {
        reviews.push({
          id: `review-${reviews.length + 1}`,
          leftId: left.id,
          rightId: right.id,
          leftName: left.name,
          rightName: right.name,
          confidence,
          decision: null,
        });
        used.add(left.id);
        used.add(right.id);
        break;
      }
    }
  }
  const inputCount = files.reduce((sum, file) => sum + file.rows.length, 0);
  return {
    inputCount,
    uniqueCount: inputCount - duplicateCount,
    duplicateCount,
    standardizedCount,
    baseRecords: records,
    records,
    reviews,
  };
}

function ageBand(dob: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dob)) return "Unknown";
  const birth = new Date(`${dob}T00:00:00Z`);
  const now = new Date();
  if (!Number.isFinite(birth.getTime()) || birth > now) return "Unknown";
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

export async function processPrivacy(
  records: MasterRecord[],
  options: PrivacyOptions,
): Promise<PrivacyResult> {
  await delay();
  const sensitiveValues = records.reduce(
    (sum, row) =>
      sum +
      [
        row.name,
        row.patientId === "Unspecified" ? "" : row.patientId,
        row.dob,
        row.phone,
        row.email,
      ].filter(Boolean).length,
    0,
  );
  const goldRecords = records.map((row, index): GoldRecord => ({
    // Sequential demo tokens are deliberately not a production tokenization scheme.
    patient_token: options.tokenize
      ? `PTK-${String(index + 1).padStart(6, "0")}`
      : "",
    age_band: options.deidentify
      ? ageBand(row.dob)
      : "Pending de-identification",
    diagnoses: row.diagnosis,
    practices: row.practices,
    medications: row.medications,
    medication_events: row.events
      .filter((event) => /^\d{4}-\d{2}-\d{2}$/.test(event.date))
      .map((event) => ({
        medication: event.medication,
        month: event.date.slice(0, 7),
      })),
    sources: row.sources,
  }));
  return {
    records: goldRecords,
    sensitiveValues: options.identify ? sensitiveValues : 0,
    removedValues: options.deidentify ? sensitiveValues : 0,
    options: { ...options },
    validations: [
      {
        label: "Sensitive-field identification selected",
        passed: options.identify,
      },
      {
        label: "Direct identifiers excluded; dates generalized",
        passed: options.deidentify,
      },
      {
        label: "Every patient has a unique demo token",
        passed:
          options.tokenize &&
          new Set(goldRecords.map((row) => row.patient_token)).size ===
            records.length,
      },
      {
        label: "Output row count matches approved Silver",
        passed: goldRecords.length === records.length && records.length > 0,
      },
    ],
  };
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
