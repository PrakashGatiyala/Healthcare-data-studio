import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";
const { outputText } = ts.transpileModule(
  await readFile(
    new URL("../src/services/mockService.ts", import.meta.url),
    "utf8",
  ),
  {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
    },
  },
);
const service = await import(
  `data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`
);
const files = await Promise.all(
  service.CONNECTORS.map(async ({ id, source, extracts }) => {
    const name = extracts[0];
    const text = await readFile(
      new URL(`../public/sample-data/${name}`, import.meta.url),
      "utf8",
    );
    return {
      id,
      connectorId: id,
      source,
      name,
      size: text.length,
      rows: service.parseDataset(text, name),
    };
  }),
);
const options = { identify: true, deidentify: true, tokenize: true };
const asOf = new Date("2026-12-08T10:00:00Z");
const initial = await service.processSilver(files);
const decide = (base, decision) =>
  service.applyReviews({
    ...base,
    reviews: base.reviews.map((row) => ({ ...row, decision })),
  });
const silver = decide(initial, "approved");
const gold = await service.processPrivacy(silver.records, options, asOf);
const snapshots = structuredClone({ files, silver, gold });
const preview = (scenario) =>
  service.previewImpact(files, silver, gold, scenario);
const merge = await preview({ kind: "reverse-merge" });
const medication = await preview({ kind: "medication" });
const diagnosis = await preview({ kind: "diagnosis" });
const agentImpact = ({
  id,
  title,
  baseline,
  projected,
  comparisons,
  blockedReason,
}) => ({ id, title, baseline, projected, comparisons, blockedReason });

