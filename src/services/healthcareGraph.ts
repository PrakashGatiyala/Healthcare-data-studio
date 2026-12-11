import type {
  ProductBundle,
  ProductMetric,
  ProductMetrics,
  MemberRecord,
  ClaimRecord,
} from "../domain";
import type { GraphFact } from "../graph";
interface Entity {
  id: string;
  kind:
    | "member"
    | "claim"
    | "line"
    | "diagnosis"
    | "medication"
    | "practice"
    | "source"
    | "outcome"
    | "event";
  value: unknown;
}
/** This index is internal: instance IDs and tokens never enter the UI trace. */
export interface HealthcareGraph {
  snapshot: string | null;
  nodes: Map<string, Entity>;
  adjacency: Map<string, Map<string, Set<string>>>;
  memberPublished: boolean;
  claimsPublished: boolean;
  pharmacy: boolean;
  personCount: number | null;
}
const codeKey = (value: string) => encodeURIComponent(value);
export function buildHealthcareGraph(
  bundle: ProductBundle | null,
  publishedOnly = true,
): HealthcareGraph {
  const graph: HealthcareGraph = {
    snapshot: bundle?.id || null,
    nodes: new Map(),
    adjacency: new Map(),
    memberPublished: !!bundle && (!publishedOnly || bundle.member360.published),
    claimsPublished: !!bundle && (!publishedOnly || bundle.claims360.published),
    pharmacy: !!bundle?.availableDatasets.includes("pharmacy"),
    personCount: bundle?.personCount ?? null,
  };
  const put = (id: string, kind: Entity["kind"], value: unknown) => {
    graph.nodes.set(id, { id, kind, value });
    return id;
  };
  const link = (from: string, relation: string, to: string) => {
    if (!graph.adjacency.has(from)) graph.adjacency.set(from, new Map());
    const relations = graph.adjacency.get(from)!;
    if (!relations.has(relation)) relations.set(relation, new Set());
    relations.get(relation)!.add(to);
  };
  const members = graph.memberPublished
    ? [...(bundle!.member360.rows as MemberRecord[])]
        .map((row) => structuredClone(row))
        .sort((a, b) => a.member_token.localeCompare(b.member_token))
    : [];
  for (const row of members) {
    const id = put(`m:${row.member_token}`, "member", row);
    for (const value of [...new Set(row.diagnoses)].sort())
      link(id, "has condition", put(`d:${codeKey(value)}`, "diagnosis", value));
    for (const value of [...new Set(row.medications)].sort())
      link(
        id,
        "has medication",
        put(`rx:${codeKey(value.toLowerCase())}`, "medication", value),
      );
    for (const [index, event] of [...row.medication_events]
      .sort(
        (a, b) =>
          a.month.localeCompare(b.month) ||
          a.medication.localeCompare(b.medication),
      )
      .entries()) {
      const eventId = put(
        `event:${row.member_token}:${index}`,
        "event",
        structuredClone(event),
      );
      link(id, "has dispense event", eventId);
      link(
        eventId,
        "for medication",
        put(
          `rx:${codeKey(event.medication.toLowerCase())}`,
          "medication",
          event.medication,
        ),
      );
    }
    for (const value of [...new Set(row.sources)].sort())
      link(
        id,
        "represented by source",
        put(`s:${codeKey(value)}`, "source", value),
      );
  }
  const claims = graph.claimsPublished
    ? [...(bundle!.claims360.rows as ClaimRecord[])]
        .map((row) => structuredClone(row))
        .sort((a, b) => a.claim_token.localeCompare(b.claim_token))
    : [];
  for (const row of claims) {
    const id = put(`c:${row.claim_token}`, "claim", row);
    if (graph.nodes.has(`m:${row.member_token}`))
      link(`m:${row.member_token}`, "has claim", id);
    link(
      id,
      "records diagnosis",
      put(`d:${codeKey(row.diagnosis)}`, "diagnosis", row.diagnosis),
    );
    link(
      id,
      "attributed to practice",
      put(`p:${codeKey(row.provider)}`, "practice", row.provider),
    );
    link(id, "has outcome", put(`o:${row.outcome}`, "outcome", row.outcome));
    for (const line of bundle!.claims360.lines
      .filter((l) => l.claim_token === row.claim_token)
      .sort((a, b) => a.line_number - b.line_number))
      link(
        id,
        "contains service line",
        put(
          `l:${row.claim_token}:${line.line_number}`,
          "line",
          structuredClone(line),
        ),
      );
  }
  return graph;
}
const entities = (g: HealthcareGraph, kind: Entity["kind"]) =>
  [...g.nodes.values()].filter((n) => n.kind === kind);
