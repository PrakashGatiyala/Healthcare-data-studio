import {
  ENTITIES,
  RELATIONSHIPS,
  RULES,
  MEASURES,
  CONTRACTS,
  KNOWLEDGE,
  VERSIONS,
} from "../model/registry";
import type { ProductMetric } from "../domain";
import type {
  GraphNode,
  GraphEdge,
  GraphRetrieval,
  GraphTrace,
  GraphFact,
} from "../graph";
export const GRAPH_VERSION = "local-healthcare-graph/1.0";
const stop = new Set(
  "a an the is are was were be to of for in on at with and or how what which why do does can this that it show me many much about explain please tell more have has by from as data".split(
    " ",
  ),
);
export const graphTerms = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(/\s+/)
    .filter((t) => t && !stop.has(t))
    .map((t) => (t.length > 4 && t.endsWith("s") ? t.slice(0, -1) : t));
export function resolveGraphConcepts(query: string) {
  const terms = new Set(graphTerms(query));
  return ENTITIES.filter((e) =>
    [e.id, e.label, ...e.synonyms].some((alias) => {
      const tokens = graphTerms(alias);
      return tokens.length && tokens.every((t) => terms.has(t));
    }),
  ).map((e) => e.id);
}
export function buildKnowledgeGraph() {
  const nodes = new Map<string, GraphNode>(),
    edges: GraphEdge[] = [];
  const add = (
    id: string,
    kind: GraphNode["kind"],
    label: string,
    description: string,
    source: string,
    version: string,
  ) => nodes.set(id, { id, kind, label, description, source, version });
  const link = (from: string, to: string, label: string, source: string) => {
    if (nodes.has(from) && nodes.has(to))
      edges.push({
        id: `edge:${from}:${label}:${to}`,
        from,
        to,
        label,
        source,
      });
  };
  for (const e of ENTITIES)
    add(
      `concept:${e.id}`,
      "concept",
      e.label,
      e.description,
      "Healthcare ontology",
      VERSIONS.ontology,
    );
  for (const r of RULES)
    add(
      `rule:${r.id}`,
      "rule",
      r.businessQuestion,
      `${r.businessRule} ${r.businessOutcome}`,
      r.id,
      r.version,
    );
  for (const c of CONTRACTS)
    add(
      `product:${c.id}`,
      "product",
      c.name,
      c.description,
      "Product contract",
      c.version,
    );
  for (const m of MEASURES)
    add(
      `measure:${m.id}`,
      "measure",
      m.label,
      m.formula,
      "Shared business measure",
      VERSIONS.rules,
    );
  for (const d of KNOWLEDGE)
    add(`doc:${d.id}`, "document", d.title, d.text, d.source, d.version);
  for (const e of RELATIONSHIPS)
    link(
      `concept:${e.from}`,
      `concept:${e.to}`,
      e.label,
      "Ontology relationship",
    );
  for (const e of ENTITIES)
    for (const id of e.ruleIds)
      link(`concept:${e.id}`, `rule:${id}`, "governed by", "Rule catalog");
  for (const c of CONTRACTS) {
    link(
      `product:${c.id}`,
      `concept:${c.id === "member360" ? "Member360" : "Claims360"}`,
      "represents",
      "Product contract",
    );
    for (const id of c.ruleIds)
      link(`product:${c.id}`, `rule:${id}`, "validated by", "Product contract");
  }
  for (const m of MEASURES) {
    if (m.product !== "silver")
      link(
        `measure:${m.id}`,
        `product:${m.product}`,
        "calculated from",
        "Measure contract",
      );
    else
      link(`measure:${m.id}`, "concept:Person", "counts", "Measure contract");
    link(
      `measure:${m.id}`,
      `doc:measure:${m.id}`,
      "defined in",
      "Measure contract",
    );
  }
  for (const d of KNOWLEDGE) {
    for (const id of d.concepts)
      link(`concept:${id}`, `doc:${d.id}`, "supported by", d.source);
    for (const id of d.ruleIds)
      link(`rule:${id}`, `doc:${d.id}`, "documented in", d.source);
  }
  return { nodes, edges: edges.sort((a, b) => a.id.localeCompare(b.id)) };
}
const knowledge = buildKnowledgeGraph();
/** Deterministic bounded graph retrieval; no external service or invented relationships. */
export function retrieveGraphKnowledge(
  query: string,
  metric?: ProductMetric,
): GraphRetrieval {
  const concepts = resolveGraphConcepts(query),
    terms = [...new Set(graphTerms(query))];
  const seedIds = concepts.slice(0, 4).map((id) => `concept:${id}`);
  if (metric && knowledge.nodes.has(`measure:${metric}`))
    seedIds.unshift(`measure:${metric}`);
  // Keywords provide document entry points when no ontology alias matches.
  if (!seedIds.length) {
    const ranked = KNOWLEDGE.map((d) => ({
      d,
      score: terms.filter((t) => graphTerms(d.title).includes(t)).length,
    }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score || a.d.id.localeCompare(b.d.id));
    seedIds.push(...ranked.slice(0, 2).map((x) => `doc:${x.d.id}`));
  }
  const seeds = [...new Set(seedIds)].slice(0, 4),
    maxHops = 3,
    maxVisited = 100;
  const visits = new Map<
    string,
    { depth: number; nodes: string[]; edges: string[] }
  >();
  const adjacency = new Map<string, GraphEdge[]>();
  for (const edge of knowledge.edges)
    for (const id of [edge.from, edge.to])
      adjacency.set(id, [...(adjacency.get(id) || []), edge]);
  const queue = seeds.map((id) => ({
    id,
    depth: 0,
    nodes: [id],
    edges: [] as string[],
  }));
  let truncated = false;
  while (queue.length) {
    const item = queue.shift()!;
    if (visits.has(item.id)) continue;
    if (visits.size >= maxVisited) {
      truncated = true;
      break;
    }
    visits.set(item.id, item);
    if (item.depth === maxHops) continue;
    // Documents are evidence leaves; do not fan back through broad generic passages.
    if (knowledge.nodes.get(item.id)?.kind === "document" && item.depth > 0)
      continue;
    for (const edge of adjacency.get(item.id) || []) {
      const next = edge.from === item.id ? edge.to : edge.from;
      if (!visits.has(next))
        queue.push({
          id: next,
          depth: item.depth + 1,
          nodes: [...item.nodes, next],
          edges: [...item.edges, edge.id],
        });
    }
  }
  const candidates = KNOWLEDGE.flatMap((d) => {
    const path = visits.get(`doc:${d.id}`);
    if (!path) return [];
    const title = graphTerms(d.title),
      body = graphTerms(d.text);
    const words = terms.filter((t) => title.includes(t) || body.includes(t));
    const relevance = words.reduce(
      (sum, t) => sum + (title.includes(t) ? 3 : 1),
      0,
    );
    const direct = d.concepts.some((id) => concepts.includes(id));
    const score =
      relevance +
      (direct ? 4 : 0) +
      (metric && d.id === `measure:${metric}` ? 12 : 0) +
      3 / (path.depth + 1);
    return [{ d, path, score: Math.round(score * 100) / 100 }];
  })
    .sort((a, b) => b.score - a.score || a.d.id.localeCompare(b.d.id))
    .slice(0, 5);
  const selected = new Set(seeds);
  const edgeIds = new Set<string>();
  const paths = candidates.map(({ d, path }) => {
    path.nodes.forEach((id) => selected.add(id));
    path.edges.forEach((id) => edgeIds.add(id));
    return {
      id: `path:${d.id}`,
      nodeIds: path.nodes,
      edgeIds: path.edges,
      evidenceId: d.id,
      reason: `Selected via ${path.edges.length} recorded graph relationship${path.edges.length === 1 ? "" : "s"}; ranked by question overlap, concept relevance and path distance.`,
    };
  });
  const graph: GraphTrace = {
    version: GRAPH_VERSION,
    query,
    snapshotId: null,
    nodes: [...selected].map((id) => ({
      ...knowledge.nodes.get(id)!,
      seed: seeds.includes(id),
    })),
    edges: knowledge.edges
      .filter((e) => edgeIds.has(e.id))
      .map((e) => ({ ...e })),
    paths,
    seedIds: seeds,
    contextIds: candidates.map((x) => x.d.id),
    facts: [],
    maxHops,
    visitedCount: visits.size,
    truncated,
    scope: "knowledge",
    disposition: seeds.length
      ? "Selected graph paths determine the retrieved context."
      : "No relevant graph entry point; no evidence was fabricated.",
  };
  return {
    concepts,
    expandedConcepts: [...visits.keys()]
      .filter(
        (id) => id.startsWith("concept:") && !concepts.includes(id.slice(8)),
      )
      .map((id) => id.slice(8)),
    hits: candidates.map(({ d, score }) => ({
      id: d.id,
      title: d.title,
      text: d.text,
      score,
      concepts: [...d.concepts],
      source: d.source,
      version: d.version,
    })),
    graph,
  };
}
/** Attach aggregate execution evidence to the same graph, never instance IDs. */
export function attachGraphFacts(
  trace: GraphTrace,
  facts: GraphFact[],
  snapshotId: string | null,
  scope: GraphTrace["scope"],
  disposition: string,
): GraphTrace {
  const nodes = new Map(trace.nodes.map((n) => [n.id, { ...n }])),
    edges = new Map(trace.edges.map((e) => [e.id, { ...e }]));
  const add = (node: GraphNode) => nodes.set(node.id, node);
  for (const fact of facts) {
    const evidenceId = `evidence:${fact.id}`;
    add({
      id: evidenceId,
      kind: "evidence",
      label: `${fact.value} · ${fact.label}`,
      description: `${fact.detail} ${fact.relationship}. ${fact.inputCount} input records; ${fact.matchedCount} matched units.`,
      source:
        scope === "projected"
          ? "Aggregate scenario evidence"
          : "Published synthetic healthcare graph",
      version: snapshotId || GRAPH_VERSION,
    });
    for (const product of fact.products) {
      const id = `product:${product}`;
      add(knowledge.nodes.get(id)!);
      const edge = {
        id: `executed:${id}:${evidenceId}`,
        from: id,
        to: evidenceId,
        label: "graph query produced",
        source: fact.relationship,
      };
      edges.set(edge.id, edge);
    }
    if (fact.cohortPath) {
      const filterId = "filter:diabetes";
      add({
        id: filterId,
        kind: "measure",
        label:
          fact.cohortPath === "member-condition"
            ? `${fact.cohortCount} diabetes members`
            : `${fact.matchedCount} diabetes claims`,
        description:
          fact.cohortPath === "member-condition"
            ? "The executed query follows each member’s condition edges, selects E10–E14 diagnoses, then follows member-to-claim edges. Claim diagnoses alone do not select this population."
            : "The executed query selects claim diagnosis edges with E10–E14. It does not infer that every claim of a diabetes member has a diabetes diagnosis.",
        source: "Executed healthcare graph cohort filter",
        version: snapshotId || GRAPH_VERSION,
      });
      const product =
        fact.cohortPath === "member-condition"
          ? "product:member360"
          : "product:claims360";
      const links = [
        {
          from: product,
          to: filterId,
          label:
            fact.cohortPath === "member-condition"
              ? "has diabetes condition"
              : "records diabetes diagnosis",
        },
        {
          from: filterId,
          to:
            fact.cohortPath === "member-condition"
              ? "product:claims360"
              : evidenceId,
          label:
            fact.cohortPath === "member-condition"
              ? "follow member-to-claim edges"
              : "sum known payments",
        },
      ];
      for (const link of links) {
        const edge = {
          ...link,
          id: `cohort:${link.from}:${link.to}`,
          source: "Actual sample-data graph traversal",
        };
        edges.set(edge.id, edge);
      }
    }
    const measure = `measure:${fact.id.replace(/^result:/, "")}`;
    if (knowledge.nodes.has(measure)) {
      add(knowledge.nodes.get(measure)!);
      const edge = {
        id: `result:${measure}:${evidenceId}`,
        from: measure,
        to: evidenceId,
        label: "measured result",
        source: "Executed aggregate query",
      };
      edges.set(edge.id, edge);
      for (const e of knowledge.edges.filter(
        (e) => e.from === measure && nodes.has(e.to),
      ))
        edges.set(e.id, e);
    }
  }
  return {
    ...trace,
    nodes: [...nodes.values()],
    edges: [...edges.values()],
    facts: facts.map((f) => ({ ...f, products: [...f.products] })),
    snapshotId,
    scope,
    disposition,
  };
}
