import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  service,
  domain,
  agent,
  impacts,
  registry,
} from "./helpers/service.mjs";
const files = [];
for (const c of service.CONNECTORS)
  for (const name of c.extracts) {
    if (!registry.DATASETS[name]) continue;
    const text = await readFile(
      new URL(`../public/sample-data/${name}`, import.meta.url),
      "utf8",
    );
    files.push({
      id: `${c.id}:${name}`,
      connectorId: c.id,
      source: c.source,
      name,
      size: text.length,
      rows: service.parseDataset(text, name),
      datasetKind: registry.DATASETS[name].kind,
    });
  }
const asOf = new Date(`${registry.SNAPSHOT_DATE}T00:00:00Z`),
  options = { identify: true, deidentify: true, tokenize: true };
const original = structuredClone(files);
const initial = await service.processSilver(files);
const decide = (base, decision) =>
  service.applyReviews({
    ...base,
    reviews: base.reviews.map((row) => ({ ...row, decision })),
  });
const silver = decide(initial, "approved");
async function build(input = files, result = silver, policy = options) {
  const canonical = domain.buildDomainSilver(input, result);
  const privacy = await service.processPrivacy(result.records, policy, asOf);
  return {
    canonical,
    privacy,
    bundle: domain.buildProducts(input, result, canonical, privacy),
  };
}
const { canonical, privacy, bundle } = await build();
let published = domain.publishProduct(bundle, "member360");
published = domain.publishProduct(published, "claims360");
const aggregateImpact = ({
  id,
  title,
  scenario,
  comparisons,
  projected,
  blocked,
  categories,
}) => ({ id, title, scenario, comparisons, projected, blocked, categories });

