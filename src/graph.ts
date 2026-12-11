import type { RetrievalHit } from "./domain";
export type GraphNodeKind =
  "concept" | "rule" | "document" | "measure" | "product" | "evidence";
export interface GraphNode {
  id: string;
  kind: GraphNodeKind;
  label: string;
  description: string;
  source: string;
  version: string;
  seed?: boolean;
}
export interface GraphEdge {
  id: string;
  from: string;
  to: string;
  label: string;
  source: string;
}
export interface GraphPath {
  id: string;
  nodeIds: string[];
  edgeIds: string[];
  reason: string;
  evidenceId: string;
}
export interface GraphFact {
  denominatorCount?: number;
  cohortPath?: "member-condition" | "claim-diagnosis";
  cohortCount?: number;
  id: string;
  label: string;
  value: string;
  products: ("member360" | "claims360")[];
  inputCount: number;
  matchedCount: number;
  relationship: string;
  detail: string;
}
export interface GraphTrace {
  version: string;
  query: string;
  snapshotId: string | null;
  nodes: GraphNode[];
  edges: GraphEdge[];
  paths: GraphPath[];
  seedIds: string[];
  contextIds: string[];
  facts: GraphFact[];
  maxHops: number;
  visitedCount: number;
  truncated: boolean;
  scope: "knowledge" | "published" | "projected";
  disposition: string;
}
export interface GraphRetrieval {
  concepts: string[];
  expandedConcepts: string[];
  hits: RetrievalHit[];
  graph: GraphTrace;
}