test("merge reversal recalculates 8→9 masters and 40.0→33.3 proxy without changing publications", () => {
  assert.equal(merge.baseline.values.patients, 8);
  assert.equal(merge.projected.values.patients, 9);
  assert.equal(
    service.formatKpi("switchRate", merge.baseline.values.switchRate),
    "40.0%",
  );
  assert.equal(
    service.formatKpi("switchRate", merge.projected.values.switchRate),
    "33.3%",
  );
  assert.deepEqual(
    merge.stages.map((row) => row.affected),
    [false, false, true, true, true],
  );
  assert.equal(
    merge.comparisons.find((row) => row.id === "practices").status,
    "affected",
  );
  assert.equal(merge.processedAt, gold.processedAt);
  assert.deepEqual({ files, silver, gold }, snapshots);
});
test("medication correction produces 20% proxy and diagnosis correction includes duplicate raw rows", () => {
  assert.equal(medication.projected.values.switchRate, 20);
  assert.equal(medication.projected.values.multiple, 1);
  assert.equal(medication.projected.values.medicated, 5);
  assert.equal(
    medication.comparisons.find((row) => row.id === "diabetes").status,
    "unaffected",
  );
  assert.equal(
    service.formatKpiDelta(
      "switchRate",
      medication.comparisons.find((row) => row.id === "switchRate").delta,
    ),
    "-20.0 pp",
  );
  assert.equal(diagnosis.changes.length, 4);
  assert.equal(
    diagnosis.projected.values.diabetes,
    diagnosis.baseline.values.diabetes - 1,
  );
  assert.equal(diagnosis.projected.values.patients, 8);
  assert.match(
    diagnosis.stages[2].detail,
    /26 input − 1 quarantined − 1 duplicate = 24 retained/,
  );
});
test("source removal preserves applicable decisions and uses the real source subset", async () => {
  const impact = await preview({
    kind: "remove-source",
    connectorId: "salesforce",
  });
  assert.ok(impact.projected);
  assert.equal(impact.projected.values.patients, 7);
  assert.equal(impact.projected.values.sources, 2);
  assert.equal(impact.stages[1].after, 18);
  assert.match(impact.stages[2].detail, /0 pending reviews/);
  const pharmacy = await preview({ kind: "remove-source", connectorId: "sap" });
  assert.equal(pharmacy.projected.values.patients, 8);
  assert.equal(pharmacy.projected.values.medicated, 0);
  assert.equal(pharmacy.projected.values.switchRate, null);
  assert.equal(service.formatKpi("switchRate", null), "N/A");
});
test("rejected merge reverses to approval; connector ordering cannot affect previews", async () => {
  const rejected = decide(initial, "rejected");
  const rejectedGold = await service.processPrivacy(
    rejected.records,
    options,
    asOf,
  );
  const approved = await service.previewImpact(files, rejected, rejectedGold, {
    kind: "reverse-merge",
  });
  assert.equal(approved.baseline.values.patients, 9);
  assert.equal(approved.projected.values.patients, 8);
  assert.equal(approved.projected.values.switchRate, 40);
  const reordered = await service.previewImpact(
    [...files].reverse(),
    silver,
    gold,
    { kind: "medication" },
  );
  assert.deepEqual(reordered.projected, medication.projected);
});
test("partial-source availability and empty projected data are handled without fabricated KPIs", async () => {
  const partial = files.filter((file) => file.source === "EHR");
  const result = await service.processSilver(partial);
  const privacy = await service.processPrivacy(result.records, options, asOf);
  assert.match(
    service.impactUnavailable({ kind: "medication" }, partial, result),
    /absent/,
  );
  assert.match(
    service.impactUnavailable({ kind: "reverse-merge" }, partial, result),
    /No resolved/,
  );
  assert.match(
    service.impactUnavailable(
      { kind: "remove-source", connectorId: "sap" },
      partial,
      result,
    ),
    /no checked data/,
  );
  const empty = await service.previewImpact(partial, result, privacy, {
    kind: "remove-source",
    connectorId: "salesforce",
  });
  assert.equal(empty.projected, null);
  assert.match(empty.blockedReason, /blocking/);
  assert.ok(empty.comparisons.every((row) => row.status === "blocked"));
});
test("new identity reviews after a source change block projected Gold", async () => {
  const changed = structuredClone(files);
  changed.find((file) => file.source === "EHR").rows[1].Full_Name__c =
    "Completely Different";
  changed
    .find((file) => file.source === "Pharmacy")
    .rows.push({
      rx_id: "RX-TEST",
      patient_id: "PAT-8888",
      patient_name: "Marcus Chen",
      medication: "Test",
      dispense_date: "2026-01-01",
      dob: "1988-09-03",
    });
  const base = decide(await service.processSilver(changed), "approved");
  const privacy = await service.processPrivacy(base.records, options, asOf);
  const impact = await service.previewImpact(changed, base, privacy, {
    kind: "remove-source",
    connectorId: "salesforce",
  });
  assert.equal(impact.projected, null);
  assert.match(impact.blockedReason, /unresolved/);
  assert.match(impact.stages[2].detail, /1 pending reviews/);
});
test("shared metrics agree with chat and workflow answers work before Gold", async () => {
  const answer = await service.runAnalytics(
    "How many patients are in Gold?",
    gold.records,
  );
  assert.equal(answer.metrics[0].value, "8");
  assert.equal(answer.provenance, "published");
  assert.equal(
    (
      await service.runAnalytics(
        "Show the therapy-switch demo proxy",
        gold.records,
      )
    ).metrics[2].value,
    "40.0%",
  );
  for (const question of [
    "How do connector checks work?",
    "Explain Silver deduplication",
    "How does Gold privacy work?",
    "Explain lineage",
  ]) {
    const response = await service.runAnalytics(question, [], {
      published: false,
    });
    assert.equal(response.kind, "explanation");
    assert.equal(response.provenance, "workflow");
  }
  assert.match(
    (await service.runAnalytics("How many patients?", [], { published: false }))
      .text,
    /Publish Gold/,
  );
});
test("follow-ups preserve aggregate projection context and can explicitly return to Gold", async () => {
  const impact = agentImpact(merge);
  const context = {
    published: true,
    impact,
    previousIntent: "impact",
    previousProvenance: "projected",
    previousScenarioId: merge.id,
  };
  const why = await service.runAnalytics(
    "Why did that change?",
    gold.records,
    context,
  );
  assert.equal(why.provenance, "projected");
  assert.equal(why.scenarioId, merge.id);
  const breakdown = await service.runAnalytics(
    "Break that down by diagnosis",
    gold.records,
    context,
  );
  assert.equal(breakdown.intent, "cohort");
  assert.equal(breakdown.provenance, "projected");
  assert.equal(
    (
      await service.runAnalytics(
        "How many published Gold patients?",
        gold.records,
        context,
      )
    ).metrics[0].value,
    "8",
  );
  assert.equal(
    (
      await service.runAnalytics("What about diabetes?", gold.records, {
        published: true,
        previousIntent: "overview",
      })
    ).intent,
    "diabetes",
  );
  assert.equal(
    (
      await service.runAnalytics("Break that down", gold.records, {
        published: true,
        previousIntent: "overview",
      })
    ).kind,
    "clarification",
  );
  assert.equal(
    (
      await service.runAnalytics("Break that down by diagnosis", gold.records, {
        ...context,
        impact: agentImpact(medication),
      })
    ).kind,
    "clarification",
  );
  assert.equal(
    (
      await service.runAnalytics(
        "Identify Sarah PAT-1001",
        gold.records,
        context,
      )
    ).kind,
    "blocked",
  );
  assert.equal(
    (await service.runAnalytics("What is tomorrow's weather?", gold.records))
      .kind,
    "unsupported",
  );
  const projectedGold = await service.runAnalytics(
    "How many projected Gold patients?",
    gold.records,
    context,
  );
  assert.equal(projectedGold.provenance, "projected");
  assert.equal(projectedGold.metrics[0].value, "9");
  assert.equal(
    (
      await service.runAnalytics("What about that?", gold.records, {
        published: true,
        previousIntent: "overview",
      })
    ).kind,
    "clarification",
  );
  const staleWhy = await service.runAnalytics(
    "Why did that change?",
    gold.records,
    { ...context, impact: agentImpact(medication) },
  );
  assert.equal(staleWhy.kind, "clarification");
  assert.equal(
    (
      await service.runAnalytics("Explain the selected impact", gold.records, {
        ...context,
        impact: agentImpact(medication),
      })
    ).scenarioId,
    medication.id,
  );
  assert.ok(!JSON.stringify(why).includes("PAT-1001"));
});