test("expanded fixtures preserve clinical reconciliation and normalized entity grains", () => {
  assert.equal(files.length, 7);
  assert.equal(
    files.reduce((n, f) => n + f.rows.length, 0),
    56,
  );
  assert.equal(silver.inputCount, 26);
  assert.equal(silver.retainedRows.length, 24);
  assert.equal(silver.duplicateCount, 1);
  assert.equal(silver.quarantine.length, 1);
  assert.equal(canonical.tables.Person.length, 8);
  assert.equal(canonical.tables.Member.length, 8);
  assert.equal(canonical.tables.Coverage.length, 9);
  assert.equal(canonical.tables.Claim.length, 8);
  assert.equal(canonical.tables.ClaimLine.length, 10);
  assert.equal(canonical.tables.Adjudication.length, 8);
  assert.equal(canonical.tables.MedicationEvent.length, 8);
  assert.equal(canonical.retainedReferenceRows, 30);
  assert.deepEqual(files, original);
  assert.ok(
    canonical.ruleExecutions.every((run) =>
      registry.RULES.some((rule) => rule.id === run.ruleId),
    ),
  );
  assert.equal(canonical.versions.ontology, registry.VERSIONS.ontology);
});
test("simulated matching exposes measured feature contributions rather than a trained-model probability", () => {
  const candidate = initial.reviews[0];
  assert.equal(candidate.model.version, "simulated-match/2.0");
  assert.equal(candidate.confidence, 74.9);
  assert.equal(
    candidate.model.features.reduce((n, f) => n + f.contribution, 0),
    candidate.confidence,
  );
  assert.equal(
    candidate.model.features.find((f) => f.field === "DOB").contribution,
    30,
  );
  assert.equal(
    candidate.model.features.find((f) => f.field === "Phone").contribution,
    0,
  );
  assert.match(candidate.model.recommendation, /stewardship/);
  assert.equal(service.canPublishSilver(initial), false);
});
test("same native patient ID in different namespaces never establishes an exact identity link", async () => {
  const input = files
    .filter((f) => f.source === "EHR" || f.name === "claims_synthetic.csv")
    .map((f) => ({
      ...f,
      rows: f.rows.slice(0, 1).map((r) => ({
        ...r,
        patient_id: "SAME",
        enterprise_person_key: "",
        patient_name: "Other Unrelated",
        Full_Name__c: "Sarah Johnson",
        dob: "",
        Birth_Date__c: "",
        phone: "",
        email: "",
        Email__c: "",
      })),
    }));
  const result = await service.processSilver(input);
  assert.equal(result.baseRecords.length, 2);
  assert.ok(result.matches.every((m) => !m.rule.includes("ID-001")));
});
test("gold products preserve declared populations, monetary grains and unknown pending outcomes", () => {
  assert.equal(bundle.member360.rows.length, 8);
  assert.equal(bundle.claims360.rows.length, 8);
  assert.equal(bundle.claims360.lines.length, 10);
  assert.equal(domain.canPublishProduct(bundle, "member360"), true);
  assert.equal(domain.canPublishProduct(bundle, "claims360"), true);
  const metrics = agent.calculateProductMetrics(published).values;
  assert.deepEqual(
    { ...metrics, denialRate: Math.round(metrics.denialRate * 10) / 10 },
    {
      persons: 8,
      members: 8,
      active: 7,
      claims: 8,
      lines: 10,
      submitted: 1095,
      allowed: 610,
      paid: 520,
      pending: 2,
      denialRate: 16.7,
      diabetes: 4,
      medicationEvents: 8,
      medicated: 5,
      multiple: 2,
      switchRate: 40,
      practices: 3,
      sources: 3,
    },
  );
  const pending = bundle.claims360.rows.filter((r) => r.outcome === "pending");
  assert.equal(pending.length, 2);
  assert.ok(
    pending.every((r) => r.allowed_amount === null && r.paid_amount === null),
  );
  assert.ok(
    bundle.claims360.checks.some(
      (c) => c.id === "REF-002" && !c.passed && !c.blocking,
    ),
  );
  assert.ok(
    bundle.claims360.rows
      .filter((r) => r.coverage_exception)
      .every((r) => r.outcome === "denied"),
  ); // supplied fixture outcome, not inferred by coverage logic
  assert.equal(bundle.member360.published, false);
  assert.equal(published.member360.published, true);
});
test("source coverage exceptions never synthesize denial decisions", async () => {
  const input = structuredClone(files);
  const coverage = input.find((f) => f.name === "coverage.json");
  coverage.rows.forEach((r) => {
    r.end_date = "2026-01-31";
    r.start_date = "2026-01-01";
  });
  const result = await build(input);
  assert.ok(
    result.bundle.claims360.rows.some(
      (r) => r.coverage_exception && r.outcome === "approved",
    ),
  );
  assert.equal(
    result.bundle.claims360.rows.filter((r) => r.outcome === "denied").length,
    1,
  );
});
test("privacy allowlists, shared joins and recomputed publication gates exclude identifiers and edits", () => {
  const encoded = JSON.stringify({
    members: bundle.member360.rows,
    claims: bundle.claims360.rows,
    lines: bundle.claims360.lines,
  });
  for (const identifier of [
    "Sarah",
    "PAT-1001",
    "MEM-001",
    "CLM-001",
    "RX-001",
    "sarah@example",
    "HCP-",
    "COV-",
  ])
    assert.ok(!encoded.includes(identifier), identifier);
  assert.ok(
    bundle.claims360.rows.every((claim) =>
      bundle.member360.rows.some(
        (member) => member.member_token === claim.member_token,
      ),
    ),
  );
  for (const mutate of [
    (b) => (b.claims360.rows[0].patient_id = "PAT-1001"),
    (b) => (b.claims360.rows[0].paid_amount = -1),
    (b) => b.claims360.rows.pop(),
    (b) => (b.claims360.lines[0].submitted_amount += 1),
    (b) => (b.claims360.rows[0].member_token = "MTK-999999"),
  ]) {
    const bad = structuredClone(bundle);
    mutate(bad);
    assert.equal(domain.canPublishProduct(bad, "claims360"), false);
    assert.throws(() => domain.publishProduct(bad, "claims360"));
  }
  const bad = structuredClone(bundle);
  bad.member360.rows[0].medication_events[0].phone = "secret";
  assert.equal(domain.canPublishProduct(bad, "member360"), false);
});
test("domain privacy evidence agrees with actual projections and never reaches the agent snapshot", () => {
  assert.ok(bundle.privacyEvidence.length > 100);
  const month = bundle.privacyEvidence.find(
    (f) =>
      f.entity === "Claim" &&
      f.record === "CLM-001" &&
      f.field === "service_date",
  );
  assert.equal(month.treatment, "generalize");
  assert.equal(month.after, "2026-06");
  const paid = bundle.privacyEvidence.find(
    (f) =>
      f.entity === "Adjudication" &&
      f.record === "CLM-001" &&
      f.field === "paid_amount",
  );
  assert.equal(paid.after, 100);
  assert.equal(paid.treatment, "retain");
  const key = bundle.privacyEvidence.find(
    (f) => f.entity === "Member" && f.before === "MEM-001",
  );
  assert.equal(key.treatment, "replace");
  assert.ok(
    bundle.member360.rows.some((row) => row.member_token === key.after),
  );
  const safe = agent.productSnapshotForAgent(published);
  assert.ok(!("privacyEvidence" in safe));
  assert.ok(!JSON.stringify(safe).includes("MEM-001"));
  const candidates = agent.productSnapshotForAgent(bundle);
  assert.equal(candidates.member360.rows.length, 0);
  assert.equal(candidates.claims360.rows.length, 0);
});
test("missing dependencies and incomplete privacy cannot publish, independently of UI", async () => {
  const input = files.filter((f) => f.connectorId !== "membership");
  const result = await build(input);
  assert.equal(domain.canPublishProduct(result.bundle, "member360"), false);
  assert.equal(domain.canPublishProduct(result.bundle, "claims360"), false);
  const noLines = await build(
    files.filter((f) => f.name !== "claim_lines.csv"),
  );
  assert.equal(domain.canPublishProduct(noLines.bundle, "member360"), true);
  assert.equal(domain.canPublishProduct(noLines.bundle, "claims360"), false);
  assert.equal(noLines.bundle.member360.rows[0].claim_count, null);
  const skipped = await build(files, silver, { ...options, deidentify: false });
  assert.equal(skipped.bundle.claims360.rows.length, 0);
  assert.equal(domain.canPublishProduct(skipped.bundle, "claims360"), false);
  assert.equal(
    skipped.privacy.stages.find((s) => s.id === "tokenize").status,
    "blocked",
  );
});
test("invalid reference rows and conflicting reference keys are excluded with evidence", async () => {
  const input = structuredClone(files);
  input.find((f) => f.name === "coverage.json").rows[0].start_date =
    "2026-02-30";
  input
    .find((f) => f.name === "providers.csv")
    .rows.push({ provider_id: "PRV-01", practice: "Contradictory practice" });
  const result = await build(input);
  assert.ok(
    result.canonical.issues.filter((i) => i.disposition === "quarantined")
      .length >= 3,
  );
  assert.equal(
    result.canonical.tables.Provider.some((p) => p.provider_id === "PRV-01"),
    false,
  );
  assert.equal(domain.canPublishProduct(result.bundle, "claims360"), false);
});
test("financial payload conflicts participate in native-key deduplication", async () => {
  const input = structuredClone(files);
  const claim = input.find((f) => f.name === "claims_synthetic.csv");
  claim.rows.at(-1).paid_amount = "1.00";
  const result = await service.processSilver(input);
  assert.equal(
    result.quarantine.filter((q) => q.row.sourceRecordId === "CLM-009").length,
    2,
  );
  assert.equal(result.duplicateCount, 0);
});
test("reject and undo affect golden persons and linked events without inventing membership", async () => {
  const rejected = decide(initial, "rejected");
  const result = await build(files, rejected);
  assert.equal(rejected.records.length, 9);
  assert.equal(result.bundle.member360.rows.length, 8);
  assert.equal(
    result.bundle.member360.rows.reduce(
      (n, r) => n + r.medication_events.length,
      0,
    ),
    7,
  );
  const undo = decide(rejected, null);
  assert.equal(undo.records.length, 9);
  assert.equal(service.canPublishSilver(undo), false);
  const approved = decide(undo, "approved");
  assert.deepEqual(approved.records, silver.records);
});
test("ordinary demographic correction does not encode a DOB in the mastered identity key", async () => {
  const input = structuredClone(files);
  for (const f of input)
    if (registry.isClinicalDataset(f))
      for (const r of f.rows)
        if (r.patient_id === "PAT-1001") {
          if ("Birth_Date__c" in r) r.Birth_Date__c = "1975-05-12";
          if ("dob" in r) r.dob = "1975-05-12";
        }
  const result = await service.processSilver(input);
  assert.equal(
    result.baseRecords.find((r) => r.patientId === "PAT-1001").id,
    initial.baseRecords.find((r) => r.patientId === "PAT-1001").id,
  );
  assert.ok(
    !initial.baseRecords
      .find((r) => r.patientId === "PAT-1001")
      .id.includes("1974"),
  );
});
test("declared snapshot dates gate future facts even if the source date is otherwise valid", async () => {
  const changed = structuredClone(silver);
  const claim = changed.retainedRows.find(
    (r) => r.sourceRecordId === "CLM-001",
  );
  claim.fields.service_date = "2026-12-05";
  const d = domain.buildDomainSilver(files, changed);
  const priv = await service.processPrivacy(changed.records, options, asOf);
  const result = domain.buildProducts(files, changed, d, priv);
  assert.equal(domain.canPublishProduct(result, "claims360"), false);
  assert.ok(
    result.claims360.checks.some((c) => c.id === "ASOF-001" && !c.passed),
  );
});
test("connection order cannot change normalized data or domain projections", async () => {
  const reversed = decide(
    await service.processSilver([...files].reverse()),
    "approved",
  );
  const result = await build([...files].reverse(), reversed);
  assert.deepEqual(result.bundle.member360.rows, bundle.member360.rows);
  assert.deepEqual(result.bundle.claims360.rows, bundle.claims360.rows);
  assert.deepEqual(result.canonical.tables.Person, canonical.tables.Person);
});
test("ontology exports are machine readable and retrieval uses actual concepts and knowledge entries", () => {
  const jsonld = registry.ontologyJsonLd();
  assert.ok(jsonld["@graph"].some((node) => node["@id"] === "demo:Person"));
  assert.ok(
    jsonld["@graph"].some(
      (node) => node.domain === "demo:Member" && node.range === "demo:Coverage",
    ),
  );
  const query = agent.retrieveKnowledge("Explain beneficiary enrollment");
  assert.ok(query.concepts.includes("Member"));
  assert.ok(
    agent
      .retrieveKnowledge("beneficiary")
      .expandedConcepts.includes("Coverage"),
  );
  assert.ok(
    query.hits.some(
      (hit) => hit.id === "concept:Coverage" || hit.id === "concept:Member",
    ),
  );
  assert.ok(
    query.hits.every((hit) =>
      registry.KNOWLEDGE.some(
        (entry) => entry.id === hit.id && entry.text === hit.text,
      ),
    ),
  );
  assert.deepEqual(
    agent.retrieveKnowledge("volcano astronomy weather").hits,
    [],
  );
});
test("retrieval answers cite evidence and numerical questions use published tools only", async () => {
  const explanation = await agent.answerQuestion(
    "Explain the Silver golden record",
    { products: null, impact: null },
  );
  assert.equal(explanation.kind, "explanation");
  assert.ok(explanation.trace.retrieval.length);
  assert.equal(explanation.trace.tool, null);
  const blocked = await agent.answerQuestion("How much was paid?", {
    products: bundle,
    impact: null,
  });
  assert.equal(blocked.provenance, "workflow");
  assert.match(blocked.text, /Publish Claims/);
  const amounts = await agent.answerQuestion(
    "What are submitted, allowed and paid amounts?",
    { products: published, impact: null },
  );
  assert.equal(amounts.provenance, "published");
  assert.equal(amounts.trace.tool, "aggregate_claims360");
  assert.ok(amounts.rows.some((row) => row.Value === "$520.00"));
  assert.ok(amounts.trace.retrieval.length);
  const active = await agent.answerQuestion(
    "How many members have active coverage?",
    { products: published, impact: null },
  );
  assert.equal(active.metrics[0].value, "7");
  const follow = await agent.answerQuestion("What about diabetes?", {
    products: published,
    impact: null,
    previous: active,
  });
  assert.equal(follow.metrics[0].value, "4");
  const ambiguous = await agent.answerQuestion("What is diabetes spend?", {
    products: published,
    impact: null,
  });
  assert.equal(ambiguous.kind, "clarification");
  const cohort = await agent.answerQuestion(
    "What was paid for members with diabetes?",
    { products: published, impact: null },
  );
  assert.match(cohort.text, /member condition/);
  assert.match(cohort.text, /\$370.00/);
  assert.equal(
    (
      await agent.answerQuestion("Show Sarah PAT-1001", {
        products: published,
        impact: null,
      })
    ).kind,
    "blocked",
  );
  assert.equal(
    (
      await agent.answerQuestion("Predict weather tomorrow", {
        products: published,
        impact: null,
      })
    ).kind,
    "unsupported",
  );
  assert.equal(
    (
      await agent.answerQuestion("Show paid claims in the last six months", {
        products: published,
        impact: null,
      })
    ).kind,
    "clarification",
  );
});
test("what-if scenarios reexecute the builders and preserve live products", async () => {
  const before = structuredClone({ files, silver, privacy, published });
  const merge = await impacts.previewProductImpact(
    files,
    silver,
    privacy,
    published,
    { kind: "reverse-merge" },
  );
  assert.equal(merge.projected.values.persons, 9);
  assert.equal(merge.projected.values.members, 8);
  assert.equal(merge.projected.values.medicationEvents, 7);
  assert.deepEqual(
    merge.stages.map((s) => s.affected),
    [false, false, true, true, true],
  );
  const reporting = await impacts.previewProductImpact(
    files,
    silver,
    privacy,
    published,
    { kind: "finalized-only" },
  );
  assert.equal(reporting.projected.values.claims, 6);
  assert.equal(reporting.projected.values.submitted, 840);
  assert.equal(reporting.projected.values.paid, 520);
  assert.equal(reporting.projected.values.members, 8);
  assert.deepEqual(
    reporting.stages.map((s) => s.affected),
    [false, false, false, true, true],
  );
  const noMembers = await impacts.previewProductImpact(
    files,
    silver,
    privacy,
    published,
    { kind: "remove-source", connectorId: "membership" },
  );
  assert.equal(noMembers.projected.values.members, null);
  assert.ok(noMembers.blocked.length);
  const diagnosis = await impacts.previewProductImpact(
    files,
    silver,
    privacy,
    published,
    { kind: "diagnosis" },
  );
  assert.equal(diagnosis.projected.values.diabetes, 3);
  assert.equal(diagnosis.changes.length, 4);
  const rx = await impacts.previewProductImpact(
    files,
    silver,
    privacy,
    published,
    { kind: "medication" },
  );
  assert.equal(rx.projected.values.medicationEvents, 8);
  assert.equal(rx.projected.values.switchRate, 20);
  const finalizedBundle = domain.buildProducts(
    files,
    silver,
    canonical,
    privacy,
    true,
  );
  assert.deepEqual(finalizedBundle.member360.rows, bundle.member360.rows);
  assert.deepEqual(
    finalizedBundle.claims360.rows.map((row) => row.claim_token),
    [
      "CTK-000001",
      "CTK-000002",
      "CTK-000003",
      "CTK-000004",
      "CTK-000005",
      "CTK-000006",
    ],
  );
  assert.deepEqual({ files, silver, privacy, published }, before);
  const answer = await agent.answerQuestion("Explain the selected impact", {
    products: published,
    impact: aggregateImpact(merge),
  });
  assert.equal(answer.provenance, "projected");
  assert.equal(answer.scenarioId, merge.id);
  const stale = await agent.answerQuestion("Why did that change?", {
    products: published,
    impact: aggregateImpact(reporting),
    previous: answer,
  });
  assert.equal(stale.kind, "clarification");
});

