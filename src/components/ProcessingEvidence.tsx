import { useApp } from "../context/AppContext";
import { DATASETS } from "../model/registry";
import DataTable from "./DataTable";
export default function ProcessingEvidence({ focus }: { focus?: string }) {
  const { state } = useApp();
  const r = state.processing;
  if (!r)
    return (
      <p className="empty">
        Run Silver processing to see recorded evidence. Rules and schemas are
        available before execution.
      </p>
    );
  return (
    <>
      <div className="run-banner">
        <b>Run {state.domain?.runId}</b>
        <span>
          {state.domain?.processedAt} · snapshot {state.domain?.asOf}
        </span>
      </div>
      {r.stages.map((stage) => (
        <details
          key={stage.id}
          className="evidence-panel"
          open={focus ? focus === stage.id : stage.id === "schema"}
        >
          <summary>
            {stage.title}
            <span>
              {stage.inputCount} → {stage.outputCount} {stage.outputUnit}
            </span>
          </summary>
          <div className="evidence-body">
            <ul>
              {stage.rules.map((rule) => (
                <li key={rule}>{rule}</li>
              ))}
            </ul>
            <p>{stage.summary}</p>
            {stage.id === "schema" && (
              <>
                <h3>Raw → canonical: genuine field mapping</h3>
                <DataTable
                  rows={r.canonicalRows.flatMap((row) =>
                    row.mappings.map((m) => ({
                      Locator: row.id,
                      Patient: row.fields.patient_id,
                      Source: m.sourceField,
                      Canonical: m.canonicalField,
                      Before: row.raw[m.sourceField],
                      After: row.fields[m.canonicalField],
                    })),
                  )}
                />
                <details>
                  <summary>All raw and canonical rows</summary>
                  <DataTable
                    rows={r.canonicalRows.map((row) => ({
                      Locator: row.id,
                      Raw: row.raw,
                      Canonical: row.fields,
                    }))}
                  />
                </details>
              </>
            )}
            {stage.id === "cleansing" && (
              <>
                <h3>Measured field changes</h3>
                <DataTable
                  rows={r.changes.map((c) => ({
                    Locator: c.rowId,
                    Patient: c.patientId,
                    Field: c.field,
                    Before: JSON.stringify(c.before),
                    After: JSON.stringify(c.after),
                    Rule: c.rule,
                  }))}
                />
                <h3>Validation issues</h3>
                <DataTable
                  rows={r.issues.map((i) => ({
                    Locator: i.rowId,
                    Field: i.field,
                    Severity: i.severity,
                    Reason: i.message,
                  }))}
                />
              </>
            )}
            {stage.id === "deduplication" && (
              <>
                <DataTable
                  rows={r.duplicates.map((d) => ({
                    Key: d.businessKey,
                    Retained: d.retainedRowId,
                    Duplicate: d.duplicateRowId,
                    Reason:
                      "Identical normalized payload; duplicate provenance retained",
                  }))}
                />
                <h3>Quarantine</h3>
                <DataTable
                  rows={r.quarantine.map((q) => ({
                    Locator: q.row.id,
                    Raw: q.row.raw,
                    Reasons: q.reasons,
                  }))}
                  empty="No quarantined clinical rows."
                />
              </>
            )}
            {stage.id === "matching" && (
              <>
                <h3>Exact links from verified crosswalks</h3>
                <DataTable
                  rows={r.matches.map((m) => ({
                    Person: m.masterId,
                    Rule: m.rule,
                    Contributions: m.rowIds,
                  }))}
                />
                {r.reviews.map((review) => (
                  <div className="inspector-section" key={review.id}>
                    <h3>
                      {review.leftName} ↔ {review.rightName}
                    </h3>
                    <p>
                      {review.model?.recommendation} · {review.confidence}/100 ·{" "}
                      {review.model?.version}
                    </p>
                    <p className="muted">
                      Simulated feature-weighted scoring; no model was trained
                      and this score is not a match probability.
                    </p>
                    <DataTable
                      rows={(review.model?.features || []).map((f) => ({
                        Feature: f.field,
                        Left: f.left,
                        Right: f.right,
                        Weight: f.weight,
                        Contribution: f.contribution,
                        Evidence: f.result,
                      }))}
                    />
                    <DataTable rows={review.evidence.map((e) => ({ ...e }))} />
                  </div>
                ))}
              </>
            )}
            {stage.id === "survivorship" && (
              <>
                <h3>Competing values and selected source</h3>
                <DataTable
                  rows={r.survivorship.map((s) => ({
                    Patient: s.patientId,
                    Field: s.field,
                    Selected: s.value,
                    Winner: s.winnerRowId,
                    Candidates: s.candidates,
                    Rule: s.reason,
                  }))}
                />
                <h3>Distinct transactions preserved</h3>
                <DataTable
                  rows={r.records.flatMap((p) => [
                    ...p.claims.map((c) => ({
                      Person: p.id,
                      Type: "Claim",
                      ID: c.id,
                      Value: String(c.amount),
                      Provenance: c.provenance,
                    })),
                    ...p.events.map((e) => ({
                      Person: p.id,
                      Type: "Medication",
                      ID: e.id,
                      Value: e.medication,
                      Provenance: e.provenance,
                    })),
                  ])}
                />
              </>
            )}
          </div>
        </details>
      ))}
      <section className="inspector-section">
        <h3>Canonical entity tables</h3>
        <p>
          Clinical rows and reference rows have distinct grains. The 26-row
          clinical baseline is reconciled independently of membership, coverage,
          providers and lines.
        </p>
        {Object.entries(state.domain?.tables || {}).map(([name, rows]) => (
          <details className="evidence-panel" key={name}>
            <summary>
              {name}
              <span>{rows.length} rows</span>
            </summary>
            <div className="evidence-body">
              <DataTable rows={rows} />
            </div>
          </details>
        ))}
      </section>
      <h3>Reference validation</h3>
      <DataTable
        rows={(state.domain?.issues || []).map((i) => ({ ...i }))}
        empty="No reference-table issues."
      />
      <h3>Clinical publication checks</h3>
      <DataTable
        rows={r.validations.map((v) => ({
          Rule: v.rule,
          Severity: v.severity,
          Checked: v.population,
          Issues: v.issueCount,
          Result: v.status,
          Disposition: v.disposition,
        }))}
      />
      <h3>Input table manifest</h3>
      <DataTable
        rows={state.files.map((f) => ({
          Extract: f.name,
          Table: DATASETS[f.name]?.label || f.source,
          Rows: f.rows.length,
        }))}
      />
    </>
  );
}
