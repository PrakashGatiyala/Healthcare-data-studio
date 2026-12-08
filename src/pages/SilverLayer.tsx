import {
  ArrowRight,
  Check,
  FileCheck2,
  Layers,
  ShieldCheck,
  UserRound,
  X,
} from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { useApp } from "../context/AppContext";
import DataTable from "../components/DataTable";
import {
  CANONICAL_SCHEMA,
  MASTER_SCHEMA,
  SILVER_STEPS,
  CONNECTORS,
  canPublishSilver,
  formatNumber,
} from "../services/mockService";
import type { CanonicalRow, DataRow, MasterRecord } from "../types";

const referenceIds = new Set(["PAT-1001", "PAT-1099"]);
const isReference = (row: CanonicalRow) =>
  referenceIds.has(row.fields.patient_id?.trim().toUpperCase() || "");
const quote = (value: unknown) =>
  value === null ? "null" : JSON.stringify(value);
const canonicalTable = (rows: CanonicalRow[]): DataRow[] =>
  rows.map((row) => ({
    Locator: row.id,
    Feed: row.source,
    "Native key": row.sourceRecordId,
    "Patient ID": row.fields.patient_id,
    Name: row.fields.patient_name,
    DOB: row.fields.dob,
    Email: row.fields.email,
    "Claim amount": row.fields.amount,
    Medication: row.fields.medication,
    "Event date": row.fields.dispense_date,
  }));
const masterTable = (records: MasterRecord[]): DataRow[] =>
  records.map((record) => ({
    Master: record.id,
    "Patient ID": record.patientId,
    Aliases: record.patientIds.join(", "),
    Name: record.name,
    DOB: record.dob,
    Phone: record.phone,
    Email: record.email,
    "Source feeds": record.sources.join(", "),
    "Retained rows": record.canonicalRowIds.length,
    Claims: record.claims.map((claim) => claim.id).join(", "),
    "Medication events": record.events
      .map((event) => `${event.id}: ${event.medication} (${event.date})`)
      .join("; "),
    "Match score": record.confidence
      ? `${record.confidence}/100 · heuristic`
      : "Single input",
  }));