test("short follow-ups retrieve measure evidence and unsupported filters are explicit", async () => {
  const first = await agent.answerQuestion(
    "How many members have active coverage?",
    { products: published, impact: null },
  );
  const again = await agent.answerQuestion("again", {
    products: published,
    impact: null,
    previous: first,
  });
  assert.ok(again.trace.retrieval.length);
  assert.equal(again.metrics[0].value, "7");
  const unsupported = await agent.answerQuestion(
    "What was paid for Northside Practice?",
    { products: published, impact: null },
  );
  assert.equal(unsupported.kind, "clarification");
});

test("every agent response records ontology, RAG context and synthesis with actual guardrail outcomes", async () => {
  const guard = (answer, id) =>
    answer.trace.guardrails.find((check) => check.id === id);
  const queries = [
    ["Explain member coverage", { products: null, impact: null }],
    [
      "How many members have active coverage?",
      { products: published, impact: null },
    ],
    ["volcano astronomy weather", { products: published, impact: null }],
    ["What is diabetes spend?", { products: published, impact: null }],
    ["Show Sarah PAT-1001", { products: published, impact: null }],
    ["How much was paid?", { products: null, impact: null }],
    ["Why did the KPIs change?", { products: published, impact: null }],
    ["How many members?", { products: bundle, impact: null }],
  ];
  const answers = [];
  for (const [question, context] of queries) {
    const answer = await agent.answerQuestion(question, context);
    answers.push(answer);
    assert.deepEqual(
      answer.trace.stages.map((step) => step.id),
      ["ontology", "rag", "synthesis"],
      question,
    );
    assert.equal(answer.trace.guardrails.length, 6, question);
    assert.equal(
      new Set(answer.trace.guardrails.map((check) => check.id)).size,
      6,
      question,
    );
    assert.equal(answer.trace.synthesis.mode, "simulated", question);
    assert.equal(typeof answer.followUpQuestion, "string", question);
    assert.equal(
      (answer.followUpQuestion.match(/\?/g) || []).length,
      1,
      question,
    );
    assert.notEqual(
      answer.followUpQuestion.toLowerCase(),
      question.toLowerCase(),
    );
    assert.match(
      answer.trace.synthesis.outcome,
      /No live LLM was called/,
      question,
    );
    assert.equal(
      answer.trace.stages[1].status,
      answer.trace.retrieval.length ? "completed" : "no-match",
      question,
    );
    assert.ok(
      answer.trace.guardrails.every((check) => check.detail && check.label),
      question,
    );
  }
  const [
    knowledge,
    calculated,
    unknown,
    ambiguous,
    privateQuestion,
    unpublished,
    noPreview,
  ] = answers;
  assert.ok(
    knowledge.trace.ontologyEntries.some(
      (e) => e.id === "Member" && e.matchedDirectly,
    ),
  );
  assert.ok(
    knowledge.trace.relationships.some(
      (edge) => edge.from === "Member" || edge.to === "Member",
    ),
  );
  assert.equal(knowledge.trace.ontologyVersion, registry.VERSIONS.ontology);
  const memberConcept = knowledge.trace.ontologyEntries.find(
    (entry) => entry.id === "Member",
  );
  const definedMember = registry.ENTITIES.find(
    (entry) => entry.id === "Member",
  );
  assert.equal(memberConcept.description, definedMember.description);
  assert.deepEqual(memberConcept.ruleIds, definedMember.ruleIds);
  assert.ok(
    knowledge.trace.relationships.every(
      (edge) =>
        knowledge.trace.concepts.includes(edge.from) ||
        knowledge.trace.concepts.includes(edge.to),
    ),
  );
  assert.equal(knowledge.trace.synthesis.usedContext, true);
  assert.equal(knowledge.trace.synthesis.usedTool, false);
  assert.equal(guard(knowledge, "publication").status, "not-required");
  assert.equal(guard(calculated, "publication").status, "passed");
  assert.equal(guard(calculated, "availability").status, "passed");
  assert.equal(calculated.trace.tool, "aggregate_member360");
  assert.deepEqual(calculated.trace.productSnapshots, [published.id]);
  assert.equal(unknown.trace.stages[0].status, "no-match");
  assert.equal(unknown.trace.stages[1].status, "no-match");
  assert.equal(unknown.trace.stages[2].status, "blocked");
  assert.equal(guard(unknown, "grounding").status, "blocked");
  assert.equal(guard(ambiguous, "supported-question").status, "clarification");
  assert.equal(ambiguous.trace.tool, null);
  assert.equal(guard(privateQuestion, "aggregate-access").status, "blocked");
  assert.equal(guard(privateQuestion, "publication").status, "not-required");
  assert.equal(privateQuestion.trace.tool, null);
  assert.equal(guard(unpublished, "publication").status, "blocked");
  assert.equal(unpublished.trace.stages[2].status, "limited");
  assert.equal(unpublished.trace.tool, null);
  assert.equal(guard(noPreview, "projection").status, "blocked");
});

