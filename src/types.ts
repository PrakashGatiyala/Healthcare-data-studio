import type {
  DatasetKind,
  ProductId,
  DomainSilver,
  ProductBundle,
  ProductImpact,
  ProductScenario,
  Layer,
  AnswerTrace,
  DemoMatchingModel,
} from "./domain";
export type Source = "EHR" | "Claims" | "Pharmacy" | "Membership";
export type ConnectorId = "salesforce" | "siebel" | "sap" | "membership";
export type ConnectorStatus =
  "disconnected" | "connecting" | "scanning" | "ready" | "error";
export interface ConnectorDefinition {
  id: ConnectorId;
  name: string;
  source: Source;
  description: string;
  extracts: string[];
}
export interface ExtractInspection {
  id: string;
  connectorId: ConnectorId;
  name: string;
  size: number;
  status: "valid" | "corrupted" | "unsupported";
  recordCount: number;
  reason: string;
}
export interface ConnectorState {
  id: ConnectorId;
  status: ConnectorStatus;
  inspections: ExtractInspection[];
  checkedAt: string | null;
  error: string | null;
}
export interface ConnectorScan {
  files: SourceFile[];
  inspections: ExtractInspection[];
}
export type DataRow = Record<string, unknown>;
export interface SourceFile {
  id: string;
  connectorId: ConnectorId;
  source: Source;
  name: string;
  size: number;
  rows: DataRow[];
  datasetKind?: DatasetKind;
}
export type PatientAttribute =
  | "name"
  | "dob"
  | "phone"
  | "email"
  | "first_name"
  | "last_name"
  | "address"
  | "postal_code"
  | "gender";
