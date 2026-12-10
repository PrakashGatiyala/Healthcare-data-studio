import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { service, domain, registry, agent } from "./helpers/service.mjs";
const files = [];
for (const connector of service.CONNECTORS)
  for (const name of connector.extracts) {
    if (!registry.DATASETS[name]) continue;
    const text = await readFile(
      new URL(`../public/sample-data/${name}`, import.meta.url),
      "utf8",
    );
    files.push({
      id: `${connector.id}:${name}`,
      connectorId: connector.id,
      source: connector.source,
      name,
      size: text.length,
      datasetKind: registry.DATASETS[name].kind,
      rows: service.parseDataset(text, name),
    });
  }
const initial = await service.processSilver(files);
const decide = (result, decision = "approved") =>
  service.applyReviews({
    ...result,
    reviews: result.reviews.map((r) => ({ ...r, decision })),
  });
const approved = decide(initial);
const sarah = (result) =>
  result.records.find((p) => p.patientIds.includes("PAT-1001"));
const survivor = (result, field) =>
  result.survivorship.find(
    (s) => s.masterId === sarah(result).id && s.field === field,
  );
const member = (input) => input.find((f) => f.name === "members.json").rows[0];
function editSarah(input, edit) {
  for (const file of input)
    if (["ehr", "claims", "pharmacy"].includes(file.datasetKind))
      for (const row of file.rows)
        if (row.patient_id === "PAT-1001") edit(row, file.source);
  edit(member(input), "Membership");
}
test("business definitions use a common catalog and matching exposes seven source-attributed attributes", () => {
  assert.ok(
    registry.RULES.every(
      (r) => r.businessQuestion && r.businessRule && r.businessOutcome,
    ),
  );
  const review = initial.reviews.find((r) => r.rightName === "Sara Jonson");
  assert.equal(review.model.features.length, 7);
  assert.equal(
    review.model.features.reduce((n, f) => n + f.weight, 0),
    100,
  );
  assert.equal(review.confidence, 74.9);
  assert.deepEqual(
    review.model.features.map((f) => f.contribution),
    [12, 12.9, 30, 0, 10, 5, 5],
  );
  assert.match(
    review.model.features.find((f) => f.field === "Phone").result,
    /Unavailable.*not a disagreement/,
  );
  assert.ok(
    review.model.features
      .filter((f) => f.available)
      .every((f) => f.leftOrigin.extract && f.rightOrigin.extract),
  );
  assert.equal(service.canPublishSilver(initial), false);
});
test("Sarah demonstrates newest Member email, tied EHR phone, and incomplete-time name fallback", () => {
  assert.equal(sarah(approved).email, "sarah.member@example.invalid");
  const email = survivor(approved, "email");
  assert.equal(email.method, "newest");
  assert.equal(email.timestampsComparable, true);
  assert.equal(email.candidates.find((c) => c.selected).source, "Membership");
  assert.equal(
    email.candidates.find((c) => c.selected).extract,
    "members.json",
  );
  assert.equal(survivor(approved, "phone").method, "source-priority");
  assert.equal(survivor(approved, "phone").timestampsComparable, true);
  assert.equal(sarah(approved).phone, "+12025550101");
  assert.equal(survivor(approved, "name").timestampsComparable, false);
  assert.match(survivor(approved, "name").reason, /unavailable/);
  assert.equal(approved.inputCount, 26);
  assert.equal(approved.retainedRows.length, 24);
  assert.equal(approved.demographicContributions.length, 8);
  assert.equal(approved.records.length, 8);
  assert.equal(service.canPublishSilver(approved), true);
});
test("incomparable and tied field times use source preference rather than preferring dated values", async () => {
  for (const mode of [
    "missing",
    "invalid",
    "tie",
    "future",
    "calendar",
    "hour",
  ]) {
    const input = structuredClone(files);
    if (mode === "tie")
      editSarah(input, (row) => {
        row.email_updated_at = "2026-11-01T09:00:00Z";
      });
    else
      member(input).email_updated_at = {
        missing: "",
        invalid: "recent",
        future: "2099-01-01T00:00:00Z",
        calendar: "2026-02-30T09:00:00Z",
        hour: "2026-11-01T24:00:00Z",
      }[mode];
    const result = decide(await service.processSilver(input));
    assert.equal(sarah(result).email, "sarah@example.invalid", mode);
    assert.equal(survivor(result, "email").method, "source-priority", mode);
    assert.equal(service.canPublishSilver(result), true, mode);
    if (mode !== "missing" && mode !== "tie")
      assert.ok(
        result.issues.some(
          (i) => i.field === "email_updated_at" && i.severity === "warning",
        ),
        mode,
      );
  }
});
test("a newer valid Member field wins and Member outranks Pharmacy on equal or missing times", async () => {
  const newer = structuredClone(files);
  member(newer).phone_updated_at = "2026-11-26T09:00:00Z";
  let result = decide(await service.processSilver(newer));
  assert.equal(sarah(result).phone, "+12025550177");
  assert.equal(survivor(result, "phone").method, "newest");
  const fallback = structuredClone(files);
  editSarah(fallback, (row, source) => {
    if (source === "EHR" || source === "Claims") row.phone = "";
  });
  result = decide(await service.processSilver(fallback));
  assert.equal(sarah(result).phone, "+12025550177");
  assert.equal(
    survivor(result, "phone").candidates.find((c) => c.selected).source,
    "Membership",
  );
  const invalid = structuredClone(files);
  member(invalid).email = "invalid-address";
  result = decide(await service.processSilver(invalid));
  assert.equal(sarah(result).email, "sarah.pharmacy@example.invalid");
  assert.ok(
    result.issues.some(
      (i) => i.rowId.startsWith("membership:") && i.code === "contact",
    ),
  );
  assert.equal(service.canPublishSilver(result), true);
});
test("Member demographic association requires accepted enrollment, a unique verified identity and compatible DOB", async () => {
  for (const mode of [
    "dob-conflict",
    "invalid-dob",
    "conflicting-key",
    "unverified",
  ]) {
    const input = structuredClone(files),
      row = member(input);
    if (mode === "dob-conflict") row.dob = "1975-05-12";
    if (mode === "invalid-dob") row.dob = "1974-02-30";
    if (mode === "conflicting-key")
      input
        .find((f) => f.name === "members.json")
        .rows.push({ ...row, email: "different@example.invalid" });
    if (mode === "unverified") row.enterprise_person_key = "UNKNOWN";
    const result = decide(await service.processSilver(input));
    assert.notEqual(sarah(result).email, "sarah.member@example.invalid", mode);
    assert.equal(
      survivor(result, "email").candidates.some(
        (c) => c.source === "Membership",
      ),
      false,
      mode,
    );
    const canonical = domain.buildDomainSilver(input, result);
    const related = canonical.tables.Member.find(
      (m) => m.member_id === "MEM-001",
    );
    assert.ok(!related || related.person_id === null, mode);
    assert.equal(service.canPublishSilver(result), true, mode);
  }
  const onlyMember = await service.processSilver(
    files.filter((f) => f.source === "Membership"),
  );
  assert.equal(onlyMember.records.length, 0);
});
test("event dates never substitute for attribute updates, and source order preserves every selected value", async () => {
  const reversed = decide(await service.processSilver([...files].reverse()));
  assert.deepEqual(reversed.records, approved.records);
  assert.deepEqual(reversed.survivorship, approved.survivorship);
  const input = structuredClone(files);
  editSarah(input, (row) => {
    row.phone_updated_at = "";
  });
  input.find((f) => f.name === "pharmacy_synthetic.csv").rows[0].dispense_date =
    "2026-11-30";
  const result = decide(await service.processSilver(input));
  assert.equal(sarah(result).phone, "+12025550101");
  assert.equal(survivor(result, "phone").timestampsComparable, false);
  const pending = decide(approved, null),
    rejected = decide(approved, "rejected");
  assert.equal(pending.records.length, 9);
  assert.equal(rejected.records.length, 9);
  assert.equal(sarah(pending).email, sarah(approved).email);
  assert.equal(sarah(rejected).events.length, 2);
  assert.equal(sarah(approved).events.length, 3);
});
test("new matching and update evidence is classified internally and excluded from Gold and agent payloads", async () => {
  const privacy = await service.processPrivacy(
    approved.records,
    { identify: true, deidentify: true, tokenize: true },
    new Date(`${registry.SNAPSHOT_DATE}T00:00:00Z`),
  );
  assert.ok(
    privacy.findings.some(
      (f) =>
        f.path === "attributes.address" &&
        f.action === "exclude" &&
        f.classification === "Direct identifier",
    ),
  );
  assert.ok(
    privacy.findings.some(
      (f) =>
        f.path === "attributeOrigins.email.updatedAt" && f.action === "exclude",
    ),
  );
  const canonical = domain.buildDomainSilver(files, approved);
  let bundle = domain.buildProducts(files, approved, canonical, privacy);
  bundle = domain.publishProduct(
    domain.publishProduct(bundle, "member360"),
    "claims360",
  );
  const safe = JSON.stringify(agent.productSnapshotForAgent(bundle));
  for (const privateValue of [
    "42 OAK AVENUE",
    "sarah.member@example.invalid",
    "attributeOrigins",
    "first_name",
    "email_updated_at",
  ])
    assert.equal(safe.includes(privateValue), false, privateValue);
  assert.equal(bundle.member360.rows.length, 8);
  assert.equal(bundle.claims360.rows.length, 8);
  assert.equal(agent.calculateProductMetrics(bundle).values.paid, 520);
});
