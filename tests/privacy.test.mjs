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
const allSteps = { identify: true, deidentify: true, tokenize: true };
const asOf = new Date("2026-12-08T10:00:00.000Z");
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
const silver = await service.processSilver(files);
const decide = (decision) =>
  service.applyReviews({
    ...silver,
    reviews: silver.reviews.map((row) => ({ ...row, decision })),
  });
const masters = decide("approved").records;
const originalMasters = structuredClone(masters);
const gold = await service.processPrivacy(masters, allSteps, asOf);
const sarah = gold.inputSnapshots.find((row) => row.patientId === "PAT-1001");
const mapping = gold.tokenMappings.find((row) => row.masterId === sarah.id);
const output = gold.records.find((row) => row.patient_token === mapping.token);

function scalarCount(value) {
  if (Array.isArray(value))
    return value.reduce((sum, item) => sum + scalarCount(item), 0);
  if (value && typeof value === "object")
    return Object.values(value).reduce(
      (sum, item) => sum + scalarCount(item),
      0,
    );
  return value === null ||
    value === undefined ||
    (typeof value === "string" && !value.trim())
    ? 0
    : 1;
}
function sampleMaster(overrides = {}) {
  return {
    id: "HCP-A",
    patientId: "A",
    patientIds: ["A"],
    name: "Sample Person",
    dob: "1974-05-12",
    phone: "",
    email: "",
    diagnosis: [],
    practices: [],
    medications: [],
    claims: [],
    events: [],
    sources: ["EHR"],
    sourceRecords: [],
    canonicalRowIds: [],
    confidence: 0,
    ...overrides,
  };
}

test("full-master classification includes aliases, nested IDs, dates and provenance", () => {
  assert.equal(gold.processedAt, asOf.toISOString());
  assert.equal(gold.findings.length, scalarCount(gold.inputSnapshots));
  const findings = gold.findings.filter((row) => row.masterId === sarah.id);
  for (const path of [
    "id",
    "patientId",
    "name",
    "dob",
    "phone",
    "email",
    "patientIds[1]",
    "claims[1].id",
    "events[2].id",
    "events[0].provenance[0]",
    "sourceRecords[0]",
    "canonicalRowIds[0]",
  ]) {
    assert.ok(
      findings.some((finding) => finding.path === path),
      `${path} must be inspected`,
    );
  }
  assert.equal(
    findings.find((row) => row.path === "patientIds[1]").value,
    "PAT-1099",
  );
  assert.equal(
    findings.find((row) => row.path === "events[2].id").action,
    "exclude",
  );
  assert.equal(
    findings.filter((row) => row.value === "PAT-1001").length,
    2,
    "repeat values are counted at both paths",
  );
  assert.ok(
    findings.some(
      (row) =>
        row.classification === "Clinical/financial" && row.action === "retain",
    ),
  );
  assert.deepEqual(
    masters,
    originalMasters,
    "privacy must not mutate published Silver inputs",
  );
});

test("field-level treatments agree with Sarah's intermediate and complete Gold output", () => {
  assert.equal(output.age_band, "50–64");
  assert.equal(output.patient_token, "PTK-000001");
  assert.deepEqual(
    output.medication_events.map((row) => row.month),
    ["2026-06", "2026-09", "2026-11"],
  );
  const transformations = gold.transformations.filter(
    (row) => row.masterId === sarah.id,
  );
  assert.equal(
    transformations.find((row) => row.path === "dob").after,
    output.age_band,
  );
  assert.equal(
    transformations.find((row) => row.path === "events[0].date").after,
    output.medication_events[0].month,
  );
  assert.equal(
    transformations.find((row) => row.path === "patientId").after,
    null,
    "token replacement occurs after de-identification",
  );
  assert.equal(gold.datesGeneralized, 16);
  assert.equal(gold.records.length, 8);
  assert.equal(service.canPublishGold(gold), true);
  assert.ok(gold.validations.every((check) => check.passed));
  const exported = JSON.stringify(gold.records);
  for (const identifier of [
    "Sarah",
    "PAT-1001",
    "PAT-1099",
    "HCP-0001",
    "CLM-001",
    "RX-001",
    "sarah@example.invalid",
    "1974-05-12",
    "2026-06-10",
    "tokenMappings",
    "sourceRecords",
  ])
    assert.ok(
      !exported.includes(identifier),
      `${identifier} must stay out of Gold`,
    );
  assert.ok(
    JSON.stringify(gold.inputSnapshots).includes("Sarah"),
    "internal evidence retains its source snapshot",
  );
});

test("populated occurrence metrics include zero values and ignore empty fields", async () => {
  const result = await service.processPrivacy([sampleMaster()], allSteps, asOf);
  assert.equal(result.findings.length, 7); // id, patientId, alias, name, DOB, source label, confidence=0
  assert.equal(result.sensitiveValues, 5);
  assert.equal(result.removedValues, 4);
  assert.equal(result.datesGeneralized, 1);
  assert.equal(result.tokenMappings.length, 1);
  assert.ok(
    !result.findings.some(
      (row) => row.path === "phone" || row.path === "email",
    ),
  );
});

