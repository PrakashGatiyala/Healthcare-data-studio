import {
  buildHealthcareGraph,
  healthcareMetrics,
  healthcareCategories,
  graphDiabetesPayments,
  metricGraphFact,
} from "./healthcareGraph";
import {
  retrieveGraphKnowledge,
  resolveGraphConcepts,
  attachGraphFacts,
} from "./localGraphRag";
import type { GraphFact } from "../graph";
import type { AnalyticsResult, DataRow } from "../types";
import type {
  AnswerTrace,
  AgentGuardrail,
  ProductBundle,
  ProductImpact,
  ProductMetric,
  ProductId,
  ProductMetrics,
} from "../domain";
import { ENTITIES, RELATIONSHIPS, MEASURES, VERSIONS } from "../model/registry";
export const METRICS = MEASURES;
export function calculateProductMetrics(
  products: ProductBundle | null,
  publishedOnly = true,
): ProductMetrics {
  return healthcareMetrics(buildHealthcareGraph(products, publishedOnly));
}
export function categoryCounts(
  products: ProductBundle | null,
  publishedOnly = true,
): Record<string, { label: string; value: number }[]> {
  return healthcareCategories(buildHealthcareGraph(products, publishedOnly));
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
export function resolveConcepts(question: string): string[] {
  return resolveGraphConcepts(question);
}
export function retrieveKnowledge(question: string) {
  return retrieveGraphKnowledge(question, questionMetric(question)?.metric);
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
// Resolve data dependencies before a definition or unsupported-filter response can mask
// an unpublished product. The same resolver drives the eventual metric calculation.
function questionMetric(
  question: string,
): { intent: AnalyticsResult["intent"]; metric: ProductMetric } | null {
  if (/denial|denied/.test(question))
    return { intent: "practice", metric: "denialRate" };
  if (/paid|payment|allowed|submitted|spend|financial|amount/.test(question))
    return {
      intent: "practice",
      metric: /submitted/.test(question)
        ? "submitted"
        : /allowed/.test(question)
          ? "allowed"
          : "paid",
    };
  if (/claim|line item/.test(question))
    return {
      intent: "practice",
      metric: /line/.test(question) ? "lines" : "claims",
    };
  if (/diabet|diagnos|cohort|condition/.test(question))
    return {
      intent: /diabet/.test(question) ? "diabetes" : "cohort",
      metric: "diabetes",
    };
  if (/medication|drug|pharmacy|switch/.test(question))
    return {
      intent: "medication",
      metric: /switch/.test(question)
        ? "switchRate"
        : /multiple/.test(question)
          ? "multiple"
          : /event/.test(question)
            ? "medicationEvents"
            : "medicated",
    };
  if (/practice|provider/.test(question))
    return { intent: "practice", metric: "practices" };
  if (/source|feed/.test(question))
    return { intent: "source", metric: "sources" };
  if (/coverage|active|eligibility/.test(question))
    return { intent: "overview", metric: "active" };
  if (/member|patient|person|overview|summary|count/.test(question))
    return {
      intent: "overview",
      metric: /person|golden/.test(question) ? "persons" : "members",
    };
  return null;
}
function nextQuestion(
  question: string,
  kind: AnalyticsResult["kind"],
  extra: Partial<AnalyticsResult>,
): string {
  let suggestion: string;
  if (extra.publicationRequired)
    suggestion = `How do I publish ${extra.publicationRequired.products.map((id) => (id === "member360" ? "Member 360" : "Claims 360")).join(extra.publicationRequired.mode === "any" ? " or " : " and ")}?`;
  else if (kind === "blocked")
    suggestion = "How does aggregate-only access protect patient identities?";
  else if (kind === "unsupported")
    suggestion = "Can you explain the Member 360 ontology?";
  else if (kind === "clarification")
    suggestion = /diabet/.test(question)
      ? "What was paid for members with diabetes?"
      : "How many members have active coverage?";
  else if (extra.provenance === "projected")
    suggestion =
      extra.intent === "impact"
        ? "How many members have diabetes in the projected scenario?"
        : "Why did the KPIs change?";
  else if (extra.intent === "workflow")
    suggestion = /matching|identity/.test(question)
      ? "How does survivorship build the patient golden record?"
      : "How does identity matching work?";
  else if (extra.productMetric === "diabetes" || extra.intent === "cohort")
    suggestion = "Can you break that down by diagnosis?";
  else if (["paid", "submitted", "allowed"].includes(extra.productMetric || ""))
    suggestion = "What is the denial rate?";
  else if (extra.productMetric === "denialRate")
    suggestion = "What are submitted, allowed and paid amounts?";
  else suggestion = "How many members have diabetes?";
  return suggestion.toLowerCase().trim() === question.toLowerCase().trim()
    ? "How does Gold publication work?"
    : suggestion;
}
export async function answerQuestion(
  question: string,
  context: QuestionContext,
): Promise<AnalyticsResult> {
  question = question.trim().toLowerCase();
  await new Promise((resolve) => setTimeout(resolve, 180));
  const retrieval = retrieveKnowledge(question);
  let executedFacts: GraphFact[] = [];
  const trace: AnswerTrace = {
    graph: retrieval.graph,
    stages: [],
    guardrails: [],
    retrievalQuery: question,
    ontologyVersion: VERSIONS.ontology,
    ontologyEntries: [],
    relationships: [],
    synthesis: {
      mode: "simulated",
      outcome: "",
      usedContext: false,
      usedTool: false,
    },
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
  const guards = new Map<AgentGuardrail["id"], AgentGuardrail>();
  const guard = (
    id: AgentGuardrail["id"],
    label: string,
    status: AgentGuardrail["status"],
    detail: string,
  ) => guards.set(id, { id, label, status, detail });
  guard(
    "aggregate-access",
    "Aggregate-only patient access",
    "passed",
    "The question did not trigger the local individual-identity restriction. Patient records and private token mappings are excluded from agent inputs.",
  );
  guard(
    "publication",
    "Published business views",
    "not-required",
    "No patient-data calculation was requested or reached; no product rows were read.",
  );
  guard(
    "projection",
    "Published / projected separation",
    "not-required",
    "No projected calculation was requested or reached.",
  );
  guard(
    "availability",
    "Available evidence and denominators",
    "not-required",
    "No numeric calculation was reached.",
  );
  const result = (
    text: string,
    kind: AnalyticsResult["kind"] = "explanation",
    extra: Partial<AnalyticsResult> = {},
  ): AnalyticsResult => {
    const hits = trace.retrieval.length;
    guard(
      "grounding",
      "Retrieved knowledge",
      hits ? "passed" : "blocked",
      hits
        ? `${hits} actual local knowledge entries retrieved. No external search or patient records are included in retrieved context.`
        : "No relevant knowledge entries were retrieved. The response is limited to a refusal or clarification; no unsupported facts are generated.",
    );
    guard(
      "supported-question",
      "Supported question and scope",
      kind === "clarification"
        ? "clarification"
        : kind === "unsupported"
          ? "blocked"
          : kind === "blocked"
            ? "not-required"
            : "passed",
      kind === "clarification" || kind === "unsupported"
        ? text
        : kind === "blocked"
          ? "Stopped by the aggregate-access check before question-specific calculations."
          : "Handled using a supported workflow explanation or permitted aggregate calculation.",
    );
    trace.guardrails = [
      "aggregate-access",
      "supported-question",
      "grounding",
      "publication",
      "projection",
      "availability",
    ].map((id) => guards.get(id as AgentGuardrail["id"])!);
    const ids = new Set([...trace.concepts, ...trace.expandedConcepts]);
    trace.ontologyEntries = ENTITIES.filter((e) => ids.has(e.id)).map((e) => ({
      id: e.id,
      label: e.label,
      synonyms: [...e.synonyms],
      description: e.description,
      grain: e.grain,
      ruleIds: [...e.ruleIds],
      matchedDirectly: trace.concepts.includes(e.id),
    }));
    trace.relationships = RELATIONSHIPS.filter(
      (edge) =>
        trace.concepts.includes(edge.from) || trace.concepts.includes(edge.to),
    ).map((edge) => ({ ...edge }));
    const limited =
      kind === "clarification" ||
      trace.guardrails.some((g) => g.status === "blocked");
    const blocked = kind === "blocked" || kind === "unsupported";
    trace.synthesis = {
      mode: "simulated",
      usedContext:
        !blocked &&
        kind === "explanation" &&
        extra.intent === "workflow" &&
        hits > 0,
      usedTool: !!trace.tool,
      outcome: blocked
        ? "The local response policy returned a refusal. No live LLM was called."
        : limited
          ? "The local response policy returned a clarification or availability explanation. No live LLM was called."
          : trace.tool
            ? "A deterministic response template combined calculated aggregates with the selected measure definition. No live LLM was called."
            : "A deterministic response template summarized the retrieved knowledge. No live LLM was called.",
    };
    trace.stages = [
      {
        id: "ontology",
        label: "Ontology retrieved",
        status: trace.concepts.length ? "completed" : "no-match",
        summary: trace.concepts.length
          ? `${trace.concepts.length} concepts resolved; ${trace.expandedConcepts.length} related concepts retrieved.`
          : "No ontology concept matched; keyword knowledge retrieval was still attempted.",
      },
      {
        id: "rag",
        label: "Context fetched from Graph RAG",
        status: hits ? "completed" : "no-match",
        summary: hits
          ? `${trace.graph.paths.length} graph paths selected ${hits} supporting knowledge entries.`
          : "No relevant context found in the local knowledge base.",
      },
      {
        id: "synthesis",
        label: "LLM synthesis & guardrails",
        status: blocked ? "blocked" : limited ? "limited" : "completed",
        summary: blocked
          ? "Policy response only · simulated synthesis."
          : limited
            ? "Clarification or availability response · simulated synthesis."
            : "Evidence-based response · simulated synthesis; no live LLM.",
      },
    ];
    const scope =
      extra.provenance === "projected"
        ? "projected"
        : trace.tool
          ? "published"
          : "knowledge";
    if (
      !executedFacts.length &&
      trace.tool &&
      trace.parameters.metric &&
      scope === "published"
    ) {
      const metric = trace.parameters.metric as ProductMetric;
      executedFacts = [
        metricGraphFact(
          buildHealthcareGraph(context.products),
          metric,
          extra.metrics?.[0]?.value || "Unavailable",
        ),
      ];
      executedFacts[0].label = METRICS.find((m) => m.id === metric)!.label;
      for (const row of extra.rows || []) {
        const measure = METRICS.find((m) => m.label === row.Measure);
        if (
          measure &&
          !executedFacts.some((f) => f.id === `result:${measure.id}`)
        ) {
          const fact = metricGraphFact(
            buildHealthcareGraph(context.products),
            measure.id,
            String(row.Value),
          );
          fact.label = measure.label;
          executedFacts.push(fact);
        }
      }
    }
    if (scope === "projected" && context.impact)
      executedFacts = context.impact.comparisons
        .filter((c) =>
          trace.parameters.metric
            ? c.id === trace.parameters.metric
            : c.status === "changed",
        )
        .slice(0, 4)
        .map((c) => ({
          id: `result:${c.id}`,
          label: METRICS.find((m) => m.id === c.id)!.label,
          value: formatMetric(c.id, c.after),
          products:
            METRICS.find((m) => m.id === c.id)!.product === "claims360"
              ? ["claims360"]
              : ["member360"],
          inputCount: 0,
          matchedCount: 0,
          relationship: "Published baseline → isolated aggregate projection",
          detail:
            "Read from recorded scenario aggregates; no projected instance graph or live publication was substituted.",
        }));
    trace.graph = attachGraphFacts(
      trace.graph,
      executedFacts,
      scope === "projected"
        ? context.impact?.id || null
        : trace.tool
          ? context.products?.id || null
          : null,
      scope,
      extra.publicationRequired
        ? "Publication required. Knowledge paths are visible, but no patient-data graph query ran."
        : kind === "blocked"
          ? "Restricted identity request. No patient-data graph query ran."
          : kind === "clarification"
            ? "Clarification required before selecting a data path."
            : trace.tool
              ? "The answer uses the recorded graph query and selected context."
              : "Knowledge graph retrieval only; no patient-data query ran.",
    );
    if (kind === "blocked") trace.graph.query = "Restricted identity request";
    trace.steps = trace.stages.map((stage) => stage.label);
    return {
      text,
      kind,
      provenance: "workflow",
      lineage: "overview",
      trace,
      ...extra,
      followUpQuestion: nextQuestion(question, kind, extra),
    };
  };
  if (
    /\b(PAT-\d+|MEM-\d+|Sarah|Sara|names?|email|phone|address|individual|raw|tokens?)\b/i.test(
      question,
    )
  ) {
    guard(
      "aggregate-access",
      "Aggregate-only patient access",
      "blocked",
      "The question requested individual identity details or private source fields. Stopped before accessing patient-data tools.",
    );
    return result(
      "This agent exposes aggregate product analytics and model/rule explanations. Individual identities, original records and private token mappings stay in the internal inspectors.",
      "blocked",
    );
  }
  const needPublication = (
    products: ProductId[],
    mode: "all" | "any" = "all",
    intent?: AnalyticsResult["intent"],
  ) => {
    const published = (id: ProductId) => !!context.products?.[id].published;
    const missing =
      mode === "any"
        ? products.every((id) => !published(id))
          ? products
          : []
        : products.filter((id) => !published(id));
    if (!missing.length) return null;
    const names = missing.map((id) =>
      id === "member360" ? "Member 360" : "Claims 360",
    );
    guard(
      "publication",
      "Published business views",
      "blocked",
      "The required business view has not been published. No product aggregate was calculated.",
    );
    return result(
      `Publish ${names.join(mode === "any" ? " or " : " and ")} in Gold → Data products before I can answer this data question.`,
      "explanation",
      { intent, publicationRequired: { products: missing, mode } },
    );
  };
  const resolvedMetric = questionMetric(question);
  const workflow =
    /\b(explain|how (does|do|are|is)|architecture|ontology|schema|business rule|survivorship|deduplication|matching|golden record|privacy|medallion|production|calculated|defined)\b/i.test(
      question,
    );
  const dataRequest =
    !!resolvedMetric &&
    /\b(how many|how much|number of|total|counts?|results?|breakdown|our|actual|current|published|latest)\b/.test(
      question,
    );
  const workflowOnly = workflow && !dataRequest;
  const metricHint =
    resolvedMetric?.metric ||
    (context.previous?.productMetric as ProductMetric | undefined);
  if (!workflowOnly && metricHint) {
    const dependency = METRICS.find((m) => m.id === metricHint)?.product;
    const crossProduct =
      /diabet/.test(question) && /paid|spend|amount/.test(question);
    const required: ProductId[] = crossProduct
      ? ["member360", "claims360"]
      : dependency === "silver"
        ? ["member360", "claims360"]
        : dependency
          ? [dependency]
          : [];
    if (required.length) {
      const blocked = needPublication(
        required,
        dependency === "silver" && !crossProduct ? "any" : "all",
        resolvedMetric?.intent,
      );
      if (blocked) return blocked;
    }
  }
  if (
    !workflowOnly &&
    !metricHint &&
    /\b(data|datasets?|products?|analytics|statistics|kpis?)\b/.test(question)
  ) {
    const blocked = needPublication(["member360", "claims360"], "any");
    if (blocked) return blocked;
  }
  const whyImpact =
    /\b(impact|changed?|difference|delta|what.if)\b/i.test(question) ||
    (/why|again/i.test(question) && context.previous?.intent === "impact");
  if (whyImpact) {
    const blocked = needPublication(
      ["member360", "claims360"],
      "any",
      "impact",
    );
    if (blocked) return blocked;
    if (!context.impact) {
      guard(
        "projection",
        "Published / projected separation",
        "blocked",
        "No selected impact preview exists; no projected values were calculated.",
      );
      return result(
        "Run a what-if scenario in Lineage first; no selected impact evidence is available.",
        "clarification",
        { intent: "impact" },
      );
    }
    if (
      context.previous?.provenance === "projected" &&
      context.previous.scenarioId !== context.impact.id &&
      /why|that|it/i.test(question) &&
      !/selected|current|new/.test(question)
    ) {
      guard(
        "projection",
        "Published / projected separation",
        "blocked",
        "The earlier scenario differs from the selected preview; an ambiguous follow-up cannot reuse it.",
      );
      return result(
        "The earlier projection is no longer selected. Ask about the selected impact explicitly or rerun the earlier scenario.",
        "clarification",
      );
    }
    guard(
      "projection",
      "Published / projected separation",
      "passed",
      "Using the selected aggregate impact preview; published business views are unchanged.",
    );
    guard(
      "availability",
      "Available evidence and denominators",
      context.impact.blocked.length ? "blocked" : "passed",
      context.impact.blocked.join(" ") ||
        "The impact preview contains calculated aggregate comparisons; unavailable measures remain unavailable.",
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
  if (workflowOnly) {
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
  if (resolvedMetric) {
    intent = resolvedMetric.intent;
    metric = resolvedMetric.metric;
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
    trace.retrievalQuery = `${resolved.label} ${resolved.formula}`;
    trace.graph = evidence.graph;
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
  ) {
    guard(
      "projection",
      "Published / projected separation",
      "blocked",
      "The requested projection is missing or differs from the prior supported scenario.",
    );
    return result(
      "That projection is no longer selected. Run a preview or ask explicitly about published products.",
      "clarification",
    );
  }
  guard(
    "projection",
    "Published / projected separation",
    "passed",
    projected
      ? "Calculations use the selected what-if preview; published business views remain unchanged."
      : "Published scope selected; projected values will not be substituted.",
  );
  const products = context.products;
  const required = METRICS.find((m) => m.id === metric)!.product;
  const crossProduct =
    !projected && /diabet/.test(question) && /paid|spend|amount/.test(question);
  const requiredProducts: ProductId[] =
    crossProduct || required === "silver"
      ? ["member360", "claims360"]
      : [required];
  const publicationBlock = needPublication(
    requiredProducts,
    required === "silver" && !crossProduct ? "any" : "all",
    intent,
  );
  if (publicationBlock) return publicationBlock;
  guard(
    "publication",
    "Published business views",
    "passed",
    projected
      ? "The selected preview was derived from published baseline products; only aggregate preview evidence is used."
      : crossProduct
        ? "Both Member 360 and Claims 360 are published for the controlled cohort calculation."
        : `The required ${required} business view is published.`,
  );
  trace.tool = projected
    ? "read_projected_aggregates"
    : `aggregate_${required}`;
  trace.parameters = {
    metric,
    asOf: products?.asOf || "",
    scope: projected ? "projected" : "published",
  };
  trace.productSnapshots = [projected ? context.impact!.id : products!.id];
  const snapshot = projected
    ? context.impact!.projected
    : calculateProductMetrics(products);
  const value = snapshot.values[metric];
  guard(
    "availability",
    "Available evidence and denominators",
    value === null ? "blocked" : "passed",
    value === null
      ? "The aggregate lookup returned an unavailable value; missing sources or denominators are not reported as zero."
      : "The requested aggregate has the required source and denominator.",
  );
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
      const cohort = graphDiabetesPayments(
        buildHealthcareGraph(products),
        /members?/.test(question),
      );
      displayValue = cohort.value;
      text =
        cohort.value !== null
          ? `Known paid amount: ${formatMetric("paid", cohort.value)} across ${cohort.claimCount} claims. ${cohort.unknownCount} outcomes remain unknown. Cohort path: ${/members?/.test(question) ? "member condition → member_token → claim header" : "claim diagnosis → claim header"}.`
          : "No known payment outcomes exist for this cohort.";
      executedFacts = [
        {
          id: "result:paid",
          cohortPath: /members?/.test(question)
            ? "member-condition"
            : "claim-diagnosis",
          cohortCount: cohort.memberCount,
          label: "Known paid amount for diabetes cohort",
          value: formatMetric("paid", cohort.value),
          products: ["member360", "claims360"],
          inputCount:
            healthcareMetrics(buildHealthcareGraph(products)).values.claims ||
            0,
          matchedCount: cohort.claimCount,
          relationship: /members?/.test(question)
            ? "Member → has condition → Diagnosis; Member → has claim → Claim → supplied paid amount"
            : "Claim → records diagnosis → Diagnosis; Claim → supplied paid amount",
          detail: `${cohort.memberCount} diabetes members identified through diagnosis edges. ${cohort.claimCount} selected claims; ${cohort.unknownCount} unknown payment outcomes excluded from the sum. Member-condition and claim-diagnosis paths are different queries.`,
        },
      ];
      guard(
        "availability",
        "Available evidence and denominators",
        displayValue === null ? "blocked" : "passed",
        displayValue === null
          ? "The selected cohort has no known payment outcomes; an unavailable value is not reported as zero."
          : "The selected cohort has known payment outcomes; pending payments remain unknown.",
      );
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
      const categories = healthcareCategories(buildHealthcareGraph(products));
      const key =
        required === "claims360"
          ? /provider|practice/.test(question)
            ? "practice"
            : "outcome"
          : intent === "source"
            ? "source"
            : intent === "medication"
              ? "medication"
              : "diagnosis";
      rows = categories[key]
        .filter((row) => intent !== "diabetes" || /^E1[0-4]/.test(row.label))
        .map((row) => ({ Category: row.label, Count: row.value }));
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