test("agent traces preserve follow-up lookup, unavailable aggregates, cross-product gates and projected scope", async () => {
  const context = { products: published, impact: null };
  const active = await agent.answerQuestion(
    "How many members have active coverage?",
    context,
  );
  const again = await agent.answerQuestion("again", {
    ...context,
    previous: active,
  });
  assert.notEqual(again.trace.retrievalQuery, "again");
  assert.ok(again.trace.retrieval.length);
  assert.equal(again.trace.tool, "aggregate_member360");
  const claimsOnly = {
    ...published,
    member360: { ...published.member360, published: false },
  };
  const crossProduct = await agent.answerQuestion(
    "What was paid for members with diabetes?",
    { products: claimsOnly, impact: null },
  );
  assert.equal(crossProduct.trace.tool, null);
  assert.equal(
    crossProduct.trace.guardrails.find((c) => c.id === "publication").status,
    "blocked",
  );
  const unavailable = structuredClone(published);
  unavailable.availableDatasets = unavailable.availableDatasets.filter(
    (kind) => kind !== "pharmacy",
  );
  const missing = await agent.answerQuestion("Show therapy switch proxy", {
    products: unavailable,
    impact: null,
  });
  assert.equal(
    missing.trace.guardrails.find((c) => c.id === "availability").status,
    "blocked",
  );
  assert.equal(missing.trace.tool, "aggregate_member360");
  assert.equal(missing.trace.stages[2].status, "limited");
  const impact = aggregateImpact(
    await impacts.previewProductImpact(files, silver, privacy, published, {
      kind: "medication",
    }),
  );
  const projected = await agent.answerQuestion(
    "Show projected therapy switch proxy",
    { products: published, impact },
  );
  assert.equal(projected.provenance, "projected");
  assert.equal(projected.trace.tool, "read_projected_aggregates");
  assert.deepEqual(projected.trace.productSnapshots, [impact.id]);
  assert.equal(
    projected.trace.guardrails.find((c) => c.id === "projection").status,
    "passed",
  );
  const stale = await agent.answerQuestion("again", {
    products: published,
    impact: { ...impact, id: "different-preview" },
    previous: projected,
  });
  assert.equal(
    stale.trace.guardrails.find((c) => c.id === "projection").status,
    "blocked",
  );
  assert.equal(stale.trace.tool, null);
});