export interface AttributeOrigin {
  source: Source;
  extract: string;
  rowId: string;
  sourceRecordId: string;
  updatedAt: string | null;
}
export interface MasterRecord {
  attributes?: Partial<Record<PatientAttribute, string>>;
  attributeOrigins?: Partial<Record<PatientAttribute, AttributeOrigin>>;
  id: string;
  patientId: string;
  name: string;
  dob: string;
  phone: string;
  email: string;
  diagnosis: string[];
  practices: string[];
  medications: string[];
  events: {
    id: string;
    medication: string;
    date: string;
    provenance: string[];
  }[];
  claims: {
    id: string;
    amount: number | null;
    diagnosis: string;
    practice: string;
    provenance: string[];
  }[];
  canonicalRowIds: string[];
  patientIds: string[];
  sources: Source[];
  sourceRecords: string[];
  confidence: number;
}
export interface ReviewCase {
  model?: DemoMatchingModel;
  id: string;
  leftId: string;
  rightId: string;
  leftName: string;
  rightName: string;
  confidence: number;
  reason: string;
  evidence: { field: string; left: string; right: string; result: string }[];
  decision: "approved" | "rejected" | null;
}
export interface ProcessingResult {
  inputCount: number;
  uniqueCount: number;
  duplicateCount: number;
  standardizedCount: number;
  baseRecords: MasterRecord[];
  records: MasterRecord[];
  reviews: ReviewCase[];
  demographicContributions: CanonicalRow[];
  canonicalRows: CanonicalRow[];
  cleansedRows: CanonicalRow[];
  retainedRows: CanonicalRow[];
  changes: FieldChange[];
  issues: ProcessingIssue[];
  duplicates: DuplicateEvidence[];
  quarantine: QuarantineRecord[];
  matches: MatchEvidence[];
  survivorship: SurvivorshipDecision[];
  stages: ProcessingStage[];
  validations: SilverValidation[];
}
export interface CanonicalFields {
  first_name: string | null;
  last_name: string | null;
  address: string | null;
  postal_code: string | null;
  gender: string | null;
  member_id: string | null;
  payer_id: string | null;
  provider_id: string | null;
  service_date: string | null;
  allowed_amount: string | null;
  paid_amount: string | null;
  outcome: string | null;
  enterprise_person_key: string | null;
  patient_id: string | null;
  patient_name: string | null;
  dob: string | null;
  phone: string | null;
  email: string | null;
  diagnosis: string | null;
  practice: string | null;
  claim_id: string | null;
  amount: string | number | null;
  rx_id: string | null;
  medication: string | null;
  dispense_date: string | null;
}
export type CanonicalField = keyof CanonicalFields;
export interface CanonicalRow {
  id: string;
  connectorId: ConnectorId;
  source: Source;
  extract: string;
  rowNumber: number;
  sourceRecordId: string;
  raw: DataRow;
  fields: CanonicalFields;
  attributeUpdatedAt?: Partial<Record<PatientAttribute, string | null>>;
  mappings: { sourceField: string; canonicalField: CanonicalField }[];
}
export interface FieldChange {
  rowId: string;
  patientId: string;
  field: CanonicalField;
  before: string | number | null;
  after: string | number | null;
  rule: string;
}
export interface ProcessingIssue {
  rowId: string;
  field: string;
  code:
    "required" | "type" | "date" | "amount" | "contact" | "duplicate_conflict";
  severity: "error" | "warning";
  message: string;
}
export interface QuarantineRecord {
  row: CanonicalRow;
  reasons: string[];
}
export interface DuplicateEvidence {
  businessKey: string;
  retainedRowId: string;
  duplicateRowId: string;
}
export interface MatchEvidence {
  masterId: string;
  rowIds: string[];
  rule: string;
}
export interface SurvivorshipDecision {
  masterId: string;
  patientId: string;
  field: PatientAttribute;
  method: "newest" | "source-priority" | "absent";
  timestampsComparable: boolean;
  candidates: {
    value: string;
    source: Source;
    rowId: string;
    sourceRecordId: string;
    extract: string;
    updatedAt: string | null;
    selected: boolean;
  }[];
  value: string;
  winnerRowId: string | null;
  reason: string;
}
export interface ProcessingStage {
  id: "schema" | "cleansing" | "deduplication" | "matching" | "survivorship";
  title: string;
  rules: string[];
  inputCount: number;
  outputCount: number;
  inputUnit: string;
  outputUnit: string;
  summary: string;
}
export interface SilverValidation {
  id: string;
  rule: string;
  severity: "blocking" | "warning";
  population: number;
  issueCount: number;
  status: "pass" | "blocked" | "quarantined" | "warning";
  disposition: string;
}
export interface PrivacyOptions {
  identify: boolean;
  deidentify: boolean;
  tokenize: boolean;
}
export interface GoldRecord {
  patient_token: string;
  age_band: string;
  diagnoses: string[];
  practices: string[];
  medications: string[];
  medication_events: { medication: string; month: string }[];
  sources: Source[];
}
export interface PrivacyResult {
  records: GoldRecord[];
  processedAt: string;
  inputSnapshots: MasterRecord[];
  findings: PrivacyFinding[];
  transformations: PrivacyTransformation[];
  intermediate: {
    masterId: string;
    record: Omit<GoldRecord, "patient_token">;
  }[];
  tokenMappings: {
    masterId: string;
    patientId: string;
    patientIds: string[];
    token: string;
  }[];
  stages: PrivacyStage[];
  sensitiveValues: number;
  removedValues: number;
  datesGeneralized: number;
  options: PrivacyOptions;
  validations: PrivacyValidation[];
}
export interface PrivacyFinding {
  masterId: string;
  path: string;
  value: string | number | boolean;
  classification:
    | "Direct identifier"
    | "Quasi-identifier"
    | "Clinical/financial"
    | "Operational metadata";
  action: "exclude" | "generalize" | "retain" | "replace";
  targetPath: string | null;
  reason: string;
}
export interface PrivacyTransformation extends PrivacyFinding {
  after: unknown;
}
export interface PrivacyStage {
  id: keyof PrivacyOptions;
  title: string;
  rules: string[];
  status: "complete" | "skipped" | "blocked";
  inputCount: number;
  outputCount: number;
  inputUnit: string;
  outputUnit: string;
}
export interface PrivacyValidation {
  id: string;
  label: string;
  passed: boolean;
  checked: number;
  issues: number;
  severity: "blocking" | "warning";
  impact: string;
}
export interface AnalyticsResult {
  followUpQuestion?: string;
  publicationRequired?: { products: ProductId[]; mode: "all" | "any" };
  text: string;
  trace?: AnswerTrace;
  productMetric?: string;
  kind:
    "calculated" | "blocked" | "unsupported" | "explanation" | "clarification";
  intent?: AnalyticsIntent;
  provenance?: "published" | "projected" | "workflow";
  scenarioId?: string;
  kpi?: KpiId;
  metrics?: { label: string; value: string }[];
  columns?: string[];
  rows?: DataRow[];
  chart?: { label: string; value: number }[];
  lineage: "cohort" | "practice" | "medication" | "overview";
}
export interface ChatMessage {
  presentationStartedAt?: number;
  id: string;
  question: string;
  answer: AnalyticsResult;
}
export interface AppState {
  domain: DomainSilver | null;
  products: ProductBundle | null;
  productImpact: ProductImpact | null;
  inspector: {
    layer: Layer;
    tab: "model" | "rules" | "evidence";
    focus?: string;
  } | null;
  guided: boolean;
  connectors: ConnectorState[];
  files: SourceFile[];
  bronze: boolean;
  processing: ProcessingResult | null;
  silver: boolean;
  privacyOptions: PrivacyOptions;
  privacy: PrivacyResult | null;
  gold: boolean;
  chat: ChatMessage[];
  agent: { mode: "closed" | "docked" | "expanded"; draft: string };
}