export default function SilverLayer() {
  const { state, busy, process, review, publishSilver } = useApp();
  const navigate = useNavigate();
  const result = state.processing;
  const total = state.files.reduce((sum, file) => sum + file.rows.length, 0);
  const pending = result?.reviews.filter((item) => !item.decision).length || 0;
  const valid = canPublishSilver(result);
  const referenceRows = result?.canonicalRows.filter(isReference) || [];
  const refRowIds = new Set(referenceRows.map((row) => row.id));
  const referenceMasters =
    result?.records.filter((record) =>
      record.patientIds.some((id) => referenceIds.has(id)),
    ) || [];
  const referenceBase =
    result?.baseRecords.filter((record) =>
      record.patientIds.some((id) => referenceIds.has(id)),
    ) || [];
  const schemaReference =
    referenceRows.find((row) => row.source === "EHR") || referenceRows[0];
  const cleansingRejected = new Set(
    result?.issues
      .filter(
        (issue) =>
          issue.severity === "error" && issue.code !== "duplicate_conflict",
      )
      .map((issue) => issue.rowId),
  );
  const eligibleRows =
    result?.cleansedRows.filter((row) => !cleansingRejected.has(row.id)) || [];
  const stages = result?.stages || SILVER_STEPS;

  function snapshots(id: string): { input: DataRow[]; output: DataRow[] } {
    if (!result) return { input: [], output: [] };
    switch (id) {
      case "schema":
        return {
          input: result.canonicalRows.map((row) => ({
            Locator: row.id,
            Feed: row.source,
            "Raw source record": row.raw,
          })),
          output: canonicalTable(result.canonicalRows),
        };
      case "cleansing":
        return {
          input: canonicalTable(result.canonicalRows),
          output: canonicalTable(eligibleRows),
        };
      case "deduplication":
        return {
          input: canonicalTable(eligibleRows),
          output: canonicalTable(result.retainedRows),
        };
      case "matching":
        return {
          input: canonicalTable(result.retainedRows),
          output: masterTable(result.baseRecords),
        };
      default:
        return {
          input: masterTable(result.baseRecords),
          output: masterTable(result.records),
        };
    }
  }

  return (
    <>
      <div className="heading">
        <div>
          <div className="eyebrow">02 / Silver</div>
          <h1>Processing &amp; master data</h1>
          <p>
            Inspect the canonical contract, transformation evidence and
            publication checks.
          </p>
        </div>
        <span className="pill">Executable local rules · Synthetic data</span>
      </div>
      {!state.bronze && (
        <div className="notice">
          Connect a source, complete its checks and ingest valid extracts into
          Bronze before processing. <Link to="/">Go to Dashboard →</Link>
        </div>
      )}
      <section className="card">
        <div className="row">
          <div>
            <h2>
              <Layers size={19} />
              Bronze input summary
            </h2>
            <p>
              {state.files.length} valid connector extracts ·{" "}
              {formatNumber(total)} source rows
            </p>
          </div>
          <span className={`pill ${state.bronze ? "ok" : "warn"}`}>
            {state.bronze ? "Bronze available" : "Not ingested"}
          </span>
        </div>
        <div className="sourcepills">
          {CONNECTORS.map(({ id, name, source }) => (
            <span className="pill" key={id}>
              {name} / {source} ·{" "}
              {formatNumber(
                state.files
                  .filter((file) => file.connectorId === id)
                  .reduce((sum, file) => sum + file.rows.length, 0),
              )}{" "}
              rows
            </span>
          ))}
        </div>
        <div className="referencebanner">
          <UserRound size={18} />
          <span>
            <b>Reference patient: Sarah Johnson · PAT-1001</b>
            <small>
              Follow the same patient through every step. Sara Jonson / PAT-1099
              remains a separate candidate until a merge is approved.
            </small>
          </span>
        </div>
      </section>

      <section className="card" aria-label="Canonical schema">
        <div className="row">
          <div>
            <h2>Canonical schema</h2>
            <p>
              The source-record contract used before identity grouping. Optional
              values can be absent; invalid required values are quarantined.
            </p>
          </div>
          <span className="pill">Source record → Patient master</span>
        </div>
        <DataTable rows={CANONICAL_SCHEMA} pageSize={15} />
        <details className="evidencedetails">
          <summary>Patient-master schema and survivorship contract</summary>
          <DataTable rows={MASTER_SCHEMA} pageSize={15} />
        </details>
      </section>

      <div className="heading sectiongap">
        <div>
          <h2>Transformation pipeline</h2>
          <p>
            One run records the inputs, outputs and evidence for all five
            stages.
          </p>
        </div>
        <button
          className="btn"
          disabled={!!busy || !state.bronze || !!result}
          onClick={process}
        >
          Run processing
        </button>
      </div>
      {result && (
        <div className="grid g4 silvermetrics">
          {[
            ["Input source rows", result.inputCount],
            ["Quarantined rows", result.quarantine.length],
            ["Duplicates removed", result.duplicateCount],
            ["Retained source rows", result.retainedRows.length],
          ].map(([label, value]) => (
            <div className="card" key={label}>
              <div className="muted">{label}</div>
              <div className="metric">{formatNumber(Number(value))}</div>
            </div>
          ))}
        </div>
      )}

      {stages.map((step, index) => {
        const measured = result?.stages.find((stage) => stage.id === step.id);
        const io = result ? snapshots(step.id) : null;
        return (
          <details
            className="card silverstep"
            key={step.id}
            open={step.id === "schema"}
            aria-label={step.title}
          >
            <summary>
              <span className="num">{index + 1}</span>
              <span className="steptitle">{step.title}</span>
              <span className={`pill ${result ? "ok" : ""}`}>
                {result
                  ? step.id === "survivorship" && pending
                    ? `${pending} review pending`
                    : "Evidence available"
                  : "Not run"}
              </span>
            </summary>
            <div className="stepbody">
              <ul className="rulelist">
                {step.rules.map((rule) => (
                  <li key={rule}>{rule}</li>
                ))}
              </ul>
              {measured && (
                <>
                  <div className="stagecounts">
                    <b>{measured.inputCount}</b> {measured.inputUnit}
                    <ArrowRight size={16} />
                    <b>{measured.outputCount}</b> {measured.outputUnit}
                  </div>
                  <p>{measured.summary}</p>
                </>
              )}
              <div className="referenceheading">
                <UserRound size={17} />
                <h3>Sarah Johnson · Reference example</h3>
              </div>
              {!result ? (
                <p className="empty">
                  Run processing to inspect actual source-derived evidence for
                  Sarah. No transformations have been executed yet.
                </p>
              ) : !referenceRows.length ? (
                <p className="empty">
                  Sarah’s source records are unavailable in this batch. Connect
                  the relevant sources and ingest Bronze to follow this example.
                </p>
              ) : (
                <>
                  {step.id === "schema" && (
                    <>
                      <div className="grid g2 snapshotgrid">
                        <div>
                          <h4>
                            Before · {schemaReference.source} raw source record
                          </h4>
                          <pre className="jsonpreview">
                            {JSON.stringify(schemaReference.raw, null, 2)}
                          </pre>
                        </div>
                        <div>
                          <h4>After · Canonical fields (not yet cleansed)</h4>
                          <pre className="jsonpreview">
                            {JSON.stringify(schemaReference.fields, null, 2)}
                          </pre>
                        </div>
                      </div>
                      <h4>Recorded field mappings for this source row</h4>
                      <DataTable
                        rows={schemaReference.mappings.map((mapping) => ({
                          "Source field": mapping.sourceField,
                          "Canonical field": mapping.canonicalField,
                          "Raw value": quote(
                            schemaReference.raw[mapping.sourceField],
                          ),
                        }))}
                        pageSize={15}
                      />
                      <p className="muted">
                        Provenance: {schemaReference.id} · native key{" "}
                        {schemaReference.sourceRecordId}. The other source rows
                        are retained independently in the snapshots below.
                      </p>
                    </>
                  )}
                  {step.id === "cleansing" && (
                    <>
                      <DataTable
                        rows={result.changes
                          .filter((change) => refRowIds.has(change.rowId))
                          .map((change) => ({
                            "Source row": change.rowId,
                            Patient: change.patientId,
                            Field: change.field,
                            Before: quote(change.before),
                            After: quote(change.after),
                            Rule: change.rule,
                          }))}
                        empty="No field changes were needed for Sarah in the available records."
                        pageSize={15}
                      />
                      <h4>Validation issues across the source batch</h4>
                      <DataTable
                        rows={result.issues
                          .filter(
                            (issue) => issue.code !== "duplicate_conflict",
                          )
                          .map((issue) => ({
                            "Source row": issue.rowId,
                            Field: issue.field,
                            Severity: issue.severity,
                            Disposition:
                              issue.severity === "error"
                                ? "Row quarantined"
                                : "Optional field omitted",
                            Reason: issue.message,
                          }))}
                        empty="No source validation issues found."
                      />
                    </>
                  )}
                  {step.id === "deduplication" && (
                    <>
                      <p>
                        Sarah’s input family has {referenceRows.length} source
                        rows. After cleansing and duplicate decisions,{" "}
                        {result.retainedRows.filter(isReference).length}{" "}
                        independent source rows remain; candidate PAT-1099 is
                        still separate.
                      </p>
                      <DataTable
                        rows={result.duplicates
                          .filter((duplicate) =>
                            refRowIds.has(duplicate.retainedRowId),
                          )
                          .map((duplicate) => ({
                            "Business key": duplicate.businessKey,
                            Retained: duplicate.retainedRowId,
                            Removed: duplicate.duplicateRowId,
                            Decision:
                              "Identical normalized payload; duplicate locator retained in provenance",
                          }))}
                        empty="No duplicate source rows for Sarah in this batch."
                      />
                      {result.duplicates
                        .filter((item) => refRowIds.has(item.retainedRowId))
                        .map((duplicate) => (
                          <div
                            className="grid g2 snapshotgrid"
                            key={duplicate.duplicateRowId}
                          >
                            <div>
                              <h4>Retained normalized claim</h4>
                              <pre className="jsonpreview">
                                {JSON.stringify(
                                  result.cleansedRows.find(
                                    (row) => row.id === duplicate.retainedRowId,
                                  )?.fields,
                                  null,
                                  2,
                                )}
                              </pre>
                            </div>
                            <div>
                              <h4>Removed duplicate · Same payload</h4>
                              <pre className="jsonpreview">
                                {JSON.stringify(
                                  result.cleansedRows.find(
                                    (row) =>
                                      row.id === duplicate.duplicateRowId,
                                  )?.fields,
                                  null,
                                  2,
                                )}
                              </pre>
                            </div>
                          </div>
                        ))}
                    </>
                  )}
                  {step.id === "matching" && (
                    <>
                      <h4>Automatic links before stewardship</h4>
                      <DataTable
                        rows={result.matches
                          .filter((match) =>
                            match.rowIds.some((id) => refRowIds.has(id)),
                          )
                          .map((match) => ({
                            Master: match.masterId,
                            Rule: match.rule,
                            "Retained input locators": match.rowIds.join("; "),
                          }))}
                      />
                      <h4>Sarah and the unmerged candidate</h4>
                      <DataTable rows={masterTable(referenceBase)} />
                      {result.reviews
                        .filter((item) =>
                          referenceBase.some(
                            (master) =>
                              master.id === item.leftId ||
                              master.id === item.rightId,
                          ),
                        )
                        .map((item) => (
                          <div className="match-evidence" key={item.id}>
                            <p>
                              <b>
                                {item.leftName} ↔ {item.rightName}
                              </b>{" "}
                              · {item.confidence}/100 heuristic candidate score
                            </p>
                            <DataTable
                              rows={item.evidence.map((evidence) => ({
                                Field: evidence.field,
                                Left: evidence.left,
                                Right: evidence.right,
                                Evidence: evidence.result,
                              }))}
                            />
                            <p className="muted">
                              {item.reason} The base candidate snapshot remains
                              separate even after a stewardship decision; the
                              next stage shows its effect.
                            </p>
                          </div>
                        ))}
                    </>
                  )}
                  {step.id === "survivorship" && (
                    <>
                      <p>
                        {pending
                          ? "Provisional masters: resolve the review queue below before publication."
                          : "Current masters reflect the recorded stewardship decisions."}{" "}
                        Name differences and source IDs are retained in the
                        evidence.
                      </p>
                      <DataTable rows={masterTable(referenceMasters)} />
                      <h4>Field-by-field source selection</h4>
                      <DataTable
                        rows={result.survivorship
                          .filter((decision) =>
                            referenceMasters.some(
                              (master) => master.id === decision.masterId,
                            ),
                          )
                          .map((decision) => ({
                            Master: decision.masterId,
                            Field: decision.field,
                            "Selected value": decision.value || "Absent",
                            "Winning row": decision.winnerRowId || "None",
                            Candidates: decision.candidates
                              .map(
                                (candidate) =>
                                  `${quote(candidate.value)} [${candidate.source} / ${candidate.sourceRecordId}]`,
                              )
                              .join("; "),
                            Reason: decision.reason,
                          }))}
                      />
                      <h4>Preserved claims and medication events</h4>
                      <DataTable
                        rows={referenceMasters.flatMap((master) => [
                          ...master.claims.map((claim) => ({
                            Master: master.id,
                            Type: "Claim",
                            ID: claim.id,
                            Value: String(claim.amount),
                            Detail: [claim.diagnosis, claim.practice]
                              .filter(Boolean)
                              .join(" · "),
                            Provenance: claim.provenance.join("; "),
                          })),
                          ...master.events.map((event) => ({
                            Master: master.id,
                            Type: "Medication event",
                            ID: event.id,
                            Value: event.medication,
                            Detail: event.date,
                            Provenance: event.provenance.join("; "),
                          })),
                        ])}
                      />
                    </>
                  )}
                </>
              )}
              {io && (
                <details className="evidencedetails">
                  <summary>
                    Inspect all stage inputs and outputs · {io.input.length} →{" "}
                    {io.output.length}
                  </summary>
                  <h4>Input snapshot</h4>
                  <DataTable rows={io.input} />
                  <h4>Output snapshot</h4>
                  <DataTable rows={io.output} />
                </details>
              )}
            </div>
          </details>
        );
      })}

      <section className="card" aria-label="Steward review queue">
        <div className="row">
          <div>
            <h2>Steward review queue</h2>
            <p>
              Review the conflicting identifiers and demographic evidence before
              deciding.
            </p>
          </div>
          <span className={`pill ${pending ? "warn" : result ? "ok" : ""}`}>
            {result ? `${pending} pending` : "Not run"}
          </span>
        </div>
        {!result ? (
          <p className="empty">
            Run processing to generate actual identity candidates.
          </p>
        ) : !result.reviews.length ? (
          <p className="empty">
            No potential identity conflicts found. Publication still requires
            the validation matrix to pass.
          </p>
        ) : (
          result.reviews.map((item) => (
            <article className="reviewitem" key={item.id}>
              <div className="row">
                <h3>
                  {item.leftName || "Unnamed"} ↔ {item.rightName || "Unnamed"}
                </h3>
                <span className="pill warn">
                  {item.confidence}/100 · Heuristic
                </span>
              </div>
              <p>{item.reason}</p>
              <DataTable
                rows={item.evidence.map((evidence) => ({
                  Field: evidence.field,
                  [item.leftId]: evidence.left,
                  [item.rightId]: evidence.right,
                  Evidence: evidence.result,
                }))}
              />
              <p className="muted">
                Approving records your verification decision; this demo cannot
                establish a real patient’s identity.
              </p>
              {item.decision ? (
                <div className="reviewdecision">
                  <span className="pill ok">
                    {item.decision === "approved"
                      ? "Approved · Merged"
                      : "Rejected · Kept separate"}
                  </span>
                  {!state.silver && (
                    <button
                      className="textbtn"
                      disabled={!!busy}
                      onClick={() => review(item.id, null)}
                    >
                      Undo
                    </button>
                  )}
                </div>
              ) : (
                <div className="actions">
                  <button
                    className="btn secondary small"
                    disabled={!!busy}
                    onClick={() => review(item.id, "rejected")}
                  >
                    <X size={14} />
                    Reject merge
                  </button>
                  <button
                    className="btn small"
                    disabled={!!busy}
                    onClick={() => review(item.id, "approved")}
                  >
                    <Check size={14} />
                    Approve merge
                  </button>
                </div>
              )}
            </article>
          ))
        )}
      </section>

      <section className="card" aria-label="Silver validation matrix">
        <div className="row">
          <div>
            <h2>
              <ShieldCheck size={19} />
              Pre-publication validation matrix
            </h2>
            <p>
              Quarantined source rows and optional warnings are visible;
              unresolved reviews or failed output checks block publication.
            </p>
          </div>
          <span className={`pill ${valid ? "ok" : "warn"}`}>
            {result
              ? valid
                ? "Ready to publish"
                : "Publication blocked"
              : "Not run"}
          </span>
        </div>
        {result ? (
          <div
            className="tablewrap"
            role="region"
            aria-label="Validation rules"
            tabIndex={0}
          >
            <table>
              <thead>
                <tr>
                  <th scope="col">Rule</th>
                  <th scope="col">Severity</th>
                  <th scope="col">Checked</th>
                  <th scope="col">Issues</th>
                  <th scope="col">Result</th>
                  <th scope="col">Disposition / publication impact</th>
                </tr>
              </thead>
              <tbody>
                {result.validations.map((check) => (
                  <tr key={check.id}>
                    <th scope="row">{check.rule}</th>
                    <td>{check.severity}</td>
                    <td>{check.population}</td>
                    <td>{check.issueCount}</td>
                    <td>
                      <span
                        className={`pill ${check.status === "pass" ? "ok" : "warn"}`}
                      >
                        {check.status === "blocked"
                          ? "Blocked"
                          : check.status === "pass"
                            ? "Pass"
                            : check.status === "quarantined"
                              ? "Quarantined"
                              : "Warning"}
                      </span>
                    </td>
                    <td className="validationdetail">{check.disposition}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="empty">
            Run processing to calculate validation results before publishing to
            Silver.
          </p>
        )}
        {!!result?.quarantine.length && (
          <details className="evidencedetails" open>
            <summary>
              Quarantined source rows · {result.quarantine.length} excluded
            </summary>
            <DataTable
              rows={result.quarantine.map(({ row, reasons }) => ({
                Locator: row.id,
                "Patient ID": row.fields.patient_id,
                Feed: row.source,
                "Native key": row.sourceRecordId,
                Reason: reasons.join("; "),
                "Source payload": row.raw,
              }))}
            />
          </details>
        )}
      </section>

      <section className="card">
        <div className="row">
          <div>
            <h2>
              <FileCheck2 size={19} />
              Silver master preview
            </h2>
            <p>
              {result
                ? `${result.records.length} output patient masters from ${result.retainedRows.length} retained source rows. ${result.quarantine.length} source rows quarantined; ${result.duplicateCount} duplicates removed.`
                : "Process Bronze data to inspect the provisional patient masters."}
            </p>
          </div>
          <span className={`pill ${state.silver ? "ok" : ""}`}>
            {state.silver ? "Published" : "Provisional"}
          </span>
        </div>
        <DataTable
          rows={result ? masterTable(result.records) : []}
          empty="No processed masters yet."
        />
        {result && (
          <p className="muted">
            {result.inputCount} source rows = {result.quarantine.length}{" "}
            quarantined + {result.duplicateCount} duplicates +{" "}
            {result.retainedRows.length} retained. Source-row counts and
            patient-master counts describe different units.
          </p>
        )}
        <div className="actions">
          <button
            className="btn"
            disabled={!!busy || !valid || state.silver}
            onClick={async () => {
              if (await publishSilver()) navigate("/gold");
            }}
          >
            Publish to Silver <ArrowRight size={15} />
          </button>
          {state.silver && (
            <Link className="btn secondary" to="/gold">
              Continue to Gold <ArrowRight size={15} />
            </Link>
          )}
        </div>
      </section>
      <div className="notice">
        Realistic synthetic-data demonstration: rules and counts execute
        locally; source priorities are explicit demo policies. Match scores are
        heuristic, not clinical probabilities. These checks are not production
        MDM, clinical validation or an external terminology service.
      </div>
    </>
  );
}
