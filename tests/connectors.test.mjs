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
});
