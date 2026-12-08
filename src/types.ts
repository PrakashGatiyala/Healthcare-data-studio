export type Source = "EHR" | "Claims" | "Pharmacy";
export type DataRow = Record<string, unknown>;
export interface SourceFile {
  id: string;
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
  files: SourceFile[];
  bronze: boolean;
  processing: ProcessingResult | null;
  silver: boolean;
  privacyOptions: PrivacyOptions;
  privacy: PrivacyResult | null;
  gold: boolean;
  chat: ChatMessage[];
}