test("tokens and audit results ignore input ordering; rejected Silver merges remain separate", async () => {
  assert.deepEqual(
    await service.processPrivacy([...masters].reverse(), allSteps, asOf),
    gold,
  );
  const rejected = await service.processPrivacy(
    decide("rejected").records,
    allSteps,
    asOf,
  );
  assert.equal(rejected.records.length, 9);
  assert.equal(
    rejected.tokenMappings
      .find((row) => row.patientId === "PAT-1001")
      .patientIds.includes("PAT-1099"),
    false,
  );
  assert.ok(rejected.tokenMappings.some((row) => row.patientId === "PAT-1099"));
});

test("every privacy option combination follows dependency order and blocks incomplete output", async () => {
  for (let bits = 0; bits < 7; bits++) {
    const options = {
      identify: !!(bits & 1),
      deidentify: !!(bits & 2),
      tokenize: !!(bits & 4),
    };
    const result = await service.processPrivacy(
      [sampleMaster()],
      options,
      asOf,
    );
    const completed = {
      identify: options.identify,
      deidentify: options.identify && options.deidentify,
      tokenize: options.identify && options.deidentify && options.tokenize,
    };
    for (const stage of result.stages)
      assert.equal(
        stage.status,
        !options[stage.id]
          ? "skipped"
          : completed[stage.id]
            ? "complete"
            : "blocked",
      );
    assert.deepEqual(result.records, []);
    assert.deepEqual(result.tokenMappings, []);
    assert.equal(result.intermediate.length, completed.deidentify ? 1 : 0);
    assert.equal(result.findings.length > 0, completed.identify);
    assert.equal(service.canPublishGold(result), false);
    await assert.rejects(
      service.publishGoldResult({ ...result, validations: [] }),
      /blocking Gold validation/,
    );
  }
});

test("publication recomputes output validation instead of trusting stored statuses", async () => {
  const invalid = [
    (result) => {
      result.findings.pop();
    },
    (result) => {
      result.transformations[0].after = "fabricated";
    },
    (result) => {
      result.intermediate[0].record.name = "Sarah Johnson";
    },
    (result) => {
      result.records[0].name = "Sarah Johnson";
    },
    (result) => {
      result.records[0].medication_events[0].id = "RX-001";
    },
    (result) => {
      result.records[0].patient_token = result.records[1].patient_token;
    },
    (result) => {
      result.records[0].medication_events[0].month = "2026-13";
    },
    (result) => {
      result.records[0].age_band = "Age 52";
    },
    (result) => {
      result.records.pop();
    },
    (result) => {
      result.tokenMappings[0].masterId = "wrong";
    },
    (result) => {
      result.records[0].diagnoses = ["Altered output"];
    },
  ];
  for (const mutate of invalid) {
    const result = structuredClone(gold);
    mutate(result);
    assert.ok(
      result.validations.every((check) => check.passed),
      "stored statuses are still stale passes",
    );
    assert.equal(service.canPublishGold(result), false);
    await assert.rejects(
      service.publishGoldResult(result),
      /blocking Gold validation/,
    );
  }
  await service.publishGoldResult(gold);
});

test("empty input blocks publication; absent Sarah does not create a reference mapping", async () => {
  const empty = await service.processPrivacy([], allSteps, asOf);
  assert.equal(service.canPublishGold(empty), false);
  const absent = await service.processPrivacy(
    [sampleMaster({ patientId: "OTHER", patientIds: ["OTHER"] })],
    allSteps,
    asOf,
  );
  assert.ok(
    !absent.inputSnapshots.some((row) => row.patientIds.includes("PAT-1001")),
  );
  assert.ok(!absent.tokenMappings.some((row) => row.patientId === "PAT-1001"));
  assert.equal(service.canPublishGold(absent), true);
});

test("age-band boundaries use the captured UTC date and reject invalid calendar dates", async () => {
  const date = "2026-12-08T10:00:00.000Z";
  for (const [dob, band] of [
    ["2008-12-09", "0–17"],
    ["2008-12-08", "18–34"],
    ["1991-12-09", "18–34"],
    ["1991-12-08", "35–49"],
    ["1976-12-09", "35–49"],
    ["1976-12-08", "50–64"],
    ["1961-12-09", "50–64"],
    ["1961-12-08", "65+"],
    ["1900-01-01", "Unknown"],
    ["2026-02-30", "Unknown"],
    ["2027-01-01", "Unknown"],
    ["", "Unknown"],
  ])
    assert.equal(service.goldAgeBand(dob, date), band, dob);
  assert.equal(
    service.goldAgeBand("2008-02-29", "2026-02-28T00:00:00.000Z"),
    "0–17",
  );
  assert.equal(
    service.goldAgeBand("2008-02-29", "2026-03-01T00:00:00.000Z"),
    "18–34",
  );
  const missing = await service.processPrivacy(
    [sampleMaster({ dob: "" })],
    allSteps,
    asOf,
  );
  assert.equal(missing.records[0].age_band, "Unknown");
  assert.equal(
    missing.validations.find((row) => row.id === "unknown-age").issues,
    1,
  );
  assert.equal(service.canPublishGold(missing), true);
});
