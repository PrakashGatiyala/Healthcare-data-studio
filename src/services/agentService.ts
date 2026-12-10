import type { AnalyticsResult, DataRow } from "../types";
import type {
  AnswerTrace,
  ClaimRecord,
  MemberRecord,
  ProductBundle,
  ProductImpact,
  ProductMetric,
  ProductMetrics,
  RetrievalHit,
} from "../domain";
import {
  ENTITIES,
  KNOWLEDGE,
  RELATIONSHIPS,
  MEASURES,
} from "../model/registry";
export const METRICS = MEASURES;
const round = (v: number) => Math.round(v * 100) / 100;
export function calculateProductMetrics(
  products: ProductBundle | null,
  publishedOnly = true,
): ProductMetrics {
  const members =
    products && (!publishedOnly || products.member360.published)
      ? (products.member360.rows as MemberRecord[])
      : null;
  const claims =
    products && (!publishedOnly || products.claims360.published)
      ? (products.claims360.rows as ClaimRecord[])
      : null;
  const pharmacy = !!products?.availableDatasets.includes("pharmacy");
  const eligible = members?.filter((row) => row.medications.length > 0) || [];
  const multiple = eligible.filter(
    (row) =>
      new Set(
        row.medication_events.map((event) => event.medication.toLowerCase()),
      ).size > 1,
  ).length;
  const finalized = claims?.filter((row) => row.outcome !== "pending") || [];
  const known = (field: "allowed_amount" | "paid_amount") => {
    const rows = claims?.filter((row) => row[field] !== null);
    return rows?.length
      ? round(rows.reduce((sum, row) => sum + row[field]!, 0))
      : null;
  };
  return {
    values: {
      persons: products && (members || claims) ? products.personCount : null,
      members: members?.length ?? null,
      active: members?.filter((row) => row.active_coverage).length ?? null,
      claims: claims?.length ?? null,
      lines: claims ? products!.claims360.lines.length : null,
      submitted: claims
        ? round(claims.reduce((sum, row) => sum + row.submitted_amount, 0))
        : null,
      allowed: known("allowed_amount"),
      paid: known("paid_amount"),
      pending:
        claims?.filter((row) => row.outcome === "pending").length ?? null,
      denialRate:
        claims && finalized.length
          ? (finalized.filter((row) => row.outcome === "denied").length /
              finalized.length) *
            100
          : null,
      diabetes:
        members?.filter((row) =>
          row.diagnoses.some((code) => /^E1[0-4]/.test(code)),
        ).length ?? null,
      medicationEvents:
        members && pharmacy
          ? members.reduce((sum, row) => sum + row.medication_events.length, 0)
          : null,
      medicated: members && pharmacy ? eligible.length : null,
      multiple: members && pharmacy ? multiple : null,
      switchRate:
        members && pharmacy && eligible.length
          ? (multiple / eligible.length) * 100
          : null,
      practices: claims
        ? new Set(claims.map((row) => row.provider)).size
        : null,
      sources: members
        ? new Set(members.flatMap((row) => row.sources)).size
        : null,
    },
  };
}
export function categoryCounts(
  products: ProductBundle | null,
  publishedOnly = true,
): Record<string, { label: string; value: number }[]> {
  const members =
    products && (!publishedOnly || products.member360.published)
      ? (products.member360.rows as MemberRecord[])
      : [];
  const claims =
    products && (!publishedOnly || products.claims360.published)
      ? (products.claims360.rows as ClaimRecord[])
      : [];
  const count = (values: string[]) => {
    const counts = new Map<string, number>();
    for (const v of values) counts.set(v, (counts.get(v) || 0) + 1);
    return [...counts]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([label, value]) => ({ label, value }));
  };
  return {
    diagnosis: count(members.flatMap((row) => [...new Set(row.diagnoses)])),
    medication: count(members.flatMap((row) => [...new Set(row.medications)])),
    source: count(members.flatMap((row) => [...new Set(row.sources)])),
    practice: count(claims.map((row) => row.provider)),
    outcome: count(claims.map((row) => row.outcome)),
  };
}
export function formatMetric(
  id: ProductMetric,
  value: number | null,
  delta = false,
): string {
  if (value === null) return "Unavailable";
  const unit = METRICS.find((m) => m.id === id)!.unit;
  const prefix = delta && value > 0 ? "+" : "";
  return `${prefix}${unit === "money" ? `$${value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : unit === "percent" ? `${value.toFixed(1)}${delta ? " pp" : "%"}` : value.toLocaleString()}`;
}
const stop = new Set(
  "a an the is are was were be to of for in on at with and or how what which why do does can this that it show me many much about explain please tell more have has by from as data".split(
    " ",
  ),
);
const tokens = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(/\s+/)
    .filter((t) => t && !stop.has(t))
    .map((t) => (t.length > 4 && t.endsWith("s") ? t.slice(0, -1) : t));
export function resolveConcepts(question: string): string[] {
  const query = tokens(question);
  const set = new Set(query);
  return ENTITIES.filter((entity) =>
    [entity.id, entity.label, ...entity.synonyms].some((alias) => {
      const terms = tokens(alias);
      return terms.length && terms.every((term) => set.has(term));
    }),
  ).map((entity) => entity.id);
}
export function retrieveKnowledge(question: string): {
  concepts: string[];
  expandedConcepts: string[];
  hits: RetrievalHit[];
} {
  const concepts = resolveConcepts(question);
  const expanded = new Set(concepts);
  RELATIONSHIPS.filter(
    (edge) => concepts.includes(edge.from) || concepts.includes(edge.to),
  ).forEach((edge) => {
    expanded.add(edge.from);
    expanded.add(edge.to);
  });
  const query = [...new Set(tokens(question))];
  const documents = KNOWLEDGE.map((entry) => ({
    entry,
    terms: tokens(`${entry.title} ${entry.text}`),
  }));
  const hits = documents
    .map(({ entry, terms }) => {
      const exact = query.filter((t) => terms.includes(t));
      const concept = entry.concepts.some((id) => concepts.includes(id));
      const related = entry.concepts.some((id) => expanded.has(id));
      if (!exact.length && !concept && !related) return null;
      const score =
        exact.reduce(
          (sum, t) =>
            sum +
            Math.log(
              1 +
                documents.length /
                  (1 + documents.filter((doc) => doc.terms.includes(t)).length),
            ) *
              (tokens(entry.title).includes(t) ? 2 : 1),
          0,
        ) + (concept ? 4 : related ? 2 : 0);
      return {
        id: entry.id,
        title: entry.title,
        text: entry.text,
        score: round(score),
        concepts: entry.concepts,
        source: entry.source,
        version: entry.version,
      };
    })
    .filter((hit): hit is RetrievalHit => !!hit && hit.score >= 1.5)
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
    .slice(0, 5);
  return {
    concepts,
    expandedConcepts: [...expanded].filter((id) => !concepts.includes(id)),
    hits,
  };
}
export function productSnapshotForAgent(
  products: ProductBundle | null,
): ProductBundle | null {
  if (!products) return null;
  const project = (id: "member360" | "claims360") => ({
    id,
    published: products[id].published,
    builtAt: products[id].builtAt,
    projectionFingerprint: "",
    checks: [],
    rows: products[id].published ? structuredClone(products[id].rows) : [],
    lines: products[id].published ? structuredClone(products[id].lines) : [],
  });
  return {
    id: products.id,
    silverRunId: products.silverRunId,
    asOf: products.asOf,
    builtAt: products.builtAt,
    versions: { ...products.versions },
    availableDatasets: [...products.availableDatasets],
    personCount: products.personCount,
    member360: project("member360"),
    claims360: project("claims360"),
  };
}
export interface QuestionContext {
  products: ProductBundle | null;
  impact: Pick<
    ProductImpact,
    | "id"
    | "title"
    | "scenario"
    | "comparisons"
    | "projected"
    | "blocked"
    | "categories"
  > | null;
  previous?: Pick<
    AnalyticsResult,
    "intent" | "provenance" | "scenarioId" | "productMetric"
  >;
}
export async function answerQuestion(
  question: string,
  context: QuestionContext,
): Promise<AnalyticsResult> {
  question = question.trim().toLowerCase();
  await new Promise((resolve) => setTimeout(resolve, 180));
  const retrieval = retrieveKnowledge(question);
  const trace: AnswerTrace = {
    concepts: retrieval.concepts,
    expandedConcepts: retrieval.expandedConcepts,
    retrieval: retrieval.hits,
    tool: null,
    parameters: {},
    productSnapshots: [],
    steps: [
      "Resolve ontology concepts and synonyms",
      "Rank actual local knowledge entries",
      "Use only permitted aggregate product tools",
      "Compose an answer from retrieved evidence and tool values",
    ],
    generation: "Simulated · deterministic evidence composition",
  };
  const result = (
    text: string,
    kind: AnalyticsResult["kind"] = "explanation",
    extra: Partial<AnalyticsResult> = {},
  ): AnalyticsResult => ({
    text,
    kind,
    provenance: "workflow",
    lineage: "overview",
    trace,
    ...extra,
  });
  if (
    /\b(PAT-\d+|MEM-\d+|Sarah|Sara|names?|email|phone|address|individual|raw|tokens?)\b/i.test(
      question,
    )
  )
    return result(
      "This agent exposes aggregate product analytics and model/rule explanations. Individual identities, original records and private token mappings stay in the internal inspectors.",
      "blocked",
    );
  const whyImpact =
    /\b(impact|changed?|difference|delta|what.if)\b/i.test(question) ||
    (/why|again/i.test(question) && context.previous?.intent === "impact");
  if (whyImpact) {
    if (!context.impact)
      return result(
        "Run a what-if scenario in Lineage first; no selected impact evidence is available.",
        "clarification",
        { intent: "impact" },
      );
    if (
      context.previous?.provenance === "projected" &&
      context.previous.scenarioId !== context.impact.id &&
      /why|that|it/i.test(question) &&
      !/selected|current|new/.test(question)
    )
      return result(
        "The earlier projection is no longer selected. Ask about the selected impact explicitly or rerun the earlier scenario.",
        "clarification",
      );
    trace.tool = "compare_product_snapshots";
    trace.parameters = { scenario: context.impact.title };
    trace.productSnapshots = [context.products?.id || ""];
    return result(
      `${context.impact.title}. ${context.impact.comparisons.filter((row) => row.status === "changed").length} measured KPI values change. ${context.impact.blocked.join(" ")} Published products are unchanged.`,
      "calculated",
      {
        intent: "impact",
        provenance: "projected",
        scenarioId: context.impact.id,
        productMetric: context.impact.comparisons.find(
          (row) => row.status === "changed",
        )?.id,
        rows: context.impact.comparisons.map((row) => ({
          KPI: METRICS.find((m) => m.id === row.id)!.label,
          Published: formatMetric(row.id, row.before),
          Projected: formatMetric(row.id, row.after),
          Delta:
            row.delta === null ? "N/A" : formatMetric(row.id, row.delta, true),
          Explanation: row.reason,
        })),
      },
    );
  }
  if (
    /\b(last|past|previous|next)\b.*\b(months?|years?|days?|weeks?)\b/.test(
      question,
    )
  )
    return result(
      "This local demo supports the declared product snapshot, not arbitrary rolling time windows. Ask for snapshot measures or inspect the production semantic contract.",
      "clarification",
    );
  const workflow =
    /\b(explain|how (does|do|are|is)|architecture|ontology|schema|business rule|survivorship|deduplication|matching|golden record|privacy|medallion|production|calculated|defined)\b/i.test(
      question,
    );
  if (workflow) {
    if (!retrieval.hits.length)
      return result(
        "The knowledge base has no sufficient evidence for that question. Try a specific entity, business rule or product.",
        "unsupported",
      );
    return result(
      retrieval.hits
        .slice(0, 2)
        .map(
          (hit) =>
            `${hit.title}: ${hit.text
              .split(/(?<=[.!?])\s+/)
              .slice(0, 2)
              .join(" ")}`,
        )
        .join("\n\n"),
      "explanation",
      { intent: "workflow" },
    );
  }
  let intent: AnalyticsResult["intent"];
  let metric: ProductMetric = "members";
  if (/denial|denied|rate/i.test(question)) {
    intent = "practice";
    metric = "denialRate";
  } else if (
    /paid|payment|allowed|submitted|spend|financial|amount/i.test(question)
  ) {
    intent = "practice";
    metric = /submitted/i.test(question)
      ? "submitted"
      : /allowed/i.test(question)
        ? "allowed"
        : "paid";
  } else if (/claim|line item/i.test(question)) {
    intent = "practice";
    metric = /line/i.test(question) ? "lines" : "claims";
  } else if (/diabet|diagnos|cohort|condition/i.test(question)) {
    intent = /diabet/i.test(question) ? "diabetes" : "cohort";
    metric = "diabetes";
  } else if (/medication|drug|pharmacy|switch/i.test(question)) {
    intent = "medication";
    metric = /switch/.test(question)
      ? "switchRate"
      : /multiple/.test(question)
        ? "multiple"
        : /event/.test(question)
          ? "medicationEvents"
          : "medicated";
  } else if (/practice|provider/i.test(question)) {
    intent = "practice";
    metric = "practices";
  } else if (/source|feed/i.test(question)) {
    intent = "source";
    metric = "sources";
  } else if (/coverage|active|eligibility/i.test(question)) {
    intent = "overview";
    metric = "active";
  } else if (/member|patient|person|overview|summary|count/i.test(question)) {
    intent = "overview";
    metric = /person|golden/i.test(question) ? "persons" : "members";
  } else if (
    /^(and |also |what about|break (that|it) down|again)/i.test(question)
  ) {
    if (!context.previous?.intent || context.previous.intent === "workflow")
      return result(
        "Which product or breakdown do you mean: members, diagnoses, claims, payment outcomes or providers?",
        "clarification",
      );
    intent = context.previous.intent;
    metric = (context.previous.productMetric as ProductMetric) || "members";
  } else
    return result(
      "There is insufficient supported evidence to answer that question. Ask about Member 360, Claims 360, their measures, models, rules or lineage.",
      "unsupported",
    );
  if (!trace.retrieval.length && context.previous?.intent) {
    const resolved = METRICS.find((item) => item.id === metric)!;
    const evidence = retrieveKnowledge(`${resolved.label} ${resolved.formula}`);
    trace.retrieval = evidence.hits;
    trace.concepts = evidence.concepts;
    trace.expandedConcepts = evidence.expandedConcepts;
  }
  if (!retrieval.hits.length && !context.previous?.intent)
    return result(
      "Please name the product or measure to calculate.",
      "clarification",
    );
  if (
    /diabet/i.test(question) &&
    /paid|spend|amount/i.test(question) &&
    !/member|claim/i.test(question)
  )
    return result(
      "Do you mean payments for members with a diabetes condition, or payments on claims with a diabetes diagnosis? These are different ontology paths.",
      "clarification",
    );
  if (
    /\b(for|with|where|from)\b/.test(question) &&
    !/diabet|coverage|medication|source|feed|each|by|per|all|published|current|snapshot/.test(
      question,
    )
  )
    return result(
      "This local simulation supports snapshot-wide measures, diagnosis/medication breakdowns and explicit diabetes member-or-claim cohorts. That filter is not supported; choose a supported measure or breakdown.",
      "clarification",
    );
  const explicitPublished = /published|current/i.test(question);
  const projected =
    !explicitPublished &&
    (/projected|preview|scenario/i.test(question) ||
      context.previous?.provenance === "projected");
  if (
    projected &&
    (!context.impact ||
      (!/projected|preview|scenario/.test(question) &&
        context.previous?.scenarioId !== context.impact.id))
  )
    return result(
      "That projection is no longer selected. Run a preview or ask explicitly about published products.",
      "clarification",
    );
  const products = context.products;
  const required = METRICS.find((m) => m.id === metric)!.product;
  if (
    !projected &&
    (!products ||
      (required === "silver"
        ? !products.member360.published && !products.claims360.published
        : !products[required].published))
  )
    return result(
      `Publish ${required === "claims360" ? "Claims 360" : required === "member360" ? "Member 360" : "a Gold product"} before calculating this metric. Workflow and ontology knowledge are available now.`,
      "explanation",
      { intent },
    );
  const snapshot = projected
    ? context.impact!.projected
    : calculateProductMetrics(products);
  const value = snapshot.values[metric];
  if (value === null)
    return result(
      "The selected product snapshot does not have the required source or denominator. This value is unavailable, not zero.",
      "explanation",
      {
        intent,
        provenance: projected ? "projected" : "published",
        scenarioId: projected ? context.impact!.id : undefined,
      },
    );
  trace.tool = `aggregate_${required}`;
  trace.parameters = {
    metric,
    asOf: products?.asOf || "",
    scope: projected ? "projected" : "published",
  };
  trace.productSnapshots = [projected ? context.impact!.id : products!.id];
  let displayValue: number | null = value;
  let text = `${METRICS.find((m) => m.id === metric)!.label}: ${formatMetric(metric, value)}. ${METRICS.find((m) => m.id === metric)!.formula}.`;
  let rows: DataRow[] | undefined;
  if (
    /claim/.test(question) &&
    /line/.test(question) &&
    !/amount|paid|submitted/.test(question)
  )
    text = `${formatMetric("claims", snapshot.values.claims)} claim headers and ${formatMetric("lines", snapshot.values.lines)} claim lines. These are separate grains; header amounts are never repeated through the line join.`;
  if (!projected && products) {
    if (/diabet/i.test(question) && /paid|spend|amount/i.test(question)) {
      if (!products.member360.published || !products.claims360.published)
        return result(
          "Publish both Member 360 and Claims 360 to use this cross-product join.",
          "explanation",
        );
      const memberTokens = new Set(
        (products.member360.rows as MemberRecord[])
          .filter((row) => row.diagnoses.some((code) => /^E1[0-4]/.test(code)))
          .map((row) => row.member_token),
      );
      const selected = (products.claims360.rows as ClaimRecord[]).filter(
        (row) =>
          /members?/.test(question)
            ? memberTokens.has(row.member_token)
            : /^E1[0-4]/.test(row.diagnosis),
      );
      const known = selected.filter((row) => row.paid_amount !== null);
      displayValue = known.length
        ? round(known.reduce((sum, row) => sum + row.paid_amount!, 0))
        : null;
      text = known.length
        ? `Known paid amount: ${formatMetric("paid", round(known.reduce((sum, row) => sum + row.paid_amount!, 0)))} across ${selected.length} claims. ${selected.length - known.length} outcomes remain unknown. Cohort path: ${/members?/.test(question) ? "member condition → member_token → claim header" : "claim diagnosis → claim header"}.`
        : "No known payment outcomes exist for this cohort.";
      trace.parameters = {
        ...trace.parameters,
        cohort: /members?/.test(question)
          ? "member conditions"
          : "claim diagnosis",
      };
    } else if (
      /amount|financial|submitted|allowed|paid|payment/.test(question) &&
      required === "claims360"
    )
      rows = (
        ["submitted", "allowed", "paid", "pending"] as ProductMetric[]
      ).map((id) => ({
        Measure: METRICS.find((m) => m.id === id)!.label,
        Value: formatMetric(id, snapshot.values[id]),
      }));
    else if (
      intent === "cohort" ||
      intent === "diabetes" ||
      intent === "medication" ||
      intent === "source" ||
      /practice|provider|outcome|break/.test(question)
    ) {
      const counts = new Map<string, number>();
      if (required === "claims360") {
        for (const row of products.claims360.rows as ClaimRecord[]) {
          const key = /provider|practice/.test(question)
            ? row.provider
            : row.outcome;
          counts.set(key, (counts.get(key) || 0) + 1);
        }
      } else
        for (const row of products.member360.rows as MemberRecord[]) {
          const categories =
            intent === "source"
              ? row.sources
              : intent === "medication"
                ? row.medications
                : row.diagnoses;
          for (const label of new Set(
            categories.filter(
              (label) => intent !== "diabetes" || /^E1[0-4]/.test(label),
            ),
          ))
            counts.set(label, (counts.get(label) || 0) + 1);
        }
      rows = [...counts]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([Category, Count]) => ({ Category, Count }));
    }
  }
  if (projected && context.impact?.categories) {
    const key =
      intent === "cohort" || intent === "diabetes"
        ? "diagnosis"
        : intent === "medication"
          ? "medication"
          : intent === "source"
            ? "source"
            : /practice|provider/.test(question)
              ? "practice"
              : "outcome";
    if (
      /by|break|diagnos|medication|source|provider|practice/.test(question) &&
      !/switch|event/.test(question)
    )
      rows = context.impact.categories.projected[key]
        ?.filter((row) => intent !== "diabetes" || /^E1[0-4]/.test(row.label))
        .map((row) => ({ Category: row.label, Count: row.value }));
  }
  if (projected)
    text = `Projected scenario: ${context.impact!.title}. ${text} Published products remain unchanged.`;
  return result(text, "calculated", {
    intent,
    productMetric: metric,
    provenance: projected ? "projected" : "published",
    scenarioId: projected ? context.impact!.id : undefined,
    lineage:
      required === "claims360"
        ? "practice"
        : intent === "medication"
          ? "medication"
          : intent === "cohort" || intent === "diabetes"
            ? "cohort"
            : "overview",
    metrics: [
      {
        label: METRICS.find((m) => m.id === metric)!.label,
        value: formatMetric(metric, displayValue),
      },
    ],
    rows,
  });
}