test("unpublished data questions request publication with no placeholder results, including explain-prefixed and projected requests", async () => {
  const unpublished = structuredClone(bundle);
  // Guarding publication must not read candidate records, even when they contain data.
  for (const product of [unpublished.member360, unpublished.claims360]) {
    Object.defineProperty(product, "rows", {
      get() {
        throw new Error("Unpublished records were accessed");
      },
    });
  }
  const questions = [
    ["How many members have active coverage?", ["member360"]],
    ["How much was paid?", ["claims360"]],
    ["Explain our current claim totals", ["claims360"]],
    ["Explain our current diabetes results", ["member360"]],
    ["What was paid for members with diabetes?", ["member360", "claims360"]],
    ["What was paid for Northside Practice?", ["claims360"]],
    ["Show the therapy switching rate", ["member360"]],
    ["Show Gold data", ["member360", "claims360"]],
    ["Why did the KPIs change?", ["member360", "claims360"]],
    ["How many patient golden records?", ["member360", "claims360"]],
    ["Show projected diabetes counts", ["member360"]],
  ];
  for (const products of [null, unpublished])
    for (const [question, required] of questions) {
      const answer = await agent.answerQuestion(question, {
        products,
        impact: null,
      });
      assert.match(answer.text, /^Publish .*Gold → Data products/, question);
      assert.deepEqual(answer.publicationRequired.products, required, question);
      assert.equal(answer.metrics, undefined, question);
      assert.equal(answer.rows, undefined, question);
      assert.equal(answer.chart, undefined, question);
      assert.equal(answer.trace.tool, null, question);
      assert.equal(
        answer.trace.guardrails.find((c) => c.id === "publication").status,
        "blocked",
        question,
      );
      assert.equal(answer.trace.stages.length, 3, question);
      assert.equal(answer.trace.stages[2].status, "limited", question);
      assert.equal(answer.provenance, "workflow", question);
    }
  const explanation = await agent.answerQuestion(
    "Explain the Member 360 ontology",
    { products: unpublished, impact: null },
  );
  assert.equal(explanation.intent, "workflow");
  assert.equal(explanation.publicationRequired, undefined);
  assert.equal(explanation.trace.tool, null);
});

