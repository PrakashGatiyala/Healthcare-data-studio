import type { SourceFile, DataRow } from "../types";
import type { DomainSilver, ReferenceRow } from "../domain";
import {
  ENTITIES,
  datasetKind,
  isClinicalDataset,
  SNAPSHOT_DATE,
} from "../model/registry";
const text = (v: unknown) =>
  typeof v === "string"
    ? v.trim().replace(/\s+/g, " ")
    : typeof v === "number"
      ? String(v)
      : "";
const money = (v: unknown): number | null =>
  typeof v === "number" &&
  Number.isFinite(v) &&
  v >= 0 &&
  Math.abs(Math.round(v * 100) - v * 100) < 0.000001
    ? v
    : typeof v === "string" && /^\d+(\.\d{1,2})?$/.test(v.trim())
      ? Number(v)
      : null;
const date = (v: unknown) =>
  typeof v === "string" &&
  /^\d{4}-\d{2}-\d{2}$/.test(v) &&
  Number.isFinite(Date.parse(`${v}T00:00:00Z`)) &&
  new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;
const memberKey = (row: DataRow) => `${row.payer_id}:${row.member_id}`;
export function inspectReferences(files: SourceFile[]) {
  const issues: DomainSilver["issues"] = [];
  const references: DomainSilver["references"] = {};
  for (const file of [...files].sort((a, b) => a.id.localeCompare(b.id))) {
    if (isClinicalDataset(file)) continue;
    const kind = datasetKind(file);
    const referenceModels = {
      members: "Member",
      coverage: "Coverage",
      providers: "Provider",
      claimLines: "ClaimLine",
    };
    const required: Record<string, string[]> = Object.fromEntries(
      Object.entries(referenceModels).map(([kind, entity]) => [
        kind,
        ENTITIES.find((model) => model.id === entity)!
          .fields.filter((field) => field.required)
          .map((field) => field.name),
      ]),
    );
    const grouped = new Map<string, ReferenceRow[]>();
    file.rows.forEach((raw, index) => {
      const id = `${file.connectorId}:${file.name}:${index + 1}`;
      const data = Object.fromEntries(
        Object.entries(raw).map(([k, v]) => [k, text(v)]),
      );
      const key =
        kind === "members"
          ? memberKey(data)
          : kind === "coverage"
            ? text(data.coverage_id)
            : kind === "providers"
              ? text(data.provider_id)
              : `${data.claim_id}:${data.line_number}`;
      const invalid =
        required[kind]?.some((k) => !data[k]) ||
        (kind === "members" &&
          !!data.dob &&
          (!date(String(data.dob).replaceAll("/", "-")) ||
            String(data.dob).replaceAll("/", "-") > SNAPSHOT_DATE)) ||
        (kind === "coverage" &&
          (!date(data.start_date) ||
            !date(data.end_date) ||
            String(data.start_date) > String(data.end_date))) ||
        (kind === "claimLines" &&
          (money(data.submitted_amount) === null ||
            !/^\d+$/.test(String(data.line_number)) ||
            Number(data.line_number) < 1));
      if (invalid) {
        issues.push({
          row: id,
          ruleId: "REF-001",
          reason:
            "Required reference key/type, date period or amount is invalid.",
          disposition: "quarantined",
        });
        return;
      }
      grouped.set(key, [
        ...(grouped.get(key) || []),
        { id, data, provenance: [id] },
      ]);
    });
    const accepted: ReferenceRow[] = [];
    for (const [key, rows] of grouped) {
      if (new Set(rows.map((r) => JSON.stringify(r.data))).size > 1) {
        for (const row of rows)
          issues.push({
            row: row.id,
            ruleId: "REF-001",
            reason: `Conflicting payloads under reference key ${key}.`,
            disposition: "quarantined",
          });
      } else {
        accepted.push({
          ...rows[0],
          provenance: rows.flatMap((r) => r.provenance),
        });
      }
    }
    references[kind] = [...(references[kind] || []), ...accepted];
  }
  // Cross-extract keys must also be unique; reference data is never joined by display name.
  for (const kind of [
    "members",
    "coverage",
    "providers",
    "claimLines",
  ] as const) {
    const rows = references[kind] || [];
    const keys = rows.map((row) =>
      kind === "members"
        ? memberKey(row.data)
        : kind === "coverage"
          ? String(row.data.coverage_id)
          : kind === "providers"
            ? String(row.data.provider_id)
            : `${row.data.claim_id}:${row.data.line_number}`,
    );
    const duplicates = new Set(
      keys.filter((key, i) => keys.indexOf(key) !== i),
    );
    references[kind] = rows.filter((row, i) => {
      if (!duplicates.has(keys[i])) return true;
      issues.push({
        row: row.id,
        ruleId: "REF-001",
        reason:
          "Duplicate key across reference extracts; all versions excluded.",
        disposition: "quarantined",
      });
      return false;
    });
  }
  return { references, issues };
}
