import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import {
  service,
  domain,
  agent,
  registry,
  graph,
  healthGraph,
  impacts,
} from "./helpers/service.mjs";
const files = [];
for (const c of service.CONNECTORS)
  for (const name of c.extracts) {
    if (!registry.DATASETS[name]) continue;
    const raw = await readFile(
      new URL(`../public/sample-data/${name}`, import.meta.url),
      "utf8",
    );
    files.push({
      id: `${c.id}:${name}`,
      connectorId: c.id,
      source: c.source,
      name,
      rows: service.parseDataset(raw, name),
      datasetKind: registry.DATASETS[name].kind,
      size: raw.length,
    });
  }
let processing = await service.processSilver(files);
processing = service.applyReviews({
  ...processing,
  reviews: processing.reviews.map((r) => ({ ...r, decision: "approved" })),
});
const silver = domain.buildDomainSilver(files, processing),
  privacy = await service.processPrivacy(
    processing.records,
    { identify: true, deidentify: true, tokenize: true },
    new Date(`${registry.SNAPSHOT_DATE}T00:00:00Z`),
  );
const candidates = domain.buildProducts(files, processing, silver, privacy),
  products = domain.publishBothProducts(candidates),
  safe = agent.productSnapshotForAgent(products);
function reconcileTrace(trace) {
  const nodes = new Map(trace.nodes.map((n) => [n.id, n])),
    edges = new Map(trace.edges.map((e) => [e.id, e]));
  assert.equal(nodes.size, trace.nodes.length);
  assert.equal(edges.size, trace.edges.length);
  for (const edge of edges.values())
    assert.ok(nodes.has(edge.from) && nodes.has(edge.to));
  for (const path of trace.paths) {
    assert.ok(trace.seedIds.includes(path.nodeIds[0]));
    assert.equal(path.edgeIds.length, path.nodeIds.length - 1);
    assert.ok(path.edgeIds.length <= trace.maxHops);
    assert.ok(trace.contextIds.includes(path.evidenceId));
    for (let i = 0; i < path.edgeIds.length; i++) {
      const e = edges.get(path.edgeIds[i]);
      assert.ok(e);
      assert.deepEqual(
        new Set([e.from, e.to]),
        new Set([path.nodeIds[i], path.nodeIds[i + 1]]),
      );
    }
  }
}
test("graph retrieval selects actual bounded paths to every cited context entry", () => {
  const r = graph.retrieveGraphKnowledge(
    "Explain member coverage claims",
    "paid",
  );
  assert.ok(r.hits.length > 0 && r.hits.length <= 5);
  assert.ok(
    graph
      .retrieveGraphKnowledge("Coverage tokenization")
      .graph.paths.some((p) => p.edgeIds.length > 1),
  );
  assert.deepEqual(
    r.hits.map((h) => h.id),
    r.graph.contextIds,
  );
  assert.ok(r.graph.visitedCount <= 100);
  reconcileTrace(r.graph);
  for (const hit of r.hits) {
    const original = registry.KNOWLEDGE.find((d) => d.id === hit.id);
    assert.equal(hit.text, original.text);
    assert.equal(hit.version, original.version);
  }
  assert.deepEqual(
    r,
    graph.retrieveGraphKnowledge("Explain member coverage claims", "paid"),
  );
});
test("retrieval does not fabricate a graph for unrelated questions and returned traces cannot corrupt the index", () => {
  const empty = graph.retrieveGraphKnowledge("volcano astronomy weather");
  assert.equal(empty.hits.length, 0);
  assert.equal(empty.graph.nodes.length, 0);
  const original = graph.retrieveGraphKnowledge("Explain member coverage");
  const altered = graph.retrieveGraphKnowledge("Explain member coverage");
  altered.graph.nodes[0].label = "edited";
  altered.graph.edges[0].label = "edited";
  altered.hits[0].concepts.push("FAKE");
  assert.deepEqual(
    graph.retrieveGraphKnowledge("Explain member coverage"),
    original,
  );
});
test("actual published health graph reconciles members, claims, lines, money and diagnosis paths", () => {
  const g = healthGraph.buildHealthcareGraph(safe);
  const result = healthGraph.healthcareMetrics(g).values;
  assert.equal(result.members, 8);
  assert.equal(result.claims, 8);
  assert.equal(result.lines, 10);
  assert.equal(result.active, 7);
  assert.equal(result.diabetes, 4);
  assert.equal(result.paid, 520);
  assert.equal(result.switchRate, 40);
  const cohort = healthGraph.graphDiabetesPayments(g, true);
  assert.equal(cohort.value, 370);
  assert.equal(cohort.memberCount, 4);
  assert.equal(cohort.claimCount, 5);
  assert.equal(cohort.unknownCount, 2);
  const rows = safe.claims360.rows;
  assert.equal(
    healthGraph.neighbors(g, `m:${rows[0].member_token}`, "has claim").length,
    2,
  );
  const reversed = structuredClone(safe);
  reversed.member360.rows.reverse();
  reversed.claims360.rows.reverse();
  reversed.claims360.lines.reverse();
  assert.deepEqual(
    healthGraph.healthcareMetrics(healthGraph.buildHealthcareGraph(reversed)),
    healthGraph.healthcareMetrics(g),
  );
});
test("member-condition and claim-diagnosis graph routes remain distinct", () => {
  const changed = structuredClone(safe);
  changed.claims360.rows[0].diagnosis = "I10";
  const g = healthGraph.buildHealthcareGraph(changed);
  assert.equal(healthGraph.graphDiabetesPayments(g, true).value, 370);
  assert.equal(healthGraph.graphDiabetesPayments(g, false).value, 270);
});
test("unpublished records are not indexed, including getters that would reveal candidate data", async () => {
  const candidate = structuredClone(candidates);
  for (const p of [candidate.member360, candidate.claims360])
    Object.defineProperty(p, "rows", {
      get() {
        throw Error("Unpublished row read");
      },
    });
  const g = healthGraph.buildHealthcareGraph(candidate);
  assert.equal(g.nodes.size, 0);
  assert.equal(healthGraph.healthcareMetrics(g).values.members, null);
  const answer = await agent.answerQuestion(
    "What was paid for members with diabetes?",
    { products: candidate, impact: null },
  );
  assert.ok(answer.publicationRequired);
  assert.equal(answer.trace.graph.facts.length, 0);
  assert.equal(answer.trace.graph.snapshotId, null);
  assert.equal(answer.trace.tool, null);
  reconcileTrace(answer.trace.graph);
});
test("each answer exposes the executed graph and aggregate evidence without individual keys or contact values", async () => {
  for (const q of [
    "How many members have diabetes?",
    "How much was paid?",
    "What was paid for members with diabetes?",
    "Explain identity matching",
    "volcano astronomy weather",
    "What is diabetes spend?",
    "Show Sarah PAT-1001",
  ]) {
    const a = await agent.answerQuestion(q, { products: safe, impact: null });
    reconcileTrace(a.trace.graph);
    const preview = JSON.stringify(a.trace.graph);
    for (const value of [
      "PAT-1001",
      "PAT-1099",
      "MEM-001",
      "MTK-000001",
      "PTK-000001",
      "CTK-000001",
      "sarah.member@example.invalid",
      "42 OAK AVENUE",
    ])
      assert.equal(preview.includes(value), false, `${q}: ${value}`);
    if (a.kind === "calculated") {
      assert.ok(a.trace.graph.facts.length);
      assert.equal(a.trace.graph.snapshotId, products.id);
      assert.equal(a.trace.graph.scope, "published");
    } else assert.equal(a.trace.graph.facts.length, 0);
  }
  const a = await agent.answerQuestion(
    "What was paid for members with diabetes?",
    { products: safe, impact: null },
  );
  const f = a.trace.graph.facts[0];
  assert.equal(f.value, "$370.00");
  assert.equal(f.matchedCount, 5);
  assert.equal(f.cohortPath, "member-condition");
  assert.ok(
    a.trace.graph.nodes.some(
      (n) => n.id === "filter:diabetes" && n.label === "4 diabetes members",
    ),
  );
  assert.ok(
    a.trace.graph.edges.some((e) => e.label === "follow member-to-claim edges"),
  );
});
test("follow-ups refresh retrieval paths and projections identify aggregate scenario evidence honestly", async () => {
  const first = await agent.answerQuestion(
    "How many members have active coverage?",
    { products: safe, impact: null },
  );
  const next = await agent.answerQuestion("again", {
    products: safe,
    impact: null,
    previous: first,
  });
  assert.equal(next.trace.graph.query, next.trace.retrievalQuery);
  assert.ok(next.trace.graph.paths.length);
  assert.equal(next.metrics[0].value, "7");
  const preview = await impacts.previewProductImpact(
    files,
    processing,
    privacy,
    products,
    { kind: "medication" },
  );
  const { id, title, scenario, comparisons, projected, blocked, categories } =
    preview;
  const response = await agent.answerQuestion(
    "Show projected therapy switch proxy",
    {
      products: safe,
      impact: {
        id,
        title,
        scenario,
        comparisons,
        projected,
        blocked,
        categories,
      },
    },
  );
  assert.equal(response.trace.graph.scope, "projected");
  assert.equal(response.trace.graph.snapshotId, id);
  assert.match(
    response.trace.graph.facts[0].detail,
    /no projected instance graph/,
  );
  assert.equal(response.trace.graph.facts[0].value, "20.0%");
});

test("rate evidence records real numerator and denominator populations and index snapshots are detached from inputs", () => {
  const copy = structuredClone(safe);
  const index = healthGraph.buildHealthcareGraph(copy);
  copy.member360.rows[0].active_coverage = false;
  copy.claims360.rows[0].paid_amount = 9999;
  assert.equal(healthGraph.healthcareMetrics(index).values.active, 7);
  assert.equal(healthGraph.healthcareMetrics(index).values.paid, 520);
  const denied = healthGraph.metricGraphFact(index, "denialRate", "16.7%");
  assert.equal(denied.inputCount, 8);
  assert.equal(denied.matchedCount, 1);
  assert.equal(denied.denominatorCount, 6);
  const switching = healthGraph.metricGraphFact(index, "switchRate", "40.0%");
  assert.equal(switching.inputCount, 8);
  assert.equal(switching.matchedCount, 2);
  assert.equal(switching.denominatorCount, 5);
});