test("independent publication requests the missing product and published data returns actual calculated answers", async () => {
  const claimsOnly = {
    ...published,
    member360: { ...published.member360, published: false },
  };
  const membersOnly = {
    ...published,
    claims360: { ...published.claims360, published: false },
  };
  const noMembers = await agent.answerQuestion("How many members?", {
    products: claimsOnly,
    impact: null,
  });
  assert.deepEqual(noMembers.publicationRequired.products, ["member360"]);
  const noClaims = await agent.answerQuestion("How much was paid?", {
    products: membersOnly,
    impact: null,
  });
  assert.deepEqual(noClaims.publicationRequired.products, ["claims360"]);
  const cross = await agent.answerQuestion(
    "What was paid for members with diabetes?",
    { products: claimsOnly, impact: null },
  );
  assert.deepEqual(cross.publicationRequired.products, ["member360"]);
  const amount = await agent.answerQuestion(
    "Explain our current claim totals",
    { products: claimsOnly, impact: null },
  );
  assert.equal(amount.publicationRequired, undefined);
  assert.equal(amount.provenance, "published");
  assert.equal(amount.metrics[0].value, "8");
  const active = await agent.answerQuestion(
    "How many members have active coverage?",
    { products: membersOnly, impact: null },
  );
  assert.equal(active.metrics[0].value, "7");
});

