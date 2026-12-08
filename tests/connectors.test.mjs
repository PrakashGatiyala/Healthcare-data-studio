import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

// Transpile the standalone service in memory so these checks also run on Node 20.
const serviceSource = await readFile(
  new URL("../src/services/mockService.ts", import.meta.url),
  "utf8",
);
const { outputText } = ts.transpileModule(serviceSource, {
  compilerOptions: {
    module: ts.ModuleKind.ESNext,
    target: ts.ScriptTarget.ES2022,
  },
});
const service = await import(
  `data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`
);

function fixtureFetch(input) {
  const name = String(input).split("/").at(-1);
  return readFile(
    new URL(`../public/sample-data/${name}`, import.meta.url),
    "utf8",
  ).then(
    (body) => new Response(body, { headers: { "content-type": "text/plain" } }),
  );
}

test("connector inspection and downstream workflow", async (suite) => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = fixtureFetch;
  suite.after(() => {
    globalThis.fetch = originalFetch;
  });
  let scans;

  await suite.test(
    "CSV parsing preserves quoted fields and rejects malformed input",
    () => {
      assert.deepEqual(
        service.parseCsv('id,name,note\r\n1,"Doe, Jane","line 1\nline 2"\r\n'),
        [{ id: "1", name: "Doe, Jane", note: "line 1\nline 2" }],
      );
      for (const text of ["a,a\n1,2", "a,b\n1", 'a,b\n"unclosed,2'])
        assert.throws(() => service.parseCsv(text));
      assert.equal(
        service.parseDataset('{"records":[{"id":1}]}', "valid.json").length,
        1,
      );
    },
  );

  await suite.test(
    "all sources reconcile to five checked files and 26 valid rows",
    async () => {
      scans = await Promise.all(
        service.CONNECTORS.map(async ({ id }) => {
          await service.connectSource(id);
          return service.scanSource(id);
        }),
      );
      const counts = service.summarizeInspections(
        scans.flatMap((scan) => scan.inspections),
      );
      assert.deepEqual(counts, {
        checked: 5,
        valid: 3,
        corrupted: 1,
        unsupported: 1,
        records: 26,
      });
      assert.equal(
        counts.checked,
        counts.valid + counts.corrupted + counts.unsupported,
      );
      assert.deepEqual(
        scans.map((scan) => scan.files[0].connectorId),
        ["salesforce", "siebel", "sap"],
      );
      assert.equal(scans[0].inspections[1].status, "corrupted");
      assert.match(scans[0].inspections[1].reason, /JSON is not valid/);
      assert.equal(scans[1].inspections[1].status, "unsupported");
      assert.match(scans[1].inspections[1].reason, /Only CSV and JSON/);
      for (const scan of scans) assert.equal(scan.files.length, 1);
    },
  );

  await suite.test(
    "preview retains every PAT-1001 row including the duplicate",
    () => {
      assert.deepEqual(
        scans.map(
          (scan) =>
            scan.files
              .flatMap((file) => file.rows)
              .filter((row) => row.patient_id === "PAT-1001").length,
        ),
        [1, 3, 2],
      );
    },
  );

  await suite.test(
    "rechecks produce stable extract identities and counts",
    async () => {
      const again = await service.scanSource("salesforce");
      assert.deepEqual(again, scans[0]);
    },
  );

  await suite.test(
    "retrieval failures fail the scan and a retry recovers",
    async () => {
      globalThis.fetch = async () =>
        new Response("unavailable", { status: 503 });
      await assert.rejects(
        service.scanSource("salesforce"),
        /Could not retrieve.*Recheck to retry/,
      );
      globalThis.fetch = async () => {
        throw new TypeError("Network failure");
      };
      await assert.rejects(service.scanSource("sap"), /Could not retrieve/);
      globalThis.fetch = async () =>
        new Response("<html>fallback</html>", {
          headers: { "content-type": "text/html" },
        });
      await assert.rejects(service.scanSource("sap"), /Could not retrieve/);
      globalThis.fetch = fixtureFetch;
      assert.equal((await service.scanSource("sap")).files[0].rows.length, 8);
    },
  );

  await suite.test(
    "empty or unknown sources cannot be ingested or connected",
    async () => {
      await assert.rejects(service.ingestBronze([]), /Connect a source/);
      await assert.rejects(service.connectSource("unknown"), /Unknown source/);
    },
  );

  await suite.test(
    "only valid extracts reach Silver, Gold and analytics",
    async () => {
      const files = scans.flatMap((scan) => scan.files);
      const silver = await service.processSilver(files);
      assert.equal(silver.inputCount, 26);
      assert.equal(silver.duplicateCount, 1);
      assert.equal(silver.records.length, 9);
      assert.equal(silver.reviews.length, 1);
      const approved = service.applyReviews({
        ...silver,
        reviews: silver.reviews.map((item) => ({
          ...item,
          decision: "approved",
        })),
      });
      assert.equal(approved.records.length, 8);
      const gold = await service.processPrivacy(approved.records, {
        identify: true,
        deidentify: true,
        tokenize: true,
      });
      assert.ok(gold.validations.every((check) => check.passed));
      assert.ok(!JSON.stringify(gold.records).includes("Sarah"));
      const answer = await service.runAnalytics(
        "How many patients?",
        gold.records,
      );
      assert.equal(answer.metrics[0].value, "8");
    },
  );
  await suite.test(
    "Silver retains real transformation evidence and reconciles the enriched batch",
    async () => {
      const files = scans.flatMap((scan) => scan.files);
      const snapshot = structuredClone(files);
      const result = await service.processSilver(files);
      assert.deepEqual(
        files,
        snapshot,
        "processing must not mutate Bronze inputs",
      );
      assert.equal(result.inputCount, 26);
      assert.equal(result.quarantine.length, 1);
      assert.equal(result.quarantine[0].row.sourceRecordId, "CLM-008");
      assert.equal(result.duplicateCount, 1);
      assert.equal(result.retainedRows.length, 24);
      assert.equal(result.records.length, 9);
      assert.equal(result.reviews.length, 1);
      assert.ok(
        result.reviews[0].evidence.some(
          (item) =>
            item.field === "DOB" && item.result.includes("Exact agreement"),
        ),
      );
      assert.deepEqual(
        result.stages.map((stage) => [stage.inputCount, stage.outputCount]),
        [
          [26, 26],
          [26, 25],
          [25, 24],
          [24, 9],
          [9, 9],
        ],
      );
      const rawSarah = result.canonicalRows.find(
        (row) => row.source === "EHR" && row.fields.patient_id === "PAT-1001",
      );
      const cleanSarah = result.cleansedRows.find(
        (row) => row.id === rawSarah.id,
      );
      assert.equal(rawSarah.raw.Full_Name__c, "  Sarah   Johnson  ");
      assert.equal(rawSarah.fields.patient_name, rawSarah.raw.Full_Name__c);
      assert.equal(cleanSarah.fields.patient_name, "Sarah Johnson");
      assert.equal(cleanSarah.fields.email, "sarah@example.invalid");
      assert.equal(cleanSarah.fields.phone, "+12025550101");
      assert.equal(cleanSarah.fields.dob, "1974-05-12");
      assert.ok(
        rawSarah.mappings.some(
          (mapping) =>
            mapping.sourceField === "Full_Name__c" &&
            mapping.canonicalField === "patient_name",
        ),
      );
      assert.ok(
        result.changes.some(
          (change) =>
            change.rowId === rawSarah.id &&
            change.field === "patient_name" &&
            change.before === "  Sarah   Johnson  " &&
            change.after === "Sarah Johnson",
        ),
      );
      assert.ok(
        result.issues.some(
          (issue) => issue.severity === "warning" && issue.field === "email",
        ),
      );
      assert.equal(service.canPublishSilver(result), false);
      await assert.rejects(
        service.publishSilverResult({ ...result, validations: [] }),
        /blocking Silver validation/,
      );
      assert.deepEqual(
        await service.processSilver([...files].reverse()),
        result,
        "source order must not change records or evidence",
      );
    },
  );

  await suite.test(
    "Approve, Reject and Undo rebuild masters, evidence and publication readiness",
    async () => {
      const result = await service.processSilver(
        scans.flatMap((scan) => scan.files),
      );
      const snapshot = structuredClone(result);
      const decide = (input, decision) =>
        service.applyReviews({
          ...input,
          reviews: input.reviews.map((item) => ({ ...item, decision })),
        });
      const approved = decide(result, "approved");
      assert.equal(approved.records.length, 8);
      assert.equal(service.canPublishSilver(approved), true);
      await service.publishSilverResult(approved);
      const sarah = approved.records.find(
        (record) => record.patientId === "PAT-1001",
      );
      assert.equal(sarah.name, "Sarah Johnson");
      assert.equal(sarah.phone, "+12025550101");
      assert.equal(sarah.email, "sarah@example.invalid");
      assert.deepEqual(sarah.patientIds, ["PAT-1001", "PAT-1099"]);
      assert.deepEqual(
        sarah.claims.map((claim) => claim.id),
        ["CLM-001", "CLM-009"],
      );
      assert.deepEqual(
        sarah.events.map((event) => event.id),
        ["RX-001", "RX-002", "RX-008"],
      );
      assert.ok(
        sarah.sourceRecords.includes(approved.duplicates[0].duplicateRowId),
      );
      assert.equal(
        approved.survivorship.find(
          (item) => item.masterId === sarah.id && item.field === "phone",
        ).candidates[0].source,
        "EHR",
      );
      const rejected = decide(approved, "rejected");
      assert.equal(rejected.records.length, 9);
      assert.equal(service.canPublishSilver(rejected), true);
      const undone = decide(approved, null);
      assert.equal(undone.records.length, 9);
      assert.equal(service.canPublishSilver(undone), false);
      assert.deepEqual(
        result,
        snapshot,
        "reviews must not mutate original snapshots",
      );
      const missingProvenance = structuredClone(approved);
      missingProvenance.records[0].sourceRecords = [];
      assert.equal(service.canPublishSilver(missingProvenance), false);
      const brokenCounts = { ...approved, inputCount: 99 };
      assert.equal(service.canPublishSilver(brokenCounts), false);
    },
  );

  function sourceFile(source, rows, name = "test.csv") {
    const connectorId = {
      EHR: "salesforce",
      Claims: "siebel",
      Pharmacy: "sap",
    }[source];
    return {
      id: `${connectorId}:${name}`,
      connectorId,
      source,
      name,
      size: 1,
      rows,
    };
  }
  await suite.test(
    "conflicting duplicate keys quarantine all versions without losing reconciliation",
    async () => {
      const result = await service.processSilver([
        sourceFile("EHR", [
          { patient_id: "A", patient_name: "Reference Patient" },
        ]),
        sourceFile("Claims", [
          { claim_id: "C-1", patient_id: "A", amount: "10.00" },
          { claim_id: "C-1", patient_id: "A", amount: "11.00" },
        ]),
      ]);
      assert.equal(result.quarantine.length, 2);
      assert.equal(result.retainedRows.length, 1);
      assert.equal(result.duplicates.length, 0);
      assert.equal(result.records[0].claims.length, 0);
      assert.equal(
        result.validations.find((item) => item.id === "duplicate-conflicts")
          .status,
        "quarantined",
      );
      assert.equal(service.canPublishSilver(result), true);
    },
  );
  await suite.test(
    "required keys, date and amount errors quarantine; optional contact errors do not",
    async () => {
      const result = await service.processSilver([
        sourceFile("EHR", [
          {
            patient_id: "A",
            patient_name: "Valid Patient",
            phone: "++1234567890",
            email: "bad-email",
          },
          { patient_id: "B", dob: "2026-02-30" },
          { patient_name: "Missing ID" },
          { patient_id: "C", dob: "12/05/1974" },
          { patient_id: "D", dob: "2999-01-01" },
        ]),
        sourceFile("Claims", [
          { patient_id: "A", claim_id: "C-1", amount: "-2" },
          { patient_id: "A", claim_id: "C-2", amount: "NaN" },
          { patient_id: "A", claim_id: "C-3", amount: "1.234" },
        ]),
        sourceFile("Pharmacy", [
          {
            patient_id: "A",
            medication: "Metformin",
            dispense_date: "2026-06-01",
          },
        ]),
      ]);
      assert.equal(result.quarantine.length, 8);
      assert.equal(result.records.length, 1);
      assert.equal(result.records[0].phone, "");
      assert.equal(result.records[0].email, "");
      assert.equal(
        result.issues.filter((issue) => issue.severity === "warning").length,
        2,
      );
      assert.equal(service.canPublishSilver(result), true);
      const empty = await service.processSilver([
        sourceFile("EHR", [{ patient_name: "No ID" }]),
      ]);
      assert.equal(service.canPublishSilver(empty), false);
    },
  );
  await suite.test(
    "shared IDs with conflicting DOBs are separated for manual review",
    async () => {
      const result = await service.processSilver([
        sourceFile("EHR", [
          { patient_id: "A", patient_name: "Jordan Sample", dob: "1980-01-01" },
        ]),
        sourceFile("Claims", [
          {
            patient_id: "A",
            patient_name: "Jordan Sample",
            dob: "1981-01-01",
            claim_id: "C-1",
            amount: "1",
          },
        ]),
      ]);
      assert.equal(result.baseRecords.length, 2);
      assert.equal(result.reviews.length, 1);
      assert.match(result.reviews[0].reason, /Shared patient ID/);
      assert.ok(
        result.reviews[0].evidence.some((item) =>
          item.result.includes("Conflict"),
        ),
      );
      assert.equal(service.canPublishSilver(result), false);
    },
  );
  await suite.test(
    "valid-value fallback and native-key tie-breaking ignore input order",
    async () => {
      const files = [
        sourceFile("EHR", [
          {
            patient_id: "A",
            patient_name: "Priority Patient",
            email: "invalid",
          },
        ]),
        sourceFile("Claims", [
          {
            patient_id: "A",
            claim_id: "C-2",
            amount: "2",
            email: "second@example.invalid",
          },
          {
            patient_id: "A",
            claim_id: "C-1",
            amount: "1",
            email: "first@example.invalid",
          },
        ]),
        sourceFile("Pharmacy", [
          {
            patient_id: "A",
            rx_id: "RX-1",
            medication: "Metformin",
            dispense_date: "2026-06-01",
            email: "pharmacy@example.invalid",
          },
        ]),
      ];
      const result = await service.processSilver(files);
      assert.equal(result.records[0].email, "first@example.invalid");
      assert.equal(result.records[0].name, "Priority Patient");
      assert.match(
        result.survivorship.find((item) => item.field === "email").reason,
        /Claims/,
      );
      assert.deepEqual(
        (await service.processSilver([...files].reverse())).records,
        result.records,
      );
    },
  );
});
