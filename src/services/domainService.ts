import type {
  CanonicalRow,
  DataRow,
  PrivacyResult,
  ProcessingResult,
  SourceFile,
} from "../types";
import type {
  Check,
  ClaimLineRecord,
  ClaimRecord,
  DatasetKind,
  DomainSilver,
  MemberRecord,
  ProductBundle,
  ProductCandidate,
  ProductId,
  ProductPrivacyFinding,
  ReferenceRow,
} from "../domain";
import {
  CONTRACTS,
  ENTITIES,
  datasetKind,
  isClinicalDataset,
  SNAPSHOT_DATE,
  VERSIONS,
  RULES,
} from "../model/registry";
import { canPublishGold, canPublishSilver, goldAgeBand } from "./mockService";
const text = (v: unknown) =>
  typeof v === "string"
    ? v.trim().replace(/\s+/g, " ")
    : typeof v === "number"
      ? String(v)
      : "";
export const money = (v: unknown): number | null =>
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
// Detect accidental edits between construction and publication; not a security signature.
const projectionFingerprint = (rows: unknown, lines: unknown) => {
  let hash = 2166136261;
  for (const char of JSON.stringify({ rows, lines })) {
    hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  }
  return (hash >>> 0).toString(16);
};
const memberKey = (row: DataRow) => `${row.payer_id}:${row.member_id}`;
const check = (
  id: string,
  label: string,
  checked: number,
  issues: number,
  detail: string,
  blocking = true,
): Check => ({
  id,
  label,
  checked,
  issues,
  detail,
  blocking,
  passed: issues === 0,
});
export function buildDomainSilver(
  files: SourceFile[],
  processing: ProcessingResult,
  previous?: DomainSilver | null,
): DomainSilver {
  const issues: DomainSilver["issues"] = [];
  const references: DomainSilver["references"] = {};
  const inputRows = files.reduce((sum, f) => sum + f.rows.length, 0);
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
  const byRow = new Map(processing.retainedRows.map((row) => [row.id, row]));
  const personKeys = new Map<string, string[]>();
  for (const record of processing.records) {
    for (const id of record.canonicalRowIds) {
      const key = byRow.get(id)?.fields.enterprise_person_key;
      if (key)
        personKeys.set(key, [
          ...new Set([...(personKeys.get(key) || []), record.id]),
        ]);
    }
  }
  const memberRows: DataRow[] = (references.members || []).map((row) => {
    const ids = personKeys.get(String(row.data.enterprise_person_key)) || [];
    return {
      ...row.data,
      person_id: ids.length === 1 ? ids[0] : null,
      provenance: row.provenance,
    };
  });
  const memberKeys = new Set(memberRows.map(memberKey));
  references.coverage = (references.coverage || []).filter((row) => {
    if (memberKeys.has(memberKey(row.data))) return true;
    issues.push({
      row: row.id,
      ruleId: "REF-001",
      reason: "Coverage refers to an unknown payer/member.",
      disposition: "quarantined",
    });
    return false;
  });
  const claimKeys = new Set(
    processing.retainedRows
      .filter((row) => row.source === "Claims")
      .map((row) => row.sourceRecordId),
  );
  references.claimLines = (references.claimLines || []).filter((row) => {
    if (claimKeys.has(String(row.data.claim_id))) return true;
    issues.push({
      row: row.id,
      ruleId: "REF-001",
      reason: "Line refers to a quarantined or unknown claim header.",
      disposition: "quarantined",
    });
    return false;
  });
  for (const member of memberRows)
    if (!member.person_id)
      issues.push({
        row: String(member.member_id),
        ruleId: "REF-001",
        reason:
          "No unique person is established by the supplied enterprise crosswalk.",
        disposition: "warning",
      });
  const claims = processing.records.flatMap((person) =>
    person.claims.map((claim) => {
      const row = processing.retainedRows.find(
        (row) => row.source === "Claims" && row.sourceRecordId === claim.id,
      )!;
      return {
        claim_id: claim.id,
        person_id: person.id,
        member_id: text(row.fields.member_id),
        payer_id: text(row.fields.payer_id),
        provider_id: text(row.fields.provider_id),
        service_date: text(row.fields.service_date),
        submitted_amount: claim.amount,
        diagnosis: claim.diagnosis,
        provenance: claim.provenance,
      };
    }),
  );
  const adjudication = claims.map((claim) => {
    const row = processing.retainedRows.find(
      (row) => row.source === "Claims" && row.sourceRecordId === claim.claim_id,
    )!;
    const f = financial(row);
    return {
      claim_id: claim.claim_id,
      outcome: f.outcome,
      allowed_amount: f.allowed,
      paid_amount: f.paid,
    };
  });
  const identityRows: DataRow[] = [];
  for (const record of processing.records) {
    const identities = new Map<
      string,
      {
        identity_id: string;
        source: string;
        patient_id: string | null;
        person_id: string;
        provenance: string[];
      }
    >();
    for (const id of record.canonicalRowIds) {
      const row = byRow.get(id)!;
      const key = `${row.connectorId}:${row.fields.patient_id}`;
      const existing = identities.get(key);
      if (existing) existing.provenance.push(row.id);
      else
        identities.set(key, {
          identity_id: key,
          source: row.connectorId,
          patient_id: row.fields.patient_id,
          person_id: record.id,
          provenance: [row.id],
        });
    }
    identityRows.push(...identities.values());
  }
  const tables: DomainSilver["tables"] = {
    Person: processing.records.map((record) => ({
      person_id: record.id,
      name: record.name,
      dob: record.dob,
      email: record.email,
      phone: record.phone,
      source_identities: identityRows
        .filter((row) => row.person_id === record.id)
        .map((row) => row.identity_id),
      provenance: record.sourceRecords,
    })),
    SourceIdentity: identityRows,
    IdentityCrosswalk: [...personKeys].flatMap(
      ([enterprise_person_key, personIds]) =>
        personIds.map((person_id) => ({
          enterprise_person_key,
          person_id,
          provenance: processing.records.find(
            (record) => record.id === person_id,
          )!.sourceRecords,
        })),
    ),
    Member: memberRows,
    Coverage: (references.coverage || []).map((row) => ({
      ...row.data,
      provenance: row.provenance,
    })),
    Provider: (references.providers || []).map((row) => ({
      ...row.data,
      provenance: row.provenance,
    })),
    Practice: [
      ...new Set(processing.records.flatMap((record) => record.practices)),
    ]
      .sort()
      .map((practice) => ({ practice })),
    Claim: claims,
    ClaimLine: (references.claimLines || []).map((row) => ({
      ...row.data,
      line_number: Number(row.data.line_number),
      submitted_amount: money(row.data.submitted_amount),
      provenance: row.provenance,
    })),
    Adjudication: adjudication,
    Diagnosis: processing.records
      .flatMap((record) =>
        record.diagnosis.map((code) => ({
          person_id: record.id,
          claim_id: null as string | null,
          code,
        })),
      )
      .concat(
        claims.map((claim) => ({
          person_id: claim.person_id,
          claim_id: claim.claim_id as string | null,
          code: claim.diagnosis,
        })),
      ),
    MedicationEvent: processing.records.flatMap((record) =>
      record.events.map((event) => ({
        rx_id: event.id,
        person_id: record.id,
        medication: event.medication,
        date: event.date,
        provenance: event.provenance,
      })),
    ),
    Provenance: processing.canonicalRows.map((row) => ({
      locator: row.id,
      connector: row.connectorId,
      extract: row.extract,
      row: row.rowNumber,
    })),
    Stewardship: processing.reviews.map((row) => ({
      candidate_id: row.id,
      decision: row.decision,
      score: row.confidence,
      model: row.model?.version,
    })),
  };
  const ruleExecutions = RULES.filter(
    (rule) => rule.layer === "silver" || rule.layer === "bronze",
  ).map((rule) => {
    const checked =
      rule.id === "ING-001"
        ? files.length
        : rule.id === "REF-001" || rule.id === "REF-002"
          ? files
              .filter((f) => !isClinicalDataset(f))
              .reduce((sum, f) => sum + f.rows.length, 0)
          : rule.id === "ID-002"
            ? processing.reviews.length
            : rule.id === "SUR-001"
              ? processing.survivorship.length
              : rule.id === "PUB-001"
                ? processing.records.length
                : processing.inputCount;
    const count =
      rule.id === "DQ-001"
        ? processing.quarantine.length
        : rule.id === "DUP-001"
          ? processing.duplicateCount
          : rule.id === "ID-002"
            ? processing.reviews.filter((r) => !r.decision).length
            : rule.id.startsWith("REF-")
              ? issues.filter((i) => i.ruleId === rule.id).length
              : rule.id === "PUB-001"
                ? processing.validations.filter((c) => c.status === "blocked")
                    .length
                : 0;
    return {
      ruleId: rule.id,
      checked,
      issues: count,
      disposition:
        rule.id === "DQ-001"
          ? "Invalid source rows excluded"
          : rule.id === "DUP-001"
            ? "Duplicate provenance retained"
            : rule.id === "ID-002"
              ? "Different-ID review required; score is simulated"
              : "See recorded transformations and reference checks",
    };
  });
  tables.RuleExecution = ruleExecutions.map((row) => ({ ...row }));
  return {
    runId: previous?.runId || crypto.randomUUID(),
    processedAt: previous?.processedAt || new Date().toISOString(),
    asOf: SNAPSHOT_DATE,
    versions: { ...VERSIONS },
    tables,
    references,
    issues,
    ruleExecutions,
    inputRows,
    retainedReferenceRows: Object.values(references).reduce(
      (sum, rows) => sum + (rows?.length || 0),
      0,
    ),
  };
}
function financial(row: CanonicalRow) {
  const submitted =
    typeof row.fields.amount === "number" ? row.fields.amount : null;
  const allowed = money(row.fields.allowed_amount),
    paid = money(row.fields.paid_amount),
    outcome = text(row.fields.outcome).toLowerCase();
  const valid =
    submitted !== null &&
    ["approved", "denied", "pending"].includes(outcome) &&
    (outcome === "pending"
      ? text(row.fields.allowed_amount) === "" &&
        text(row.fields.paid_amount) === ""
      : allowed !== null &&
        paid !== null &&
        paid <= allowed &&
        allowed <= submitted &&
        (outcome !== "denied" || (allowed === 0 && paid === 0)));
  return { submitted, allowed, paid, outcome, valid };
}
export function buildProducts(
  files: SourceFile[],
  processing: ProcessingResult,
  domain: DomainSilver,
  privacy: PrivacyResult,
  finalizedOnly = false,
): ProductBundle {
  const builtAt = new Date().toISOString();
  const id = crypto.randomUUID();
  const kinds = new Set(files.map(datasetKind));
  const memberReferences = domain.tables.Member || [];
  const personById = new Map(
    processing.records.map((record) => [record.id, record]),
  );
  const members = [...memberReferences].sort((a, b) =>
    memberKey(a).localeCompare(memberKey(b)),
  );
  const memberTokens = new Map(
    members.map((row, i) => [
      memberKey(row),
      `MTK-${String(i + 1).padStart(6, "0")}`,
    ]),
  );
  const personTokens = new Map(
    privacy.tokenMappings.map((row) => [row.masterId, row.token]),
  );
  const coverage = domain.references.coverage || [];
  const headers = processing.retainedRows
    .filter((row) => row.source === "Claims")
    .sort((a, b) => a.sourceRecordId.localeCompare(b.sourceRecordId));
  const providers = new Map(
    (domain.references.providers || []).map((row) => [
      String(row.data.provider_id),
      String(row.data.practice),
    ]),
  );
  const lines = domain.references.claimLines || [];
  const claimRows: ClaimRecord[] = [];
  const lineRows: ClaimLineRecord[] = [];
  const claimTokenByNative = new Map<string, string>();
  let financialIssues = 0,
    foreignIssues = 0,
    lineIssues = 0,
    coverageWarnings = 0;
  for (const row of headers) {
    const f = financial(row);
    if (!f.valid) {
      financialIssues++;
      continue;
    }
    const member = members.find(
      (member) => memberKey(member) === memberKey({ ...row.fields }),
    );
    const person = member?.person_id
      ? personById.get(String(member.person_id))
      : undefined;
    const provider = providers.get(text(row.fields.provider_id));
    const owns = person?.canonicalRowIds.includes(row.id);
    if (
      !member ||
      !person ||
      !owns ||
      !provider ||
      !date(text(row.fields.service_date))
    ) {
      foreignIssues++;
      continue;
    }
    const claimLines = lines.filter(
      (line) => line.data.claim_id === row.sourceRecordId,
    );
    const lineTotal =
      Math.round(
        claimLines.reduce(
          (sum, line) => sum + (money(line.data.submitted_amount) || 0),
          0,
        ) * 100,
      ) / 100;
    if (!claimLines.length || Math.abs(lineTotal - f.submitted!) > 0.001) {
      lineIssues++;
      continue;
    }
    const recordedCoverage = coverage.filter(
      (period) => memberKey(period.data) === memberKey({ ...row.fields }),
    );
    const serviceDate = text(row.fields.service_date);
    const exception = !recordedCoverage.some(
      (period) =>
        String(period.data.start_date) <= serviceDate &&
        serviceDate <= String(period.data.end_date),
    );
    if (exception) coverageWarnings++;
    const claim_token = `CTK-${String(claimRows.length + 1).padStart(6, "0")}`;
    claimTokenByNative.set(row.sourceRecordId, claim_token);
    claimRows.push({
      claim_token,
      member_token: memberTokens.get(memberKey(member))!,
      service_month: serviceDate.slice(0, 7),
      provider,
      diagnosis: row.fields.diagnosis || "",
      submitted_amount: f.submitted!,
      allowed_amount: f.allowed,
      paid_amount: f.paid,
      outcome: f.outcome as ClaimRecord["outcome"],
      coverage_exception: exception,
    });
    for (const line of claimLines)
      lineRows.push({
        claim_token,
        line_number: Number(line.data.line_number),
        service_category: String(line.data.service_category),
        submitted_amount: money(line.data.submitted_amount)!,
      });
  }
  // Member summaries keep the full validated claim population; CLM-003 changes Claims 360 reporting only.
  const allClaimRows = [...claimRows];
  if (finalizedOnly) {
    const oldToNew = new Map<string, string>();
    const selected = claimRows.filter((row) => row.outcome !== "pending");
    for (const [index, row] of selected.entries())
      oldToNew.set(
        row.claim_token,
        `CTK-${String(index + 1).padStart(6, "0")}`,
      );
    claimRows.splice(
      0,
      claimRows.length,
      ...selected.map((row) => ({
        ...row,
        claim_token: oldToNew.get(row.claim_token)!,
      })),
    );
    const selectedLines = lineRows
      .filter((row) => oldToNew.has(row.claim_token))
      .map((row) => ({ ...row, claim_token: oldToNew.get(row.claim_token)! }));
    lineRows.splice(0, lineRows.length, ...selectedLines);
    for (const [key, token] of claimTokenByNative) {
      if (oldToNew.has(token))
        claimTokenByNative.set(key, oldToNew.get(token)!);
      else claimTokenByNative.delete(key);
    }
  }
  const claimDataComplete = ["claims", "claimLines", "providers"].every(
    (kind) => kinds.has(kind as DatasetKind),
  );
  const memberRows: MemberRecord[] = members.flatMap((member) => {
    const person = personById.get(String(member.person_id)),
      person_token = personTokens.get(String(member.person_id));
    if (!person || !person_token) return [];
    const member_token = memberTokens.get(memberKey(member))!;
    const associated = allClaimRows.filter(
      (claim) => claim.member_token === member_token,
    );
    const known = associated.filter((claim) => claim.paid_amount !== null);
    return [
      {
        member_token,
        person_token,
        as_of: domain.asOf,
        age_band: goldAgeBand(person.dob, `${domain.asOf}T00:00:00Z`),
        plan: String(member.plan),
        active_coverage: coverage.some(
          (period) =>
            memberKey(period.data) === memberKey(member) &&
            String(period.data.start_date) <= domain.asOf &&
            domain.asOf <= String(period.data.end_date),
        ),
        diagnoses: [...person.diagnosis],
        practices: [...person.practices],
        medications: [...person.medications],
        medication_events: person.events.map((event) => ({
          medication: event.medication,
          month: event.date.slice(0, 7),
        })),
        claim_count: claimDataComplete ? associated.length : null,
        known_paid_amount:
          claimDataComplete && known.length
            ? Math.round(
                known.reduce((sum, claim) => sum + claim.paid_amount!, 0) * 100,
              ) / 100
            : null,
        sources: [...person.sources],
      },
    ];
  });
  const privacyEvidence: ProductPrivacyFinding[] = [];
  if (canPublishGold(privacy)) {
    const audit = (
      product: ProductId,
      entity: string,
      row: DataRow,
      output: DataRow | undefined,
      mapping: Record<string, string>,
    ) => {
      const record = String(
        row.claim_id ||
          row.member_id ||
          row.provider_id ||
          row.coverage_id ||
          "reference",
      );
      const visit = (field: string, value: unknown) => {
        if (value === null || value === undefined || value === "") return;
        if (Array.isArray(value)) {
          value.forEach((v, i) => visit(`${field}[${i}]`, v));
          return;
        }
        if (typeof value === "object") {
          Object.entries(value as DataRow).forEach(([k, v]) =>
            visit(`${field}.${k}`, v),
          );
          return;
        }
        const root = field.split(/[.\[]/)[0],
          target = output ? mapping[root] || null : null;
        const operational = root === "provenance";
        const direct = !operational && /_id$|_key$/.test(root);
        const quasi = /date|period/.test(root);
        const treatment = !target
          ? "exclude"
          : quasi
            ? "generalize"
            : direct
              ? "replace"
              : "retain";
        privacyEvidence.push({
          product,
          entity,
          record,
          field,
          classification: operational
            ? "Operational metadata"
            : direct
              ? "Direct identifier"
              : quasi
                ? "Quasi-identifier"
                : "Clinical/financial attribute",
          treatment,
          target,
          before: value,
          after: target ? output![target] : null,
          reason: target
            ? `PRV-001: ${treatment} into the explicit ${product} allowlist.`
            : !output
              ? "The quality or reporting contract excludes this source row from the selected product."
              : "PRV-001: source-only identifier, detail or trace value excluded from this product.",
        });
      };
      Object.entries(row).forEach(([field, value]) => visit(field, value));
    };
    for (const member of members) {
      const output = memberRows.find(
        (row) => row.member_token === memberTokens.get(memberKey(member)),
      );
      audit("member360", "Member", member, output ? { ...output } : undefined, {
        member_id: "member_token",
        person_id: "person_token",
        plan: "plan",
      });
      const periods = (domain.tables.Coverage || []).filter(
        (period) => memberKey(period) === memberKey(member),
      );
      for (const period of periods)
        audit(
          "member360",
          "Coverage",
          period,
          output ? { ...output } : undefined,
          {},
        );
      if (output)
        privacyEvidence.push({
          product: "member360",
          entity: "Coverage",
          record: String(member.member_id),
          field: "effective_periods",
          classification: "Quasi-identifier",
          treatment: "derive",
          target: "active_coverage",
          before: periods.map((period) => ({
            start: period.start_date,
            end: period.end_date,
          })),
          after: output.active_coverage,
          reason: `REF-002: any recorded period containing ${domain.asOf}; this is not an adjudication decision.`,
        });
    }
    for (const row of domain.tables.Claim || []) {
      const output = claimRows.find(
        (claim) =>
          claim.claim_token === claimTokenByNative.get(String(row.claim_id)),
      );
      audit("claims360", "Claim", row, output ? { ...output } : undefined, {
        claim_id: "claim_token",
        member_id: "member_token",
        service_date: "service_month",
        provider_id: "provider",
        submitted_amount: "submitted_amount",
        diagnosis: "diagnosis",
      });
    }
    for (const row of domain.tables.Adjudication || []) {
      const output = claimRows.find(
        (claim) =>
          claim.claim_token === claimTokenByNative.get(String(row.claim_id)),
      );
      audit(
        "claims360",
        "Adjudication",
        row,
        output ? { ...output } : undefined,
        {
          claim_id: "claim_token",
          outcome: "outcome",
          allowed_amount: "allowed_amount",
          paid_amount: "paid_amount",
        },
      );
    }
    for (const row of domain.tables.ClaimLine || []) {
      const output = lineRows.find(
        (line) =>
          line.claim_token === claimTokenByNative.get(String(row.claim_id)) &&
          line.line_number === Number(row.line_number),
      );
      audit("claims360", "ClaimLine", row, output ? { ...output } : undefined, {
        claim_id: "claim_token",
        line_number: "line_number",
        service_category: "service_category",
        submitted_amount: "submitted_amount",
      });
    }
  }
  const common = [
    check(
      "PUB-001",
      "Published-quality Silver inputs",
      processing.records.length,
      canPublishSilver(processing) ? 0 : 1,
      "Resolved reviews, valid master provenance and clinical reconciliation",
    ),
    check(
      "PRV-001",
      "All three privacy steps and source snapshot agree",
      privacy.records.length,
      canPublishGold(privacy) &&
        JSON.stringify(
          [...privacy.inputSnapshots].sort((a, b) => a.id.localeCompare(b.id)),
        ) ===
          JSON.stringify(
            [...processing.records].sort((a, b) => a.id.localeCompare(b.id)),
          )
        ? 0
        : 1,
      "Private mappings remain outside product rows",
    ),
  ];
  const candidate = (
    productId: ProductId,
    rows: MemberRecord[] | ClaimRecord[],
    checks: Check[],
  ): ProductCandidate => ({
    projectionFingerprint: projectionFingerprint(
      canPublishGold(privacy) ? rows : [],
      canPublishGold(privacy) && productId === "claims360" ? lineRows : [],
    ),
    id: productId,
    published: false,
    builtAt,
    rows: canPublishGold(privacy) ? rows : [],
    lines: canPublishGold(privacy) && productId === "claims360" ? lineRows : [],
    checks: [
      ...common,
      check(
        "GOLD-001",
        "Required source tables available",
        CONTRACTS.find((c) => c.id === productId)!.dependencies.length,
        CONTRACTS.find((c) => c.id === productId)!.dependencies.filter(
          (k) => !kinds.has(k),
        ).length,
        "Missing dependencies block this product",
      ),
      ...checks,
    ],
  });
  const bundle: ProductBundle = {
    privacyEvidence,
    availableDatasets: [...kinds],
    personCount: processing.records.length,
    id,
    silverRunId: domain.runId,
    asOf: domain.asOf,
    builtAt,
    versions: { ...domain.versions },
    member360: candidate("member360", memberRows, [
      check(
        "REF-001",
        "Every member resolves to exactly one golden person",
        members.length,
        members.length - memberRows.length,
        "Unresolved member crosswalks block the linked product",
      ),
      check(
        "REF-002",
        "Coverage periods and references inspected",
        coverage.length,
        domain.issues.filter(
          (i) => i.disposition === "quarantined" && i.row.includes("coverage"),
        ).length,
        "Invalid coverage rows are visible and cannot silently change active coverage",
      ),
      check(
        "ASOF-001",
        "Medication events fall within the snapshot",
        processing.records.reduce((n, p) => n + p.events.length, 0),
        processing.records
          .flatMap((p) => p.events)
          .filter((e) => e.date > domain.asOf).length,
        "Rebuild against the intended analytical cutoff before publication",
      ),
      check(
        "member-population",
        "Nonempty member population",
        memberRows.length,
        memberRows.length ? 0 : 1,
        "No membership is inferred from a clinical patient ID",
      ),
      check(
        "member-claims",
        "Related claim financial facts are validated",
        headers.length,
        claimDataComplete ? financialIssues + foreignIssues + lineIssues : 0,
        claimDataComplete
          ? "Bad financial facts block member financial summaries"
          : "Claims source is absent; claim measures are unavailable",
      ),
    ]),
    claims360: candidate("claims360", claimRows, [
      check(
        "CLM-001",
        "Supplied outcomes and nonnegative amounts",
        headers.length,
        financialIssues,
        "Pending is unknown; paid <= allowed <= submitted",
      ),
      check(
        "REF-001",
        "Member, person, provider and service-date links",
        headers.length,
        foreignIssues,
        "Joins use keys, not display labels",
      ),
      check(
        "CLM-002",
        "Header and line amounts reconcile",
        headers.length,
        lineIssues,
        "Header totals are counted once per claim",
      ),
      check(
        "REF-002",
        "Service within recorded coverage",
        claimRows.length,
        coverageWarnings,
        "Warning only; no denial is inferred",
        false,
      ),
      check(
        "ASOF-001",
        "Claim service dates fall within the snapshot",
        headers.length,
        headers.filter((row) => String(row.fields.service_date) > domain.asOf)
          .length,
        "Build time and service-period cutoff are distinct",
      ),
      check(
        "claim-population",
        "Nonempty claim population",
        claimRows.length,
        claimRows.length ? 0 : 1,
        "Only validated distinct headers enter the product",
      ),
    ]),
  };
  for (const productId of ["member360", "claims360"] as const)
    bundle[productId].checks.push(...validateProduct(bundle, productId));
  return bundle;
}
export function validateProduct(bundle: ProductBundle, id: ProductId): Check[] {
  const candidate = bundle[id],
    contract = CONTRACTS.find((c) => c.id === id)!;
  const badAllowlist = candidate.rows.filter(
    (row) =>
      Object.keys(row).sort().join("|") !==
      [...contract.allowlist].sort().join("|"),
  ).length;
  const rows = candidate.rows as unknown as DataRow[];
  const key = id === "member360" ? "member_token" : "claim_token";
  const invalid = rows.filter(
    (row) => !/^\w+TK-\d{6}$/.test(String(row[key])),
  ).length;
  const duplicates = rows.length - new Set(rows.map((row) => row[key])).size;
  let formats = 0,
    reconciliation = 0;
  if (id === "claims360") {
    for (const row of candidate.rows as ClaimRecord[]) {
      const associated = candidate.lines.filter(
        (line) => line.claim_token === row.claim_token,
      );
      if (
        !(bundle.member360.rows as MemberRecord[]).some(
          (member) => member.member_token === row.member_token,
        )
      )
        reconciliation++;
      const total = associated.reduce(
        (sum, line) => sum + line.submitted_amount,
        0,
      );
      if (
        !/^\d{4}-(0[1-9]|1[0-2])$/.test(row.service_month) ||
        money(row.submitted_amount) === null ||
        !["approved", "denied", "pending"].includes(row.outcome) ||
        (row.outcome === "pending"
          ? row.allowed_amount !== null || row.paid_amount !== null
          : money(row.allowed_amount) === null ||
            money(row.paid_amount) === null ||
            row.allowed_amount === null ||
            row.paid_amount === null ||
            row.paid_amount > row.allowed_amount ||
            row.allowed_amount > row.submitted_amount ||
            (row.outcome === "denied" &&
              (row.allowed_amount !== 0 || row.paid_amount !== 0)))
      )
        formats++;
      if (
        !associated.length ||
        Math.abs(total - row.submitted_amount) > 0.001 ||
        new Set(associated.map((line) => line.line_number)).size !==
          associated.length
      )
        reconciliation++;
    }
    reconciliation += candidate.lines.filter(
      (line) =>
        Object.keys(line).sort().join("|") !==
          ["claim_token", "line_number", "service_category", "submitted_amount"]
            .sort()
            .join("|") ||
        !rows.some((row) => row.claim_token === line.claim_token) ||
        money(line.submitted_amount) === null ||
        !Number.isInteger(line.line_number) ||
        line.line_number < 1,
    ).length;
  } else {
    for (const row of candidate.rows as MemberRecord[]) {
      if (
        !["0–17", "18–34", "35–49", "50–64", "65+", "Unknown"].includes(
          row.age_band,
        ) ||
        row.as_of !== bundle.asOf ||
        !/^PTK-\d{6}$/.test(row.person_token) ||
        typeof row.active_coverage !== "boolean" ||
        typeof row.plan !== "string" ||
        ![row.diagnoses, row.medications, row.practices, row.sources].every(
          (values) =>
            Array.isArray(values) &&
            values.every((value) => typeof value === "string"),
        ) ||
        !Array.isArray(row.medication_events) ||
        row.medication_events.some(
          (event) =>
            Object.keys(event).sort().join("|") !== "medication|month" ||
            !/^\d{4}-(0[1-9]|1[0-2])$/.test(event.month),
        )
      )
        formats++;
    }
  }
  return [
    check(
      "projection-integrity",
      "Output matches its constructed snapshot",
      rows.length,
      Number(
        projectionFingerprint(candidate.rows, candidate.lines) !==
          candidate.projectionFingerprint,
      ),
      "Mutating, deleting or inserting output after construction requires a rebuild",
    ),
    check(
      "allowlist",
      "Exact product output allowlist",
      rows.length,
      badAllowlist,
      "No direct identifiers or trace keys in the published product",
    ),
    check(
      "tokens",
      "Unique demonstration row tokens",
      rows.length,
      invalid + duplicates,
      "Tokens are sequential, not cryptographic; shared member joins use the same mapping",
    ),
    check(
      "representations",
      "Valid money, dates and outcome representations",
      rows.length,
      formats,
      "Unknown values remain null; months and bands are explicit",
    ),
    check(
      "grain-reconciliation",
      "Declared row grains and line references",
      rows.length,
      reconciliation,
      "No repeated headers or orphan lines",
    ),
    check(
      "nonempty",
      "Product contains output rows",
      rows.length,
      rows.length ? 0 : 1,
      "An empty candidate cannot publish",
    ),
  ];
}
export function canPublishProduct(
  bundle: ProductBundle | null,
  id: ProductId,
): boolean {
  if (!bundle) return false;
  return [
    ...bundle[id].checks.filter(
      (c) =>
        ![
          "allowlist",
          "tokens",
          "representations",
          "grain-reconciliation",
          "nonempty",
          "projection-integrity",
        ].includes(c.id),
    ),
    ...validateProduct(bundle, id),
  ].every((c) => !c.blocking || c.passed);
}
export function publishProduct(
  bundle: ProductBundle,
  id: ProductId,
): ProductBundle {
  if (!canPublishProduct(bundle, id))
    throw new Error(
      "Resolve this product’s blocking validation failures before publication.",
    );
  return {
    ...bundle,
    [id]: {
      ...bundle[id],
      published: true,
      checks: [
        ...bundle[id].checks.filter(
          (c) =>
            ![
              "allowlist",
              "tokens",
              "representations",
              "grain-reconciliation",
              "nonempty",
              "projection-integrity",
            ].includes(c.id),
        ),
        ...validateProduct(bundle, id),
      ],
    },
  };
}
