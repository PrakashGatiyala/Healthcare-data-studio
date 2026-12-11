import type {
  DatasetKind,
  ModelEntity,
  ModelRelationship,
  RuleDefinition,
  ProductContract,
  KnowledgeEntry,
  Layer,
  ProductMetric,
} from "../domain";
export const VERSIONS = {
  model: "healthcare-model/2.1",
  rules: "rules/3.0",
  ontology: "healthcare-ontology/2.1",
  matching: "simulated-match/2.0",
};
export const MATCHING_ATTRIBUTES = [
  { field: "first_name", label: "First name", weight: 15, fuzzy: true },
  { field: "last_name", label: "Last name", weight: 15, fuzzy: true },
  { field: "dob", label: "DOB", weight: 30, fuzzy: false },
  { field: "phone", label: "Phone", weight: 20, fuzzy: false },
  { field: "address", label: "Address", weight: 10, fuzzy: false },
  { field: "postal_code", label: "Postal code", weight: 5, fuzzy: false },
  { field: "gender", label: "Gender", weight: 5, fuzzy: false },
] as const;
export const SURVIVOR_PRIORITY = [
  "EHR",
  "Claims",
  "Membership",
  "Pharmacy",
] as const;
export const SOURCE_BUSINESS_NAMES = {
  EHR: "Patient care records",
  Claims: "Medical claims",
  Pharmacy: "Medication dispensing",
  Membership: "Member enrollment & coverage",
};
export const SNAPSHOT_DATE = "2026-12-01";
export const DATASETS: Record<
  string,
  { kind: DatasetKind; label: string; grain: string }
> = {
  "ehr_synthetic.csv": {
    kind: "ehr",
    label: "EHR patients",
    grain: "One source patient",
  },
  "claims_synthetic.csv": {
    kind: "claims",
    label: "Claim headers & outcomes",
    grain: "One source claim; duplicate retained in Bronze",
  },
  "pharmacy_synthetic.csv": {
    kind: "pharmacy",
    label: "Medication events",
    grain: "One dispense event",
  },
  "members.json": {
    kind: "members",
    label: "Payer members",
    grain: "One payer + member ID",
  },
  "coverage.json": {
    kind: "coverage",
    label: "Coverage periods",
    grain: "One coverage period",
  },
  "claim_lines.csv": {
    kind: "claimLines",
    label: "Claim lines",
    grain: "One claim + line number",
  },
  "providers.csv": {
    kind: "providers",
    label: "Provider directory",
    grain: "One provider ID",
  },
};
export const datasetKind = (file: {
  name: string;
  datasetKind?: DatasetKind;
  source?: string;
}): DatasetKind =>
  file.datasetKind ||
  DATASETS[file.name]?.kind ||
  (file.source === "EHR"
    ? "ehr"
    : file.source === "Pharmacy"
      ? "pharmacy"
      : file.source === "Membership"
        ? "members"
        : "claims");
export const isClinicalDataset = (file: Parameters<typeof datasetKind>[0]) =>
  ["ehr", "claims", "pharmacy"].includes(datasetKind(file));
const fields = (
  items: [string, string, boolean, string][],
): ModelEntity["fields"] =>
  items.map(([name, type, required, description]) => ({
    name,
    type,
    required,
    description,
  }));