export const neighbors = (g: HealthcareGraph, id: string, relation: string) =>
  [...(g.adjacency.get(id)?.get(relation) || [])].map((key) =>
    g.nodes.get(key)!,
  );
const round = (n: number) => Math.round(n * 100) / 100;
export function healthcareMetrics(g: HealthcareGraph): ProductMetrics {
  const members = entities(g, "member");
  const claims = entities(g, "claim");
  const eligible = members.filter(
    (n) => neighbors(g, n.id, "has medication").length > 0,
  );
  const multiple = eligible.filter(
    (n) =>
      new Set(
        neighbors(g, n.id, "has dispense event").flatMap((event) =>
          neighbors(g, event.id, "for medication").map((m) => m.id),
        ),
      ).size > 1,
  );
  const finalized = claims.filter(
    (n) =>
      !neighbors(g, n.id, "has outcome").some((o) => o.value === "pending"),
  );
  const known = (field: "paid_amount" | "allowed_amount") => {
    const accepted = claims.filter(
      (n) => (n.value as ClaimRecord)[field] !== null,
    );
    return accepted.length
      ? round(
          accepted.reduce((s, n) => s + (n.value as ClaimRecord)[field]!, 0),
        )
      : null;
  };
  return {
    values: {
      persons: g.memberPublished || g.claimsPublished ? g.personCount : null,
      members: g.memberPublished ? members.length : null,
      active: g.memberPublished
        ? members.filter((n) => (n.value as MemberRecord).active_coverage)
            .length
        : null,
      claims: g.claimsPublished ? claims.length : null,
      lines: g.claimsPublished ? entities(g, "line").length : null,
      submitted: g.claimsPublished
        ? round(
            claims.reduce(
              (s, n) => s + (n.value as ClaimRecord).submitted_amount,
              0,
            ),
          )
        : null,
      allowed: known("allowed_amount"),
      paid: known("paid_amount"),
      pending: g.claimsPublished
        ? claims.filter((n) =>
            neighbors(g, n.id, "has outcome").some(
              (o) => o.value === "pending",
            ),
          ).length
        : null,
      denialRate:
        g.claimsPublished && finalized.length
          ? (finalized.filter((n) =>
              neighbors(g, n.id, "has outcome").some(
                (o) => o.value === "denied",
              ),
            ).length /
              finalized.length) *
            100
          : null,
      diabetes: g.memberPublished
        ? members.filter((n) =>
            neighbors(g, n.id, "has condition").some((d) =>
              /^E1[0-4]/.test(String(d.value)),
            ),
          ).length
        : null,
      medicationEvents:
        g.memberPublished && g.pharmacy
          ? members.reduce(
              (s, n) => s + neighbors(g, n.id, "has dispense event").length,
              0,
            )
          : null,
      medicated: g.memberPublished && g.pharmacy ? eligible.length : null,
      multiple: g.memberPublished && g.pharmacy ? multiple.length : null,
      switchRate:
        g.memberPublished && g.pharmacy && eligible.length
          ? (multiple.length / eligible.length) * 100
          : null,
      practices: g.claimsPublished
        ? new Set(
            claims.flatMap((n) =>
              neighbors(g, n.id, "attributed to practice").map((p) => p.id),
            ),
          ).size
        : null,
      sources: g.memberPublished
        ? new Set(
            members.flatMap((n) =>
              neighbors(g, n.id, "represented by source").map((p) => p.id),
            ),
          ).size
        : null,
    },
  };
}
export function healthcareCategories(
  g: HealthcareGraph,
): Record<string, { label: string; value: number }[]> {
  const count = (labels: string[]) => {
    const map = new Map<string, number>();
    for (const label of labels) map.set(label, (map.get(label) || 0) + 1);
    return [...map]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([label, value]) => ({ label, value }));
  };
  const m = entities(g, "member"),
    c = entities(g, "claim");
  return {
    diagnosis: count(
      m.flatMap((n) =>
        neighbors(g, n.id, "has condition").map((x) => String(x.value)),
      ),
    ),
    medication: count(
      m.flatMap((n) => [...new Set((n.value as MemberRecord).medications)]),
    ),
    source: count(
      m.flatMap((n) =>
        neighbors(g, n.id, "represented by source").map((x) => String(x.value)),
      ),
    ),
    practice: count(
      c.flatMap((n) =>
        neighbors(g, n.id, "attributed to practice").map((x) =>
          String(x.value),
        ),
      ),
    ),
    outcome: count(
      c.flatMap((n) =>
        neighbors(g, n.id, "has outcome").map((x) => String(x.value)),
      ),
    ),
  };
}
export function graphDiabetesPayments(g: HealthcareGraph, byMember: boolean) {
  if (!g.memberPublished || !g.claimsPublished)
    throw new Error(
      "Publish both Member 360 and Claims 360 for the cohort query.",
    );
  const claims = entities(g, "claim");
  const cohort = entities(g, "member").filter((n) =>
    neighbors(g, n.id, "has condition").some((d) =>
      /^E1[0-4]/.test(String(d.value)),
    ),
  );
  const keys = new Set(
    cohort.flatMap((n) => neighbors(g, n.id, "has claim").map((c) => c.id)),
  );
  const selected = claims.filter((n) =>
    byMember
      ? keys.has(n.id)
      : neighbors(g, n.id, "records diagnosis").some((d) =>
          /^E1[0-4]/.test(String(d.value)),
        ),
  );
  const known = selected.filter(
    (n) => (n.value as ClaimRecord).paid_amount !== null,
  );
  return {
    value: known.length
      ? round(
          known.reduce((s, n) => s + (n.value as ClaimRecord).paid_amount!, 0),
        )
      : null,
    claimCount: selected.length,
    unknownCount: selected.length - known.length,
    memberCount: cohort.length,
  };
}
export function metricGraphFact(
  g: HealthcareGraph,
  metric: ProductMetric,
  value: string,
): GraphFact {
  const member = [
    "persons",
    "members",
    "active",
    "diabetes",
    "medicationEvents",
    "medicated",
    "multiple",
    "switchRate",
    "sources",
  ].includes(metric);
  const population = entities(
    g,
    member && g.memberPublished ? "member" : "claim",
  ).length;
  const allMetrics = healthcareMetrics(g).values;
  const match = allMetrics[metric];
  const claims = entities(g, "claim");
  const matched =
    metric === "paid" || metric === "allowed"
      ? claims.filter(
          (n) =>
            (n.value as ClaimRecord)[
              metric === "paid" ? "paid_amount" : "allowed_amount"
            ] !== null,
        ).length
      : metric === "denialRate"
        ? claims.filter((n) => (n.value as ClaimRecord).outcome === "denied")
            .length
        : metric === "switchRate"
          ? allMetrics.multiple || 0
          : typeof match === "number" &&
              Number.isInteger(match) &&
              metric !== "submitted"
            ? match
            : population;
  return {
    id: `result:${metric}`,
    label: metric,
    value,
    products: member && g.memberPublished ? ["member360"] : ["claims360"],
    inputCount: metric === "persons" ? 0 : population,
    matchedCount: matched,
    denominatorCount:
      metric === "denialRate"
        ? claims.filter((n) => (n.value as ClaimRecord).outcome !== "pending")
            .length
        : metric === "switchRate"
          ? allMetrics.medicated || 0
          : undefined,
    relationship:
      metric === "persons"
        ? "Published snapshot → declared golden-person count"
        : metric === "diabetes"
          ? "Member → has condition → Diagnosis"
          : member
            ? "Member → published Member 360 attributes"
            : "Claim → supplied outcome / service lines",
    detail:
      metric === "persons"
        ? "Read from published snapshot metadata. A golden-person count is separate from the payer membership count; no individual person nodes are exposed."
        : metric === "denialRate"
          ? "Denied claims / finalized claims × 100. Pending claims are excluded from the denominator; each header is counted once."
          : metric === "switchRate"
            ? "Members with multiple distinct dated medications / members with medication data × 100. This is a dispensing-based demonstration proxy, not a clinical determination of therapy switching."
            : "Calculated from the published synthetic-data graph. Counts and sums use each business record once; no individual graph IDs are exposed.",
  };
}
