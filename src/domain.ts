import type { DataRow, SourceFile, ReviewCase, MasterRecord } from "./types";
export type DatasetKind =
  | "ehr"
  | "claims"
  | "pharmacy"
  | "members"
  | "coverage"
  | "claimLines"
  | "providers";
export type ProductId = "member360" | "claims360";
export type Layer = "bronze" | "silver" | "gold" | "architecture";
export interface ModelEntity {
  id: string;
  label: string;
  layer: "silver" | "gold";
  grain: string;
  description: string;
  fields: {
    name: string;
    type: string;
    required: boolean;
    description: string;
  }[];
  synonyms: string[];
  ruleIds: string[];
}
export interface ModelRelationship {
  from: string;
  to: string;
  label: string;
  cardinality: string;
}
export interface RuleDefinition {
  id: string;
  version: string;
  layer: Layer;
  label: string;
  description: string;
  inputs: string;
  action: string;
  severity: "blocking" | "warning";
  handler: string;
  businessQuestion: string;
  businessOutcome: string;
  businessRule: string;
}
export interface Check {
  id: string;
  label: string;
  checked: number;
  issues: number;
  blocking: boolean;
  passed: boolean;
  detail: string;
}
export interface ReferenceRow {
  id: string;
  data: DataRow;
  provenance: string[];
}
export interface RuleExecution {
  ruleId: string;
  checked: number;
  issues: number;
  disposition: string;
}
export interface DomainSilver {
  runId: string;
  processedAt: string;
  asOf: string;
  versions: {
    model: string;
    rules: string;
    ontology: string;
    matching: string;
  };
  tables: Record<string, DataRow[]>;
  references: Partial<Record<DatasetKind, ReferenceRow[]>>;
  issues: {
    row: string;
    ruleId: string;
    reason: string;
    disposition: "quarantined" | "warning";
  }[];
  ruleExecutions: RuleExecution[];
  inputRows: number;
  retainedReferenceRows: number;
}
export interface MemberRecord {
  member_token: string;
  person_token: string;
  as_of: string;
  age_band: string;
  plan: string;
  active_coverage: boolean;
  diagnoses: string[];
  practices: string[];
  medications: string[];
  medication_events: { medication: string; month: string }[];
  claim_count: number | null;
  known_paid_amount: number | null;
  sources: string[];
}
export interface ClaimRecord {
  claim_token: string;
  member_token: string;
  service_month: string;
  provider: string;
  diagnosis: string;
  submitted_amount: number;
  allowed_amount: number | null;
  paid_amount: number | null;
  outcome: "approved" | "denied" | "pending";
  coverage_exception: boolean;
}
export interface ClaimLineRecord {
  claim_token: string;
  line_number: number;
  service_category: string;
  submitted_amount: number;
}
export interface ProductContract {
  id: ProductId;
  name: string;
  version: string;
  grain: string;
  description: string;
  dependencies: DatasetKind[];
  entities: string[];
  ruleIds: string[];
  allowlist: string[];
  questions: string[];
}
export interface ProductCandidate {
  projectionFingerprint: string;
  id: ProductId;
  published: boolean;
  builtAt: string;
  checks: Check[];
  rows: MemberRecord[] | ClaimRecord[];
  lines: ClaimLineRecord[];
}
export interface ProductPrivacyFinding {
  product: ProductId;
  entity: string;
  record: string;
  field: string;
  classification: string;
  treatment: "exclude" | "retain" | "replace" | "generalize" | "derive";
  target: string | null;
  before: unknown;
  after: unknown;
  reason: string;
}
export interface ProductBundle {
  privacyEvidence?: ProductPrivacyFinding[];
  availableDatasets: DatasetKind[];
  personCount: number;
  id: string;
  silverRunId: string;
  asOf: string;
  builtAt: string;
  versions: DomainSilver["versions"];
  member360: ProductCandidate;
  claims360: ProductCandidate;
}
export interface KnowledgeEntry {
  id: string;
  title: string;
  text: string;
  concepts: string[];
  ruleIds: string[];
  version: string;
  source: string;
}
export interface RetrievalHit {
  id: string;
  title: string;
  text: string;
  score: number;
  concepts: string[];
  source: string;
  version: string;
}
export interface AgentGuardrail {
  id:
    | "aggregate-access"
    | "supported-question"
    | "publication"
    | "projection"
    | "availability"
    | "grounding";
  label: string;
  status: "passed" | "blocked" | "clarification" | "not-required";
  detail: string;
}
export interface AgentTraceStage {
  id: "ontology" | "rag" | "synthesis";
  label: string;
  status: "completed" | "no-match" | "limited" | "blocked";
  summary: string;
}
export interface AnswerTrace {
  graph: import("./graph").GraphTrace;
  stages: AgentTraceStage[];
  guardrails: AgentGuardrail[];
  retrievalQuery: string;
  ontologyVersion: string;
  ontologyEntries: {
    id: string;
    label: string;
    synonyms: string[];
    description: string;
    grain: string;
    ruleIds: string[];
    matchedDirectly: boolean;
  }[];
  relationships: ModelRelationship[];
  synthesis: {
    mode: "simulated";
    outcome: string;
    usedContext: boolean;
    usedTool: boolean;
  };
  concepts: string[];
  expandedConcepts: string[];
  retrieval: RetrievalHit[];
  tool: string | null;
  parameters: DataRow;
  productSnapshots: string[];
  steps: string[];
  generation: "Simulated · deterministic evidence composition";
}
export type ProductMetric =
  | "persons"
  | "members"
  | "active"
  | "claims"
  | "lines"
  | "submitted"
  | "allowed"
  | "paid"
  | "pending"
  | "denialRate"
  | "diabetes"
  | "medicationEvents"
  | "medicated"
  | "multiple"
  | "switchRate"
  | "practices"
  | "sources";
export interface ProductMetrics {
  values: Record<ProductMetric, number | null>;
}
export type ProductScenario =
  | { kind: "remove-source"; connectorId: SourceFile["connectorId"] }
  | { kind: "reverse-merge" }
  | { kind: "diagnosis" }
  | { kind: "medication" }
  | { kind: "finalized-only" };
export interface ProductImpact {
  categories: {
    baseline: Record<string, { label: string; value: number }[]>;
    projected: Record<string, { label: string; value: number }[]>;
  };
  id: string;
  title: string;
  scenario: ProductScenario;
  baseline: ProductMetrics;
  projected: ProductMetrics;
  comparisons: {
    id: ProductMetric;
    before: number | null;
    after: number | null;
    delta: number | null;
    status: "changed" | "affected" | "unaffected" | "blocked";
    reason: string;
  }[];
  stages: {
    name: string;
    affected: boolean;
    before: number;
    after: number | null;
    detail: string;
  }[];
  changes: DataRow[];
  blocked: string[];
}
export interface MatchingFeature {
  field: string;
  left: string;
  right: string;
  leftOrigin?: import("./types").AttributeOrigin;
  rightOrigin?: import("./types").AttributeOrigin;
  available: boolean;
  weight: number;
  contribution: number;
  result: string;
}
export interface DemoMatchingModel {
  version: string;
  features: MatchingFeature[];
  score: number;
  conflict: boolean;
  recommendation: string;
}
export interface MasteringAdapter {
  process(
    files: SourceFile[],
  ): Promise<{ records: MasterRecord[]; reviews: ReviewCase[] }>;
}
