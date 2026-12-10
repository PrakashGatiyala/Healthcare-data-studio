import type { PrivacyResult, ProcessingResult, SourceFile } from "../types";
import type { ProductBundle, ProductImpact, ProductScenario } from "../domain";
import {
  applyReviews,
  canPublishSilver,
  processPrivacy,
  processSilver,
} from "./mockService";
import {
  buildDomainSilver,
  buildProducts,
  canPublishProduct,
  publishProduct,
} from "./domainService";
import {
  calculateProductMetrics,
  categoryCounts,
  METRICS,
} from "./agentService";
import { isClinicalDataset } from "../model/registry";
function reviewKey(result: ProcessingResult, id: string) {
  const review = result.reviews.find((r) => r.id === id)!;
  return [review.leftId, review.rightId]
    .map((key) => {
      const row = result.baseRecords.find((r) => r.id === key)!;
      return `${row.patientId}|${row.dob}|${row.name.toLowerCase().replace(/\s+/g, " ").trim()}`;
    })
    .sort()
    .join("↔");
}
export function scenarioUnavailable(
  scenario: ProductScenario,
  files: SourceFile[],
  processing: ProcessingResult | null,
  products: ProductBundle | null,
): string | null {
  if (
    !products ||
    (!products.member360.published && !products.claims360.published) ||
    !processing
  )
    return "Publish at least one Gold product first.";
  if (scenario.kind === "remove-source")
    return files.some((f) => f.connectorId === scenario.connectorId)
      ? null
      : "No checked data from this source.";
  if (scenario.kind === "finalized-only")
    return products.claims360.published ? null : "Publish Claims 360 first.";
  if (scenario.kind === "reverse-merge")
    return processing.reviews.some(
      (r) =>
        r.decision &&
        [r.leftId, r.rightId]
          .map(
            (id) => processing.baseRecords.find((p) => p.id === id)?.patientId,
          )
          .includes("PAT-1099"),
    )
      ? null
      : "The reference identity decision is absent or unresolved.";
  if (scenario.kind === "diagnosis")
    return processing.cleansedRows.some(
      (r) =>
        r.fields.patient_id === "PAT-1001" && r.fields.diagnosis === "E11.9",
    )
      ? null
      : "No reference E11.9 diagnosis exists.";
  return processing.cleansedRows.some((r) => r.sourceRecordId === "RX-002")
    ? null
    : "Pharmacy event RX-002 is absent.";
}
export async function previewProductImpact(
  files: SourceFile[],
  processing: ProcessingResult,
  privacy: PrivacyResult,
  baselineProducts: ProductBundle,
  scenario: ProductScenario,
): Promise<ProductImpact> {
  const unavailable = scenarioUnavailable(
    scenario,
    files,
    processing,
    baselineProducts,
  );
  if (unavailable) throw new Error(unavailable);
  let copied = structuredClone(files);
  const changes: ProductImpact["changes"] = [];
  let title = "";
  if (scenario.kind === "remove-source") {
    title = `Remove ${scenario.connectorId} source`;
    for (const file of copied.filter(
      (f) => f.connectorId === scenario.connectorId,
    ))
      changes.push({
        Extract: file.name,
        Field: "Source membership",
        Before: `${file.rows.length} rows`,
        After: "Excluded",
      });
    copied = copied.filter((f) => f.connectorId !== scenario.connectorId);
  } else if (scenario.kind === "diagnosis" || scenario.kind === "medication") {
    title =
      scenario.kind === "diagnosis"
        ? "Correct reference diagnosis E11.9 → I10"
        : "Correct reference medication Semaglutide → Metformin";
    for (const row of processing.cleansedRows) {
      if (
        scenario.kind === "diagnosis"
          ? row.fields.patient_id !== "PAT-1001" ||
            row.fields.diagnosis !== "E11.9"
          : row.sourceRecordId !== "RX-002"
      )
        continue;
      const file = copied.find(
        (f) => f.connectorId === row.connectorId && f.name === row.extract,
      )!;
      const field = scenario.kind === "diagnosis" ? "diagnosis" : "medication";
      const sourceField = row.mappings.find(
        (m) => m.canonicalField === field,
      )!.sourceField;
      const raw = file.rows[row.rowNumber - 1];
      const value = field === "diagnosis" ? "I10" : "Metformin";
      changes.push({
        Record: row.id,
        Field: sourceField,
        Before: String(raw[sourceField]),
        After: value,
      });
      raw[sourceField] = value;
    }
  } else if (scenario.kind === "finalized-only") {
    title = "Report finalized claims only";
    changes.push({
      Rule: "CLM-003",
      Before: "All validated supplied outcomes",
      After: "Exclude pending outcomes from the reporting product",
    });
  }
  let projectedSilver =
    scenario.kind === "finalized-only"
      ? structuredClone(processing)
      : await processSilver(copied);
  const decisions = new Map(
    processing.reviews.map((r) => [reviewKey(processing, r.id), r.decision]),
  );
  projectedSilver = applyReviews({
    ...projectedSilver,
    reviews: projectedSilver.reviews.map((r) => ({
      ...r,
      decision: decisions.get(reviewKey(projectedSilver, r.id)) ?? null,
    })),
  });
  if (scenario.kind === "reverse-merge") {
    title = "Reverse reference identity stewardship decision";
    const target = projectedSilver.reviews.find((r) =>
      [r.leftId, r.rightId]
        .map(
          (id) =>
            projectedSilver.baseRecords.find((p) => p.id === id)?.patientId,
        )
        .includes("PAT-1099"),
    )!;
    const decision = target.decision === "approved" ? "rejected" : "approved";
    changes.push({
      Record: "PAT-1001 ↔ PAT-1099",
      Before: target.decision,
      After: decision,
    });
    projectedSilver = applyReviews({
      ...projectedSilver,
      reviews: projectedSilver.reviews.map((r) =>
        r.id === target.id ? { ...r, decision } : r,
      ),
    });
  }
  const domain = buildDomainSilver(copied, projectedSilver);
  const projectedPrivacy = await processPrivacy(
    projectedSilver.records,
    privacy.options,
    new Date(privacy.processedAt),
  );
  let products = buildProducts(
    copied,
    projectedSilver,
    domain,
    projectedPrivacy,
    scenario.kind === "finalized-only",
  );
  const blocked: string[] = [];
  for (const id of ["member360", "claims360"] as const) {
    if (!baselineProducts[id].published) continue;
    if (canPublishSilver(projectedSilver) && canPublishProduct(products, id))
      products = publishProduct(products, id);
    else
      blocked.push(
        `${id === "member360" ? "Member 360" : "Claims 360"} projection blocked: ${products[
          id
        ].checks
          .filter((c) => c.blocking && !c.passed)
          .map((c) => c.label)
          .join("; ")}.`,
      );
  }
  const baseline = calculateProductMetrics(baselineProducts),
    projected = calculateProductMetrics(products);
  projected.values.persons = projectedSilver.records.length;
  const affects = (id: string) =>
    scenario.kind === "remove-source" ||
    (scenario.kind === "reverse-merge" &&
      [
        "persons",
        "medicationEvents",
        "diabetes",
        "medicated",
        "multiple",
        "switchRate",
        "sources",
      ].includes(id)) ||
    (scenario.kind === "diagnosis" && id === "diabetes") ||
    (scenario.kind === "medication" &&
      ["medicationEvents", "medicated", "multiple", "switchRate"].includes(
        id,
      )) ||
    (scenario.kind === "finalized-only" &&
      [
        "claims",
        "lines",
        "submitted",
        "allowed",
        "paid",
        "pending",
        "denialRate",
      ].includes(id));
  const origin =
    scenario.kind === "reverse-merge"
      ? 2
      : scenario.kind === "finalized-only"
        ? 3
        : 0;
  const beforeRows = files.reduce((sum, f) => sum + f.rows.length, 0),
    afterRows = copied.reduce((sum, f) => sum + f.rows.length, 0);
  return {
    categories: {
      baseline: categoryCounts(baselineProducts),
      projected: categoryCounts(products),
    },
    id: crypto.randomUUID(),
    title,
    scenario,
    baseline,
    projected,
    changes,
    blocked,
    comparisons: METRICS.map((metric) => {
      const before = baseline.values[metric.id],
        after = projected.values[metric.id];
      const status =
        after === null
          ? "blocked"
          : before !== after
            ? "changed"
            : affects(metric.id)
              ? "affected"
              : "unaffected";
      return {
        id: metric.id,
        before,
        after,
        delta: before === null || after === null ? null : after - before,
        status,
        reason:
          status === "blocked"
            ? "Required product, source or denominator is unavailable."
            : status === "changed"
              ? `${title}. ${metric.formula}.`
              : status === "affected"
                ? `This dependency is recomputed; its value remains unchanged. ${metric.formula}.`
                : `This scenario leaves the inputs for this measure unchanged. ${metric.formula}.`,
      };
    }),
    stages: [
      {
        name: "Sources",
        affected: origin === 0,
        before: beforeRows,
        after: afterRows,
        detail: `${copied.length} valid copied extracts; no live workspace changes`,
      },
      {
        name: "Bronze",
        affected: origin === 0,
        before: beforeRows,
        after: afterRows,
        detail: `${copied.filter(isClinicalDataset).reduce((sum, f) => sum + f.rows.length, 0)} clinical rows plus reference tables`,
      },
      {
        name: "Silver",
        affected: origin <= 2,
        before: processing.records.length,
        after: projectedSilver.records.length,
        detail: `${projectedSilver.inputCount} clinical input − ${projectedSilver.quarantine.length} quarantine − ${projectedSilver.duplicateCount} duplicate = ${projectedSilver.retainedRows.length} retained; membership counts are separate`,
      },
      {
        name: "Gold",
        affected: true,
        before:
          Number(baselineProducts.member360.published) +
          Number(baselineProducts.claims360.published),
        after:
          Number(products.member360.published) +
          Number(products.claims360.published),
        detail: blocked.length
          ? blocked.join(" ")
          : "Product contracts rebuilt with the baseline analytical date",
      },
      {
        name: "KPIs",
        affected: true,
        before: METRICS.filter((m) => baseline.values[m.id] !== null).length,
        after: METRICS.filter((m) => projected.values[m.id] !== null).length,
        detail: "Compare values and dependency exposure at the correct grain",
      },
    ],
  };
}