test("combined publication publishes both products in one update and rejects either blocking product without partial publication", async () => {
  const before = structuredClone(bundle);
  assert.equal(domain.canPublishBothProducts(null), false);
  assert.equal(domain.canPublishBothProducts(bundle), true);
  const together = domain.publishBothProducts(bundle);
  assert.equal(together.member360.published, true);
  assert.equal(together.claims360.published, true);
  assert.equal(together.id, bundle.id);
  assert.deepEqual(bundle, before);
  for (const id of ["member360", "claims360"]) {
    const invalid = structuredClone(bundle);
    invalid[id].checks.push({
      id: "forced-block",
      label: "Required business check",
      checked: 1,
      issues: 1,
      blocking: true,
      passed: false,
      detail: "Blocking condition",
    });
    const snapshot = structuredClone(invalid);
    assert.equal(domain.canPublishBothProducts(invalid), false);
    assert.throws(
      () => domain.publishBothProducts(invalid),
      /both pass validation/,
    );
    assert.deepEqual(invalid, snapshot);
    assert.equal(invalid.member360.published, false);
    assert.equal(invalid.claims360.published, false);
  }
  const edited = structuredClone(bundle);
  edited.claims360.rows[0].paid_amount = 999999;
  assert.equal(domain.canPublishBothProducts(edited), false);
  assert.throws(
    () => domain.publishBothProducts(edited),
    /both pass validation/,
  );
  const noLines = await build(
    files.filter((f) => f.name !== "claim_lines.csv"),
  );
  assert.equal(domain.canPublishProduct(noLines.bundle, "member360"), true);
  assert.equal(domain.canPublishBothProducts(noLines.bundle), false);
  assert.throws(
    () => domain.publishBothProducts(noLines.bundle),
    /both pass validation/,
  );
  const partial = domain.publishProduct(bundle, "claims360");
  const completed = domain.publishBothProducts(partial);
  assert.equal(partial.member360.published, false);
  assert.equal(partial.claims360.published, true);
  assert.equal(completed.member360.published, true);
  assert.equal(completed.claims360.published, true);
  assert.equal(completed.claims360.rows, partial.claims360.rows);
  const safe = agent.productSnapshotForAgent(together);
  const active = await agent.answerQuestion(
    "How many members have active coverage?",
    { products: safe, impact: null },
  );
  const paid = await agent.answerQuestion("How much was paid?", {
    products: safe,
    impact: null,
  });
  assert.equal(active.metrics[0].value, "7");
  assert.equal(paid.metrics[0].value, "$520.00");
});
