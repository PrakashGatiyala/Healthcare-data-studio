export type Source = "EHR" | "Claims" | "Pharmacy";
export type ConnectorId = "salesforce" | "siebel" | "sap";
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
}
export interface MasterRecord {
  id: string;
  patientId: string;
  name: string;
  dob: string;
  phone: string;
  email: string;
  diagnosis: string[];
  practices: string[];
  medications: string[];
  events: { medication: string; date: string }[];
  sources: Source[];
  sourceRecords: string[];
  confidence: number;
}
export interface ReviewCase {
  id: string;
  leftId: string;
  rightId: string;
  leftName: string;
  rightName: string;
  confidence: number;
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
  sensitiveValues: number;
  removedValues: number;
  options: PrivacyOptions;
  validations: { label: string; passed: boolean }[];
}
export interface AnalyticsResult {
  text: string;
  kind: "calculated" | "blocked" | "unsupported";
  metrics?: { label: string; value: string }[];
  columns?: string[];
  rows?: DataRow[];
  chart?: { label: string; value: number }[];
  lineage: "cohort" | "practice" | "medication" | "overview";
}
export interface ChatMessage {
  id: string;
  question: string;
  answer: AnalyticsResult;
}
export interface AppState {
  connectors: ConnectorState[];
  files: SourceFile[];
  bronze: boolean;
  processing: ProcessingResult | null;
  silver: boolean;
  privacyOptions: PrivacyOptions;
  privacy: PrivacyResult | null;
  gold: boolean;
  chat: ChatMessage[];
}