export type KpiId =
  | "patients"
  | "sources"
  | "diabetes"
  | "practices"
  | "medicated"
  | "multiple"
  | "switchRate";
export type AnalyticsIntent =
  | "overview"
  | "cohort"
  | "diabetes"
  | "practice"
  | "medication"
  | "source"
  | "switch"
  | "impact"
  | "workflow";
export type ImpactScenario =
  | { kind: "remove-source"; connectorId: ConnectorId }
  | { kind: "reverse-merge" }
  | { kind: "diagnosis" }
  | { kind: "medication" };
export interface KpiDefinition {
  id: KpiId;
  label: string;
  unit: "count" | "percent";
  group: AnalyticsResult["lineage"];
  fields: string[];
  silver: string;
  gold: string;
}
export interface AnalyticsSnapshot {
  values: Record<KpiId, number | null>;
  distributions: Record<
    "diagnosis" | "practice" | "medication" | "source",
    { label: string; value: number }[]
  >;
}
export interface ImpactResult {
  id: string;
  scenario: ImpactScenario;
  title: string;
  processedAt: string;
  baseline: AnalyticsSnapshot;
  projected: AnalyticsSnapshot | null;
  comparisons: {
    id: KpiId;
    before: number | null;
    after: number | null;
    delta: number | null;
    status: "changed" | "affected" | "unaffected" | "blocked";
    reason: string;
  }[];
  changes: { record: string; field: string; before: string; after: string }[];
  stages: {
    name: string;
    affected: boolean;
    before: number;
    after: number | null;
    detail: string;
  }[];
  blockedReason: string | null;
}
// Only aggregate preview evidence is passed to the question service.
export type AgentImpact = Pick<
  ImpactResult,
  "id" | "title" | "baseline" | "projected" | "comparisons" | "blockedReason"
>;
export interface AgentQueryContext {
  published: boolean;
  previousIntent?: AnalyticsIntent;
  previousProvenance?: AnalyticsResult["provenance"];
  previousScenarioId?: string;
  impact?: AgentImpact | null;
}

export type { ProductScenario };