export const ENTITIES: ModelEntity[] = [
  {
    id: "Person",
    label: "Person / golden record",
    layer: "silver",
    grain: "One resolved person",
    description:
      "Best supported demographics, accepted identity links and provenance; not an insurance membership.",
    synonyms: ["patient", "golden record", "master patient", "person master"],
    ruleIds: ["ID-001", "ID-002", "SUR-001"],
    fields: fields([
      [
        "first_name",
        "string | null",
        false,
        "Explicit supplied first name; never inferred from full name",
      ],
      ["last_name", "string | null", false, "Explicit supplied last name"],
      [
        "address",
        "string | null",
        false,
        "Supplied residential address; private",
      ],
      [
        "postal_code",
        "string | null",
        false,
        "Supplied postal code; no geographic inference",
      ],
      [
        "gender",
        "string | null",
        false,
        "Supplied gender label; never inferred",
      ],
      ["person_id", "string", true, "Stable mastered identity"],
      ["name", "string", false, "Winning display name"],
      ["dob", "date", false, "Validated date of birth"],
      [
        "source_identities",
        "SourceIdentity key[]",
        true,
        "Namespaced source-identity references",
      ],
      ["phone", "string | null", false, "Winning supported phone value"],
      ["email", "string | null", false, "Winning valid email value"],
      [
        "provenance",
        "string[]",
        true,
        "Contributing and duplicate row references",
      ],
    ]),
  },
  {
    id: "SourceIdentity",
    label: "Source identity",
    layer: "silver",
    grain: "One source-scoped patient identity",
    description:
      "Native patient identifiers are scoped to their source; equal strings alone do not establish identity.",
    synonyms: ["source patient", "alias", "native patient id"],
    ruleIds: ["ID-001"],
    fields: fields([
      ["identity_id", "string", true, "Source namespace + patient ID"],
      ["source", "string", true, "Identifier namespace"],
      ["patient_id", "string", true, "Source identifier"],
      ["person_id", "string", true, "Mastered person reference"],
    ]),
  },
  {
    id: "IdentityCrosswalk",
    label: "Identity crosswalk",
    layer: "silver",
    grain: "One verified identifier association",
    description:
      "Explicit enterprise keys support deterministic links; membership links never depend on subscriber-name similarity.",
    synonyms: ["crosswalk", "enterprise identity", "verified link"],
    ruleIds: ["ID-001"],
    fields: fields([
      [
        "enterprise_person_key",
        "string",
        true,
        "Verified enterprise namespace",
      ],
      ["person_id", "string", true, "Linked person"],
      ["provenance", "string[]", true, "Evidence for the link"],
    ]),
  },
  {
    id: "Member",
    label: "Member",
    layer: "silver",
    grain: "One payer + member ID",
    description:
      "A payer-specific role linked to a person; a person may have multiple memberships.",
    synonyms: ["insured", "beneficiary", "enrollee", "membership"],
    ruleIds: ["REF-001"],
    fields: fields([
      [
        "first_name",
        "string | null",
        false,
        "Explicit supplied first name; never inferred from full name",
      ],
      ["last_name", "string | null", false, "Explicit supplied last name"],
      [
        "address",
        "string | null",
        false,
        "Supplied residential address; private",
      ],
      [
        "postal_code",
        "string | null",
        false,
        "Supplied postal code; no geographic inference",
      ],
      [
        "gender",
        "string | null",
        false,
        "Supplied gender label; never inferred",
      ],
      [
        "patient_name",
        "string | null",
        false,
        "Optional supplied patient attribute",
      ],
      ["dob", "string | null", false, "Optional supplied patient attribute"],
      ["phone", "string | null", false, "Optional supplied patient attribute"],
      ["email", "string | null", false, "Optional supplied patient attribute"],
      ["member_id", "string", true, "Payer-scoped identifier"],
      ["payer_id", "string", true, "Payer namespace"],
      ["enterprise_person_key", "string", true, "Verified person crosswalk"],
      ["person_id", "string", false, "Resolved person reference"],
      ["plan", "string", true, "Payer plan label"],
      [
        "status",
        "string",
        false,
        "Source membership status; coverage has its own dates",
      ],
    ]),
  },
  {
    id: "Coverage",
    label: "Coverage",
    layer: "silver",
    grain: "One member coverage period",
    description:
      "Effective periods and plan details are retained separately from person demographics.",
    synonyms: ["eligibility", "enrollment", "insurance", "plan"],
    ruleIds: ["REF-001", "REF-002"],
    fields: fields([
      ["coverage_id", "string", true, "Coverage key"],
      ["member_id", "string", true, "Member foreign key"],
      ["payer_id", "string", true, "Payer namespace"],
      ["start_date", "date", true, "Inclusive effective date"],
      ["end_date", "date", true, "Inclusive end date"],
      ["plan", "string", true, "Plan for this recorded coverage period"],
    ]),
  },
  {
    id: "Provider",
    label: "Provider",
    layer: "silver",
    grain: "One provider ID",
    description: "Reference directory used to validate claim attribution.",
    synonyms: ["provider directory"],
    ruleIds: ["REF-001"],
    fields: fields([
      ["provider_id", "string", true, "Provider key"],
      ["practice", "string", true, "Practice attribution"],
    ]),
  },
  {
    id: "Practice",
    label: "Practice",
    layer: "silver",
    grain: "One practice label in this demo",
    description:
      "A practice is not necessarily an independent provider organization.",
    synonyms: ["clinic", "practice attribution"],
    ruleIds: ["CAN-001"],
    fields: fields([["practice", "string", true, "Normalized display label"]]),
  },
  {
    id: "Claim",
    label: "Claim header",
    layer: "silver",
    grain: "One connector + claim ID",
    description:
      "Submitted transaction totals are counted once per accepted claim, not once per joined line.",
    synonyms: ["claim", "medical claim", "claim header", "submitted"],
    ruleIds: ["CLM-001", "CLM-002", "CLM-003"],
    fields: fields([
      ["claim_id", "string", true, "Native claim key"],
      ["member_id", "string", true, "Payer membership"],
      ["payer_id", "string", true, "Payer namespace"],
      ["provider_id", "string", true, "Provider reference"],
      ["service_date", "date", true, "Service date"],
      ["submitted_amount", "decimal", true, "Submitted charge, not payment"],
      ["person_id", "string", true, "Mastered person association"],
      [
        "diagnosis",
        "string",
        false,
        "Claim-recorded normalized diagnosis code",
      ],
    ]),
  },
  {
    id: "ClaimLine",
    label: "Claim line",
    layer: "silver",
    grain: "One claim ID + line number",
    description:
      "Line charges reconcile to the claim header. Header measures never aggregate over this join.",
    synonyms: ["line item", "service line", "procedure"],
    ruleIds: ["CLM-002"],
    fields: fields([
      ["claim_id", "string", true, "Parent claim"],
      ["line_number", "integer", true, "Sequence within claim"],
      ["submitted_amount", "decimal", true, "Line charge"],
      ["service_category", "string", true, "Illustrative service label"],
    ]),
  },
  {
    id: "Adjudication",
    label: "Adjudication outcome",
    layer: "silver",
    grain: "One supplied current outcome per accepted claim",
    description:
      "Approved, denied and pending are sourced facts, not decisions made by this application.",
    synonyms: [
      "payment",
      "paid",
      "allowed",
      "denied",
      "denial",
      "adjudication",
    ],
    ruleIds: ["CLM-001", "MET-003"],
    fields: fields([
      ["claim_id", "string", true, "Claim reference"],
      ["outcome", "enum", true, "approved | denied | pending"],
      ["allowed_amount", "decimal | null", false, "Unknown while pending"],
      [
        "paid_amount",
        "decimal | null",
        false,
        "Unknown is different from zero",
      ],
    ]),
  },
  {
    id: "Diagnosis",
    label: "Diagnosis association",
    layer: "silver",
    grain: "One person/claim + code association",
    description:
      "Member conditions and claim diagnoses have different populations and query paths.",
    synonyms: ["diagnosis", "condition", "diabetes", "cohort"],
    ruleIds: ["CAN-001", "MET-001"],
    fields: fields([
      ["person_id", "string", true, "Person reference"],
      ["claim_id", "string | null", false, "Present for a claim association"],
      ["code", "string", true, "Normalized code; no terminology certification"],
    ]),
  },
  {
    id: "MedicationEvent",
    label: "Medication event",
    layer: "silver",
    grain: "One native Rx event",
    description:
      "Distinct events survive identity merging. Multiple medications are only a switch demonstration proxy.",
    synonyms: ["medication", "drug", "pharmacy", "dispense", "therapy"],
    ruleIds: ["DQ-001", "SUR-001"],
    fields: fields([
      ["rx_id", "string", true, "Event key"],
      ["person_id", "string", true, "Person reference"],
      ["medication", "string", true, "Normalized label"],
      ["date", "date", true, "Dispense date"],
    ]),
  },
  {
    id: "Provenance",
    label: "Provenance",
    layer: "silver",
    grain: "One source-row reference",
    description:
      "Connector, extract, original row and duplicate contributions are retained for audit.",
    synonyms: ["lineage", "trace", "source row"],
    ruleIds: ["PUB-001"],
    fields: fields([
      ["locator", "string", true, "Connector/extract/row"],
      ["rule_id", "string", false, "Applied rule"],
    ]),
  },
  {
    id: "RuleExecution",
    label: "Rule execution",
    layer: "silver",
    grain: "One rule per run",
    description:
      "Versioned execution evidence connects rule definitions to measured populations and issues.",
    synonyms: ["business rule", "validation", "quality"],
    ruleIds: ["PUB-001"],
    fields: fields([
      ["rule_id", "string", true, "Versioned catalog reference"],
      ["checked", "integer", true, "Population"],
      ["issues", "integer", true, "Measured failures or warnings"],
    ]),
  },
  {
    id: "Stewardship",
    label: "Stewardship decision",
    layer: "silver",
    grain: "One candidate decision",
    description:
      "Approval, rejection and undo rebuild masters from immutable inputs.",
    synonyms: [
      "review",
      "approve",
      "reject",
      "matching",
      "identity resolution",
    ],
    ruleIds: ["ID-002"],
    fields: fields([
      ["candidate_id", "string", true, "Review key"],
      ["decision", "enum | null", false, "approved | rejected | pending"],
    ]),
  },
  {
    id: "Member360",
    label: "Member 360",
    layer: "gold",
    grain: "One payer-member per snapshot",
    description:
      "Member view assembled from the published Silver foundation, with private identities removed.",
    synonyms: ["member 360", "member analytics", "population"],
    ruleIds: ["GOLD-001", "PRV-001", "MET-001"],
    fields: fields([
      ["member_token", "string", true, "Demo join token"],
      ["person_token", "string", true, "Private-key-free person association"],
      ["as_of", "date", true, "Analytical snapshot"],
      ["plan", "string", true, "Payer plan label for the member snapshot"],
      ["active_coverage", "boolean", true, "Coverage effective at snapshot"],
      ["diagnoses", "string[]", true, "Member conditions"],
      ["known_paid_amount", "decimal | null", false, "Known outcomes only"],
      ["practices", "string[]", true, "Associated practice labels"],
      ["medications", "string[]", true, "Normalized medication labels"],
      [
        "medication_events",
        "{medication, month}[]",
        true,
        "Distinct generalized dispense events",
      ],
      [
        "claim_count",
        "integer | null",
        false,
        "Full validated claim population; unavailable if source tables are absent",
      ],
      ["sources", "string[]", true, "Contributing clinical feeds"],
    ]),
  },
  {
    id: "Claims360",
    label: "Claims 360",
    layer: "gold",
    grain: "One accepted claim header; separate line table",
    description:
      "Financial facts, explicit outcomes and member/provider attribution at declared grains.",
    synonyms: [
      "claims 360",
      "claims analytics",
      "financial analytics",
      "spend",
    ],
    ruleIds: ["GOLD-001", "PRV-001", "CLM-002", "MET-002", "MET-003"],
    fields: fields([
      ["claim_token", "string", true, "Demo transaction token"],
      ["member_token", "string", true, "Shared member join key"],
      ["service_month", "YYYY-MM", true, "Generalized date"],
      ["submitted_amount", "decimal", true, "Header charge"],
      [
        "paid_amount",
        "decimal | null",
        false,
        "Sourced payment; pending is null",
      ],
      [
        "provider",
        "string",
        true,
        "Practice label from the provider directory",
      ],
      ["diagnosis", "string", false, "Diagnosis recorded on the claim"],
      [
        "allowed_amount",
        "decimal | null",
        false,
        "Known supplied allowed amount",
      ],
      ["outcome", "enum", true, "approved | denied | pending"],
      [
        "coverage_exception",
        "boolean",
        true,
        "Service outside recorded coverage; never infers denial",
      ],
    ]),
  },
];
export const RELATIONSHIPS: ModelRelationship[] = [
  ["Person", "SourceIdentity", "has source identity", "1:N"],
  ["Person", "IdentityCrosswalk", "has verified crosswalk", "1:N"],
  ["Person", "Member", "has payer role", "1:N"],
  ["Member", "Coverage", "has coverage period", "1:N"],
  ["Member", "Claim", "has claim", "1:N"],
  ["Claim", "ClaimLine", "contains service line", "1:N"],
  ["Claim", "Adjudication", "has supplied current outcome", "1:0..1"],
  ["Claim", "Provider", "attributed to", "N:1"],
  ["Provider", "Practice", "practices at", "N:1"],
  ["Person", "Diagnosis", "has condition", "1:N"],
  ["Claim", "Diagnosis", "records diagnosis", "1:N"],
  ["Person", "MedicationEvent", "has dispense event", "1:N"],
  ["Person", "Provenance", "traces to", "1:N"],
  ["Stewardship", "Person", "controls candidate merge", "N:1"],
  ["RuleExecution", "Provenance", "records transformation", "N:N"],
  ["Member", "Member360", "projects to", "1:1 per snapshot"],
  ["Claim", "Claims360", "projects to", "1:1 per snapshot"],
  ["Member360", "Claims360", "joins through member_token", "1:N"],
].map(([from, to, label, cardinality]) => ({ from, to, label, cardinality }));
const BUSINESS_CONTEXT: Record<string, [string, string]> = {
  "ING-001": [
    "Can we receive these healthcare records safely?",
    "Accept readable patient, claim, medication and enrollment files; set damaged or unsupported files aside for investigation.",
  ],
  "CAN-001": [
    "Do different systems mean the same thing by these patient details?",
    "Give dates of birth, patient names and healthcare events consistent business meanings while preserving their source.",
  ],
  "DQ-001": [
    "Are these records reliable enough to use?",
    "Set invalid claims and patient records aside; retain usable records and flag missing or invalid optional contacts.",
  ],
  "DUP-001": [
    "Was the same claim or medication event sent more than once?",
    "Count identical repeated submissions once; investigate conflicting submissions without losing their source evidence.",
  ],
  "ID-001": [
    "Is there a verified association for this patient across systems?",
    "Link only verified identities with compatible dates of birth; keep unrelated source identifiers separate.",
  ],
  "ID-002": [
    "Could Sarah Johnson and Sara Jonson be the same patient?",
    "Compare seven patient attributes and show their contribution; a steward approves or rejects uncertain associations.",
  ],
  "SUR-001": [
    "Which patient details should appear in the golden record?",
    "Select valid, reliably updated values, using EHR \u2192 Claims \u2192 Member \u2192 Pharmacy when times tie or cannot be compared. Keep every distinct healthcare event.",
  ],
  "REF-001": [
    "Can this membership, provider or claim detail be associated reliably?",
    "Associate members with the correct payer, coverage and verified patient; avoid assumed associations.",
  ],
  "REF-002": [
    "Was coverage recorded for the date of care?",
    "Flag care outside recorded coverage for investigation; do not infer that the claim was denied.",
  ],
  "CLM-001": [
    "What was billed, allowed and paid?",
    "Use the supplied financial outcome; pending amounts remain unknown and are never treated as zero.",
  ],
  "CLM-002": [
    "Do the billed services add up to the submitted claim?",
    "Verify service charges against the claim total before making the claim available for reporting.",
  ],
  "CLM-003": [
    "Should reporting include claims still awaiting a decision?",
    "Include validated pending claims by default; preview finalized-only reporting without changing live results.",
  ],
  "ASOF-001": [
    "Do these events belong in this reporting period?",
    "Exclude future events from the reporting snapshot until its declared date includes them.",
  ],
  "PRV-001": [
    "Can we provide useful insights without exposing patient identities?",
    "Remove identifying details and provide approved age bands, months and demonstration tokens.",
  ],
  "GOLD-001": [
    "Is each business view ready to share?",
    "Release Member 360 and Claims 360 independently when their checks pass.",
  ],
  "MET-001": [
    "How many members have a recorded diabetes diagnosis?",
    "Count each member once for E10\u2013E14 diagnoses; distinguish member conditions from claim diagnoses.",
  ],
  "MET-002": [
    "What are the total healthcare claim amounts?",
    "Count billed, allowed and paid amounts once per claim, without multiplying them by the number of services.",
  ],
  "MET-003": [
    "What share of decided claims were denied?",
    "Divide denied claims by finalized claims; exclude pending claims from that denominator.",
  ],
  "MET-004": [
    "Which members have multiple recorded medications?",
    "Show a dispensing-based demonstration proxy, not a clinical conclusion that treatment switched.",
  ],
  "PUB-001": [
    "Can we explain every accepted, excluded or reviewed record?",
    "Account for all submissions and resolve identity reviews before sharing trusted patient records.",
  ],
  "RAG-001": [
    "Can the agent explain its answer using approved evidence?",
    "Retrieve the relevant business definition and calculate answers only from published business views.",
  ],
};
const BUSINESS_OUTCOMES: Record<string, string> = {
  "ING-001":
    "Usable healthcare files are ready; failed files have an investigation reason.",
  "CAN-001":
    "A consistent patient and healthcare-event view with the original source preserved.",
  "DQ-001":
    "Reliable records can proceed; unusable records and optional contact warnings remain visible.",
  "DUP-001":
    "A repeated submission does not inflate patient activity or financial totals.",
  "ID-001":
    "Verified patient associations across systems with no assumed matches.",
  "ID-002":
    "A visible approve-or-reject decision for each uncertain patient association.",
  "SUR-001":
    "A patient golden record with an explanation for every selected detail.",
  "REF-001":
    "Members, coverage, providers and claim details are associated reliably.",
  "REF-002":
    "Potential coverage exceptions are visible without inventing a claim outcome.",
  "CLM-001":
    "Trustworthy billed, allowed and paid summaries with unknown amounts preserved.",
  "CLM-002": "Reporting totals agree with the underlying billed services.",
  "CLM-003":
    "A clear distinction between pending activity and finalized claims.",
  "ASOF-001": "An internally consistent reporting period.",
  "PRV-001":
    "Approved business insights with patient-identifying details excluded.",
  "GOLD-001":
    "Each business view is shared only when its own requirements pass.",
  "MET-001": "A consistent diabetes member count.",
  "MET-002": "Financial totals without repeated claim amounts.",
  "MET-003": "A denial rate based only on claims with a finalized decision.",
  "MET-004":
    "An explained medication-activity indicator with its limitations visible.",
  "PUB-001":
    "Trusted patient records supported by complete accounting and resolved reviews.",
  "RAG-001":
    "Answers supported by approved definitions, calculated results and citations.",
};
export const RULES: RuleDefinition[] = [
  [
    "ING-001",
    "bronze",
    "Supported extract inspection",
    "CSV/JSON must parse; malformed files and unsupported formats are excluded.",
    "Raw extracts",
    "Quarantine extract; preserve diagnostic",
    "blocking",
    "scanSource",
  ],
  [
    "CAN-001",
    "silver",
    "Canonical field mapping",
    "Map source aliases and attach connector, extract, row and native key.",
    "EHR, Claims, Pharmacy",
    "Map fields; preserve raw values",
    "blocking",
    "processSilver",
  ],
  [
    "DQ-001",
    "silver",
    "Required values, dates and amounts",
    "Required native keys, valid supplied dates and nonnegative two-decimal amounts. Invalid optional contacts become null.",
    "Canonical rows",
    "Quarantine invalid required rows; warn on contacts",
    "blocking",
    "processSilver",
  ],
  [
    "DUP-001",
    "silver",
    "Source-key deduplication",
    "Group by connector/feed/native ID. Identical payloads retain provenance; conflicting versions are quarantined.",
    "Normalized source rows",
    "Retain one identical row; quarantine conflicts",
    "blocking",
    "processSilver",
  ],
  [
    "ID-001",
    "silver",
    "Verified enterprise links",
    "Source-scoped keys are separate. Only a supplied verified enterprise key can auto-link across sources when DOB does not conflict.",
    "Enterprise crosswalk + demographics",
    "Create exact-link groups",
    "blocking",
    "processSilver",
  ],
  [
    "ID-002",
    "silver",
    "Simulated candidate model and stewardship",
    "First name 15%, last name 15%, DOB 30%, phone 20%, address 10%, postal code 5%, gender 5%. Score >=60 creates a review; >=85 recommends verification. Missing attributes are unavailable evidence, not disagreements. DOB conflicts require review. Different identities never merge without approval; scores are simulated, not probabilities.",
    "Candidate person pairs",
    "Recommend; require an explicit different-ID decision",
    "blocking",
    "processSilver",
  ],
  [
    "SUR-001",
    "silver",
    "Attribute survivorship and event retention",
    "Choose valid patient attributes. Use the newest reliable field update only when all competing values have comparable times. Otherwise, or on a time tie, prefer EHR → Claims → Member → Pharmacy; native record ID breaks same-source ties. Preserve each distinct claim and medication event.",
    "Approved identity clusters",
    "Select demographic fields; retain events",
    "blocking",
    "applyReviews",
  ],
  [
    "REF-001",
    "silver",
    "Reference keys and associations",
    "Member keys include payer; coverage links by payer/member; providers and claim lines have native keys. Unknown references cannot silently join.",
    "Reference tables and clinical rows",
    "Quarantine malformed reference rows; block broken joins",
    "blocking",
    "buildDomainSilver",
  ],
  [
    "REF-002",
    "silver",
    "Coverage date checks",
    "Coverage periods must be ordered. Service outside recorded periods is a warning, not an inferred denial.",
    "Coverage and service dates",
    "Retain legitimate transaction and flag exception",
    "warning",
    "buildDomainSilver",
  ],
  [
    "CLM-001",
    "gold",
    "Supplied financial outcomes",
    "Approved and denied outcomes need known amounts; pending allowed/paid amounts remain null. Paid <= allowed <= submitted.",
    "Accepted claim headers",
    "Exclude invalid financial facts; preserve reason",
    "blocking",
    "buildProducts",
  ],
  [
    "CLM-002",
    "gold",
    "Header/line reconciliation",
    "Every accepted claim has distinct line numbers and line charges reconcile to its submitted header total.",
    "Claim headers and lines",
    "Validate grains before publication",
    "blocking",
    "buildProducts",
  ],
  [
    "CLM-003",
    "gold",
    "Finalized reporting policy",
    "The default product includes validated pending and finalized claims. A what-if policy can restrict reporting to finalized outcomes.",
    "Supplied outcome",
    "Filter product only; leave Silver unchanged",
    "warning",
    "buildProducts",
  ],
  [
    "ASOF-001",
    "gold",
    "Analytical snapshot cutoff",
    "Claim service dates and medication events must not be after the declared analytical snapshot. The build timestamp is a separate operational fact.",
    "Canonical event dates + snapshot date",
    "Block publication of data outside the declared snapshot",
    "blocking",
    "buildProducts",
  ],
  [
    "PRV-001",
    "gold",
    "Product privacy projection",
    "Exclude person/member/native claim IDs and row locators. Generalize dates and use consistent sequential demonstration tokens; no persistent vault.",
    "Published Silver and completed privacy steps",
    "Construct strict product allowlists",
    "blocking",
    "buildProducts",
  ],
  [
    "GOLD-001",
    "gold",
    "Product publication contract",
    "Validate required sources, keys, privacy policy, reconciliation and snapshot lineage independently for each product.",
    "Product candidates",
    "Publish only passing products",
    "blocking",
    "validateProduct",
  ],
  [
    "MET-001",
    "gold",
    "Member diagnosis cohort",
    "Count each member once when any condition code starts with E10–E14. Claim diagnoses are a separate question.",
    "Member360.diagnoses",
    "Calculate unique member cohort",
    "warning",
    "calculateProductMetrics",
  ],
  [
    "MET-002",
    "gold",
    "Financial measure grain",
    "Sum claim-header submitted/allowed/paid amounts once per claim. Never repeat them through claim-line joins.",
    "Claims360 header facts",
    "Aggregate at header grain",
    "blocking",
    "calculateProductMetrics",
  ],
  [
    "MET-003",
    "gold",
    "Denial denominator and unknowns",
    "Denial rate = denied / finalized claims. Pending claims are not in that denominator; unknown amounts are not zero.",
    "Claim outcomes",
    "Return null for missing denominator",
    "warning",
    "calculateProductMetrics",
  ],
  [
    "MET-004",
    "gold",
    "Medication switch demonstration proxy",
    "Count members with more than one distinct case-insensitive dated medication label, divided by members with medication data. This is a whole-snapshot proxy, not a clinically validated or six-month therapy-switch measure.",
    "Member360 medication events",
    "Calculate proxy only when Pharmacy is available",
    "warning",
    "calculateProductMetrics",
  ],
  [
    "PUB-001",
    "silver",
    "Publication lineage and reconciliation",
    "Every master and survivor must trace to retained source rows. Reviews must be resolved and row partitions must reconcile.",
    "Processing results",
    "Block invalid publication",
    "blocking",
    "validateSilver",
  ],
  [
    "RAG-001",
    "architecture",
    "Evidence-grounded retrieval",
    "Resolve concepts and synonyms, retrieve actual knowledge entries, call permitted product tools and cite the evidence. No raw patient or token-vault context.",
    "Question + published product snapshots",
    "Retrieve and compose locally; decline unsupported evidence",
    "blocking",
    "answerQuestion",
  ],
].map(([id, layer, label, description, inputs, action, severity, handler]) => ({
  id,
  version: VERSIONS.rules,
  layer: layer as Layer,
  label,
  description,
  inputs,
  action,
  severity: severity as RuleDefinition["severity"],
  handler,
  businessQuestion: BUSINESS_CONTEXT[id][0],
  businessRule: BUSINESS_CONTEXT[id][1],
  businessOutcome: BUSINESS_OUTCOMES[id],
}));
export const CONTRACTS: ProductContract[] = [
  {
    id: "member360",
    name: "Member 360",
    version: "2.0",
    grain: "One payer-member per snapshot",
    description:
      "A governed member view of identity, coverage, conditions and related activity.",
    dependencies: ["members", "coverage"],
    entities: [
      "Person",
      "Member",
      "Coverage",
      "Diagnosis",
      "MedicationEvent",
      "Member360",
    ],
    ruleIds: ["GOLD-001", "REF-001", "PRV-001", "MET-001"],
    allowlist: [
      "member_token",
      "person_token",
      "as_of",
      "age_band",
      "plan",
      "active_coverage",
      "diagnoses",
      "practices",
      "medications",
      "medication_events",
      "claim_count",
      "known_paid_amount",
      "sources",
    ],
    questions: [
      "How many members have active coverage?",
      "How many members have diabetes?",
      "Show counts by medication.",
    ],
  },
  {
    id: "claims360",
    name: "Claims 360",
    version: "2.0",
    grain: "One accepted claim header; separate claim-line table",
    description:
      "Reconciled transaction and payment-outcome facts without repeated header totals.",
    dependencies: ["claims", "claimLines", "providers", "members", "coverage"],
    entities: [
      "Claim",
      "ClaimLine",
      "Adjudication",
      "Provider",
      "Member",
      "Claims360",
    ],
    ruleIds: [
      "GOLD-001",
      "CLM-001",
      "CLM-002",
      "CLM-003",
      "PRV-001",
      "MET-002",
      "MET-003",
    ],
    allowlist: [
      "claim_token",
      "member_token",
      "service_month",
      "provider",
      "diagnosis",
      "submitted_amount",
      "allowed_amount",
      "paid_amount",
      "outcome",
      "coverage_exception",
    ],
    questions: [
      "What are submitted, allowed and paid amounts?",
      "What is the denial rate?",
      "How many claims and claim lines are published?",
    ],
  },
];
export const PRODUCTION = [
  {
    stage: "Bronze",
    demo: "Bundled same-origin extracts, local parsing and measured inspections",
    production:
      "Managed batch/CDC connectors → immutable object storage; checkpoints, ingestion contracts and replayable raw history.",
    evidence: "Extract manifests, parser diagnostics and row locators",
  },
  {
    stage: "Silver",
    demo: "Canonical tables, local rules, simulated candidate scores and stewardship",
    production:
      "Orchestrated transformation jobs + MDM service; trained/evaluated matching models, human review, rule versions and persistent audit.",
    evidence:
      "Rule execution, identity features, source winners and quarantine",
  },
  {
    stage: "Gold",
    demo: "Versioned in-memory products, strict allowlists and independent publication gates",
    production:
      "Governed warehouse/lakehouse tables and semantic metrics; transactional publication, access policies, durable product contracts and monitoring.",
    evidence:
      "Product grain, PK/FK checks, monetary reconciliation and publication snapshot",
  },
  {
    stage: "Agent",
    demo: "Bounded local GraphRAG retrieval, published healthcare graph queries and simulated answer composition",
    production:
      "Authorized knowledge indexing/search, optional vector retrieval, analytics services and a model gateway; permission filters, grounded generation and evaluation.",
    evidence:
      "Retrieved passages, concepts, tool parameters, calculated values and citations",
  },
];
export const MEASURES: {
  id: ProductMetric;
  label: string;
  unit: "count" | "money" | "percent";
  product: "member360" | "claims360" | "silver";
  formula: string;
}[] = [
  {
    id: "persons",
    label: "Golden persons",
    unit: "count",
    product: "silver",
    formula: "Distinct resolved person identities in the Silver snapshot",
  },
  {
    id: "members",
    label: "Published members",
    unit: "count",
    product: "member360",
    formula: "Count Member 360 rows at payer-member grain",
  },
  {
    id: "active",
    label: "Members with active coverage",
    unit: "count",
    product: "member360",
    formula:
      "Count members with a coverage period effective at the snapshot date",
  },
  {
    id: "claims",
    label: "Validated claims",
    unit: "count",
    product: "claims360",
    formula: "Count distinct published claim headers",
  },
  {
    id: "lines",
    label: "Claim lines",
    unit: "count",
    product: "claims360",
    formula: "Count distinct claim-token + line-number pairs",
  },
  {
    id: "submitted",
    label: "Submitted amount",
    unit: "money",
    product: "claims360",
    formula: "Sum submitted_amount once per claim header",
  },
  {
    id: "allowed",
    label: "Known allowed amount",
    unit: "money",
    product: "claims360",
    formula:
      "Sum known allowed_amount once per header; pending values are unknown",
  },
  {
    id: "paid",
    label: "Known paid amount",
    unit: "money",
    product: "claims360",
    formula:
      "Sum known paid_amount once per header; never repeat values across lines",
  },
  {
    id: "pending",
    label: "Pending adjudications",
    unit: "count",
    product: "claims360",
    formula: "Count headers with a pending supplied outcome",
  },
  {
    id: "denialRate",
    label: "Denial rate among finalized",
    unit: "percent",
    product: "claims360",
    formula: "Denied headers / finalized headers × 100; pending excluded",
  },
  {
    id: "diabetes",
    label: "Members with diabetes",
    unit: "count",
    product: "member360",
    formula: "Count each member once when any condition starts with E10–E14",
  },
  {
    id: "medicationEvents",
    label: "Linked medication events",
    unit: "count",
    product: "member360",
    formula:
      "Count member-linked medication events; unlinked person events remain in Silver",
  },
  {
    id: "medicated",
    label: "Members with medication data",
    unit: "count",
    product: "member360",
    formula: "Count Member 360 rows with at least one medication label",
  },
  {
    id: "multiple",
    label: "Multiple dated medications",
    unit: "count",
    product: "member360",
    formula:
      "Count members with more than one case-insensitive dated medication label",
  },
  {
    id: "switchRate",
    label: "Therapy-switch demo proxy",
    unit: "percent",
    product: "member360",
    formula:
      "Multiple dated medications / members with medication data × 100; an illustrative proxy, not a clinical or six-month switch definition",
  },
  {
    id: "practices",
    label: "Distinct practice labels",
    unit: "count",
    product: "claims360",
    formula:
      "Count distinct practice labels in published claim headers; organizational independence is not inferred",
  },
  {
    id: "sources",
    label: "Clinical source feeds",
    unit: "count",
    product: "member360",
    formula:
      "Count distinct clinical source labels represented by published member records",
  },
];
export const KNOWLEDGE: KnowledgeEntry[] = [
  ...MEASURES.map((measure) => ({
    id: `measure:${measure.id}`,
    title: measure.label,
    text: `${measure.formula}. Unit: ${measure.unit}. Population: ${measure.product}. Values are computed by the permitted analytics service, not generated from documentation.`,
    concepts: [
      measure.product === "silver"
        ? "Person"
        : measure.product === "member360"
          ? "Member360"
          : "Claims360",
    ],
    ruleIds:
      measure.product === "silver"
        ? ["PUB-001"]
        : CONTRACTS.find((c) => c.id === measure.product)!.ruleIds,
    version: VERSIONS.rules,
    source: `Measure contract / ${measure.id}`,
  })),
  ...ENTITIES.map((e) => ({
    id: `concept:${e.id}`,
    title: e.label,
    text: `${e.description} Grain: ${e.grain}. Fields: ${e.fields.map((f) => `${f.name}: ${f.description}`).join("; ")}.`,
    concepts: [e.id],
    ruleIds: e.ruleIds,
    version: VERSIONS.ontology,
    source: `Ontology / ${e.id}`,
  })),
  ...RULES.map((r) => ({
    id: r.id,
    title: r.label,
    text: `${r.businessQuestion} ${r.businessOutcome} ${r.description} Inputs: ${r.inputs}. Action: ${r.action}. Publication severity: ${r.severity}.`,
    concepts: ENTITIES.filter((e) => e.ruleIds.includes(r.id)).map((e) => e.id),
    ruleIds: [r.id],
    version: r.version,
    source: `Rule catalog / ${r.id}`,
  })),
  ...CONTRACTS.map((c) => ({
    id: `product:${c.id}`,
    title: c.name,
    text: `${c.description} Grain: ${c.grain}. Required datasets: ${c.dependencies.join(", ")}. Permitted fields: ${c.allowlist.join(", ")}.`,
    concepts: c.entities,
    ruleIds: c.ruleIds,
    version: c.version,
    source: `Product contract / ${c.name}`,
  })),
  {
    id: "architecture:medallion",
    title: "Medallion architecture and MDM",
    text: "Bronze preserves raw inputs, Silver standardizes, matches and masters entities, and Gold publishes domain products. A golden record is an MDM concept, not the name of the Gold layer. This demo creates it in Silver.",
    concepts: ["Person", "Member360", "Claims360"],
    ruleIds: ["PUB-001"],
    version: VERSIONS.model,
    source:
      "Architecture / https://www.databricks.com/blog/what-is-medallion-architecture",
  },
  {
    id: "architecture:production",
    title: "Production boundaries",
    text: PRODUCTION.map((p) => `${p.stage}: ${p.production}`).join(" "),
    concepts: ["Provenance", "RuleExecution", "Stewardship"],
    ruleIds: ["RAG-001"],
    version: VERSIONS.model,
    source: "Production reference / browser demo",
  },
  {
    id: "architecture:privacy",
    title: "Privacy and tokenization",
    text: "Direct identifiers and trace metadata stay in internal evidence. Gold uses allowlisted pseudonymous projections, age bands and event months. Sequential tokens are demonstration labels, not cryptographic protection, a durable vault or proof of anonymity. Retained free text is outside identifier-content inspection.",
    concepts: ["Person", "Member360", "Claims360"],
    ruleIds: ["PRV-001"],
    version: VERSIONS.rules,
    source: "Privacy policy / internal vs published",
  },
];
export function ontologyJsonLd() {
  return {
    "@context": {
      rdfs: "http://www.w3.org/2000/01/rdf-schema#",
      demo: "urn:healthdata:",
      label: "rdfs:label",
      description: "rdfs:comment",
      domain: { "@id": "rdfs:domain", "@type": "@id" },
      range: { "@id": "rdfs:range", "@type": "@id" },
    },
    "@graph": [
      ...ENTITIES.map((e) => ({
        "@id": `demo:${e.id}`,
        "@type": "rdfs:Class",
        label: e.label,
        description: e.description,
        "demo:grain": e.grain,
        "demo:synonyms": e.synonyms,
        "demo:rules": e.ruleIds,
        "demo:version": VERSIONS.ontology,
      })),
      ...RELATIONSHIPS.map((r, i) => ({
        "@id": `demo:relationship${i}`,
        "@type": "http://www.w3.org/1999/02/22-rdf-syntax-ns#Property",
        label: r.label,
        domain: `demo:${r.from}`,
        range: `demo:${r.to}`,
        "demo:cardinality": r.cardinality,
      })),
      ...ENTITIES.flatMap((e) =>
        e.fields.map((f) => ({
          "@id": `demo:${e.id}.${f.name}`,
          "@type": "http://www.w3.org/1999/02/22-rdf-syntax-ns#Property",
          label: f.name,
          domain: `demo:${e.id}`,
          description: f.description,
          "demo:datatype": f.type,
          "demo:required": f.required,
        })),
      ),
    ],
  };
}
