import { useState } from "react";
import { ArrowRight, Database, ShieldCheck, UserRound } from "lucide-react";
import { Link } from "react-router-dom";
import { useApp } from "../context/AppContext";
import DataTable from "../components/DataTable";
import {
  GOLD_STEPS,
  canPublishGold,
  formatNumber,
} from "../services/mockService";
import type { GoldRecord, PrivacyFinding, PrivacyOptions } from "../types";

const descriptions: Record<keyof PrivacyOptions, string> = {
  identify:
    "Classify the full published master, including aliases, events and provenance.",
  deidentify:
    "Exclude identity/trace fields, generalize dates and retain approved summaries.",
  tokenize:
    "Assign sequential demonstration tokens, with internal mappings kept separate.",
};
const findingRows = (findings: PrivacyFinding[]) =>
  findings.map((finding) => ({
    Master: finding.masterId,
    "Field path": finding.path,
    Value: JSON.stringify(finding.value),
    Classification: finding.classification,
    Treatment: finding.action,
    "Gold field": finding.targetPath || "Excluded",
    Reason: finding.reason,
  }));
const goldRows = (records: GoldRecord[]) =>
  records.map((row) => ({
    Token: row.patient_token,
    "Age band": row.age_band,
    Diagnoses: row.diagnoses.join(", "),
    Practices: row.practices.join(", "),
    Medications: row.medications.join(", "),
    "Medication months": row.medication_events
      .map((event) => `${event.medication}: ${event.month}`)
      .join("; "),
    Sources: row.sources.join(", "),
  }));

export default function GoldLayer() {
  const { openAgent, state, busy, privacy, setPrivacyOptions, publishGold } =
    useApp();
  const [filter, setFilter] = useState("");
  const result = state.privacy;
  const silver = state.silver ? state.processing?.records || [] : [];
  const sarah = silver.find(
    (row) =>
      row.patientId === "PAT-1001" || row.patientIds.includes("PAT-1001"),
  );
  const reference = result?.inputSnapshots.find(
    (row) =>
      row.patientId === "PAT-1001" || row.patientIds.includes("PAT-1001"),
  );
  const findings =
    result?.findings.filter((row) => row.masterId === reference?.id) || [];
  const intermediate = result?.intermediate.find(
    (row) => row.masterId === reference?.id,
  );
  const mapping = result?.tokenMappings.find(
    (row) => row.masterId === reference?.id,
  );
  const output = result?.records.find(
    (row) => row.patient_token === mapping?.token,
  );
  const transformations =
    result?.transformations.filter((row) => row.masterId === reference?.id) ||
    [];
  const valid = canPublishGold(result);

  return (
    <>
      <div className="heading">
        <div>
          <div className="eyebrow">03 / Gold</div>
          <h1>Privacy &amp; data publication</h1>
          <p>
            Inspect privacy classifications, transformations and token evidence
            before publishing.
          </p>
        </div>
        <span className="pill">Executable local rules · Synthetic data</span>
      </div>
      {!state.silver && (
        <div className="notice">
          Publish Silver before running privacy processing.{" "}
          <Link to="/silver">Go to Silver →</Link>
        </div>
      )}
      <section className="card">
        <div className="row">
          <div>
            <h2>
              <Database size={19} />
              Published Silver input
            </h2>
            <p>
              {silver.length} patient masters ·{" "}
              {silver.reduce((sum, row) => sum + row.canonicalRowIds.length, 0)}{" "}
              retained source rows · No new identity merges in Gold
            </p>
          </div>
          <span className={`pill ${state.silver ? "ok" : "warn"}`}>
            {state.silver ? "Silver published" : "Not published"}
          </span>
        </div>
        <div className="referencebanner">
          <UserRound size={18} />
          <span>
            <b>Reference patient: Sarah Johnson · PAT-1001</b>
            <small>
              {sarah
                ? `Published master ${sarah.id} · Approved patient ID aliases: ${sarah.patientIds.join(", ")}. Follow this exact master through all three privacy steps.`
                : state.silver
                  ? "Sarah is absent from the published Silver batch. No other patient will be substituted in the examples."
                  : "Publish Silver to load Sarah’s approved master and its identity aliases."}
            </small>
          </span>
        </div>
      </section>
      <section className="card" aria-label="Privacy processing controls">
        <div className="row">
          <div>
            <h2>Privacy processing</h2>
            <p>
              One run records all three steps. Each step requires the preceding
              step to complete.
            </p>
          </div>
          <span className="pill">Internal evidence workspace</span>
        </div>
        {GOLD_STEPS.map((step) => (
          <label className="checkrow option" key={step.id}>
            <input
              type="checkbox"
              aria-label={`Enable ${step.title}`}
              checked={state.privacyOptions[step.id]}
              disabled={!!busy || !state.silver}
              onChange={(event) =>
                setPrivacyOptions({
                  ...state.privacyOptions,
                  [step.id]: event.target.checked,
                })
              }
            />
            <span>
              <b>{step.title}</b>
              <small>{descriptions[step.id]}</small>
            </span>
            <span
              className={`pill ${result?.stages.find((row) => row.id === step.id)?.status === "complete" ? "ok" : ""}`}
            >
              {result
                ? result.stages.find((row) => row.id === step.id)?.status
                : "Pending"}
            </span>
          </label>
        ))}
        <div className="actions">
          <button
            className="btn"
            disabled={!!busy || !state.silver || !!result}
            onClick={() => privacy(state.privacyOptions)}
          >
            Run privacy processing
          </button>
        </div>
        {result && (
          <p className="muted">
            Processed: {new Date(result.processedAt).toLocaleString()} · Age
            bands evaluated on {result.processedAt.slice(0, 10)} UTC.
          </p>
        )}
      </section>
      <div className="grid g4 silvermetrics">
        {[
          [
            "Sensitive values identified",
            result?.sensitiveValues,
            "Populated direct, quasi and clinical field occurrences",
          ],
          [
            "Direct identifier values excluded",
            result?.removedValues,
            "Includes original IDs replaced by tokens",
          ],
          [
            "Dates generalized",
            result?.datesGeneralized,
            "Usable DOB → age band; event date → month",
          ],
          [
            "Patient tokens created",
            result?.tokenMappings.length,
            "One sequential token per published master",
          ],
        ].map(([label, value, detail]) => (
          <div className="card" key={label}>
            <div className="muted">{label}</div>
            <div className="metric">
              {value === undefined ? "—" : formatNumber(Number(value))}
            </div>
            <div className="muted">{detail}</div>
          </div>
        ))}
      </div>

      {GOLD_STEPS.map((step, index) => {
        const measured = result?.stages.find((stage) => stage.id === step.id);
        const complete = measured?.status === "complete";
        return (
          <details
            className="card silverstep goldstep"
            open={step.id === "identify"}
            key={step.id}
            aria-label={`${step.title} evidence`}
          >
            <summary>
              <span className="num">{index + 1}</span>
              <span className="steptitle">{step.title}</span>
              <span
                className={`pill ${complete ? "ok" : measured ? "warn" : ""}`}
              >
                {measured
                  ? measured.status === "complete"
                    ? "Evidence available"
                    : measured.status === "skipped"
                      ? "Skipped"
                      : "Blocked by prerequisite"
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
                <div className="stagecounts">
                  <b>{measured.inputCount}</b> {measured.inputUnit}
                  <ArrowRight size={16} />
                  <b>{measured.outputCount}</b> {measured.outputUnit}
                </div>
              )}
              <div className="referenceheading">
                <UserRound size={17} />
                <h3>Sarah Johnson · Reference example</h3>
              </div>
              {!result ? (
                <p className="empty">
                  Run privacy processing to inspect actual evidence from the
                  published Silver master. No privacy transformations have been
                  executed yet.
                </p>
              ) : !complete ? (
                <p className="empty">
                  {measured?.status === "skipped"
                    ? "This step was disabled and did not execute."
                    : "This step did not execute because a required preceding step did not complete."}{" "}
                  Select all three steps and rerun to create publishable Gold
                  records.
                </p>
              ) : !reference ? (
                <p className="empty">
                  Sarah is not present in this run’s Silver inputs. Batch
                  evidence remains available below.
                </p>
              ) : (
                <>
                  {step.id === "identify" && (
                    <>
                      <p>
                        {findings.length} populated field occurrences inspected
                        for master {reference.id}. Repeated values at different
                        paths are counted separately.
                      </p>
                      <div className="sourcepills">
                        {[
                          "Direct identifier",
                          "Quasi-identifier",
                          "Clinical/financial",
                          "Operational metadata",
                        ].map((category) => (
                          <span className="pill" key={category}>
                            {category} ·{" "}
                            {
                              findings.filter(
                                (finding) =>
                                  finding.classification === category,
                              ).length
                            }
                          </span>
                        ))}
                      </div>
                      <label className="evidencefilter">
                        Filter Sarah’s field evidence
                        <input
                          aria-label="Filter Sarah's field evidence"
                          value={filter}
                          onChange={(event) => setFilter(event.target.value)}
                          placeholder="Search patientIds, provenance, DOB, clinical, replace…"
                        />
                      </label>
                      <DataTable
                        key={filter}
                        rows={findingRows(
                          findings.filter((finding) =>
                            [
                              finding.path,
                              finding.classification,
                              finding.action,
                              String(finding.value),
                            ].some((value) =>
                              value
                                .toLowerCase()
                                .includes(filter.toLowerCase()),
                            ),
                          ),
                        )}
                        pageSize={12}
                        empty="No populated fields match this filter."
                      />
                      <details className="evidencedetails">
                        <summary>
                          Complete Silver input inspected for Sarah
                        </summary>
                        <pre className="jsonpreview">
                          {JSON.stringify(reference, null, 2)}
                        </pre>
                      </details>
                    </>
                  )}
                  {step.id === "deidentify" && intermediate && (
                    <>
                      <div className="grid g2 snapshotgrid">
                        <div>
                          <h4>Before · Complete published Silver master</h4>
                          <pre className="jsonpreview">
                            {JSON.stringify(reference, null, 2)}
                          </pre>
                        </div>
                        <div>
                          <h4>
                            After · Allowlisted analytics record, before token
                            assignment
                          </h4>
                          <pre className="jsonpreview">
                            {JSON.stringify(intermediate.record, null, 2)}
                          </pre>
                        </div>
                      </div>
                      <h4>Sarah’s exact dates → Generalized output</h4>
                      <DataTable
                        rows={transformations
                          .filter((row) => row.action === "generalize")
                          .map((row) => ({
                            "Silver field": row.path,
                            Before: JSON.stringify(row.value),
                            "Gold field": row.targetPath,
                            After: row.after,
                            Rule: row.reason,
                          }))}
                        empty="No populated dates were supplied; age band is Unknown."
                      />
                      <h4>Field-level treatment evidence</h4>
                      <DataTable
                        rows={transformations.map((row) => ({
                          "Silver field": row.path,
                          Before: JSON.stringify(row.value),
                          Treatment: row.action,
                          "Gold field": row.targetPath || "None",
                          After:
                            row.action === "exclude"
                              ? "Excluded from analytics record"
                              : row.action === "replace"
                                ? "Source ID removed; token assigned in next step"
                                : JSON.stringify(row.after),
                          Reason: row.reason,
                        }))}
                        pageSize={12}
                      />
                      <p className="muted">
                        Detailed claims, native Rx IDs and record-level
                        provenance remain in the audit only. Approved diagnosis,
                        practice and medication summaries remain sensitive
                        analytical attributes; retaining them does not establish
                        anonymity.
                      </p>
                    </>
                  )}
                  {step.id === "tokenize" && mapping && output && (
                    <>
                      <div className="notice internalevidence">
                        Internal evidence only: the mapping below is not part of
                        the published Gold dataset or the analytics agent’s data
                        input.
                      </div>
                      <DataTable
                        rows={[
                          {
                            "Silver master": mapping.masterId,
                            "Original patient ID": mapping.patientId,
                            "Approved aliases": mapping.patientIds.join(", "),
                            "Assigned token": mapping.token,
                            Method:
                              "Master-ID sort → sequential PTK assignment",
                          },
                        ]}
                      />
                      <div className="grid g2 snapshotgrid">
                        <div>
                          <h4>
                            Before · Analytics record without a patient token
                          </h4>
                          <pre className="jsonpreview">
                            {JSON.stringify(intermediate?.record, null, 2)}
                          </pre>
                        </div>
                        <div>
                          <h4>After · Sarah’s complete Gold record</h4>
                          <pre
                            className="jsonpreview"
                            aria-label="Sarah final Gold record"
                          >
                            {JSON.stringify(output, null, 2)}
                          </pre>
                        </div>
                      </div>
                      <p className="muted">
                        The reference title identifies Sarah within this
                        internal demo. Her name, original identifiers and
                        mapping are absent from the Gold record itself. Tokens
                        are non-cryptographic and may change when the dataset
                        changes.
                      </p>
                    </>
                  )}
                </>
              )}
              {complete && result && (
                <details className="evidencedetails">
                  <summary>
                    Inspect batch-level {step.title.toLowerCase()} evidence
                  </summary>
                  {step.id === "identify" && (
                    <DataTable rows={findingRows(result.findings)} />
                  )}
                  {step.id === "deidentify" && (
                    <>
                      <h4>
                        Intermediate analytics records · Master links are
                        audit-only
                      </h4>
                      <DataTable
                        rows={result.intermediate.map((row) => ({
                          "Internal master": row.masterId,
                          "Analytics record": row.record,
                        }))}
                      />
                      <h4>All field treatments</h4>
                      <DataTable
                        rows={result.transformations.map((row) => ({
                          Master: row.masterId,
                          Path: row.path,
                          Before: JSON.stringify(row.value),
                          Treatment: row.action,
                          "Output field": row.targetPath || "None",
                          After:
                            row.action === "replace"
                              ? "Deferred to tokenization"
                              : JSON.stringify(row.after),
                          Reason: row.reason,
                        }))}
                      />
                    </>
                  )}
                  {step.id === "tokenize" && (
                    <>
                      <h4>Internal token mappings · Excluded from Gold</h4>
                      <DataTable
                        rows={result.tokenMappings.map((row) => ({
                          Master: row.masterId,
                          "Original patient ID": row.patientId,
                          Aliases: row.patientIds.join(", "),
                          Token: row.token,
                        }))}
                      />
                      <h4>Candidate Gold records · No original patient IDs</h4>
                      <DataTable rows={goldRows(result.records)} />
                    </>
                  )}
                </details>
              )}
            </div>
          </details>
        );
      })}

      <section className="card" aria-label="Gold validation matrix">
        <div className="row">
          <div>
            <h2>
              <ShieldCheck size={19} />
              Privacy validation matrix
            </h2>
            <p>
              Actual output checks are recalculated when publication is
              requested. Unknown age bands are warnings; incomplete steps or
              unsafe output shapes block publication.
            </p>
          </div>
          <span className={`pill ${valid ? "ok" : "warn"}`}>
            {result
              ? valid
                ? "Demo checks passed"
                : "Publication blocked"
              : "Not run"}
          </span>
        </div>
        {result ? (
          <div
            className="tablewrap"
            role="region"
            aria-label="Gold validation rules"
            tabIndex={0}
          >
            <table>
              <thead>
                <tr>
                  <th scope="col">Rule</th>
                  <th scope="col">Checked</th>
                  <th scope="col">Issues</th>
                  <th scope="col">Result</th>
                  <th scope="col">Publication impact</th>
                </tr>
              </thead>
              <tbody>
                {result.validations.map((check) => (
                  <tr key={check.id}>
                    <th scope="row">{check.label}</th>
                    <td>{check.checked}</td>
                    <td>{check.issues}</td>
                    <td>
                      <span
                        className={`pill ${!check.passed || check.issues ? "warn" : "ok"}`}
                      >
                        {!check.passed
                          ? "Blocked"
                          : check.issues
                            ? "Warning"
                            : "Pass"}
                      </span>
                    </td>
                    <td className="validationdetail">{check.impact}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="empty">
            Run privacy processing to calculate the validation matrix before
            publishing to Gold.
          </p>
        )}
      </section>
      <section className="card" aria-label="Gold dataset preview">
        <div className="row">
          <div>
            <div className="eyebrow">Data product</div>
            <h2>Healthcare Analytics · v1.0</h2>
            <p>
              {result?.records.length || 0} Gold candidate records ·{" "}
              {result?.tokenMappings.length || 0} internal token mappings · The
              analytics agent receives only published Gold records
            </p>
          </div>
          <span className={`pill ${state.gold ? "ok" : ""}`}>
            {state.gold ? "Published in demo" : "Not published"}
          </span>
        </div>
        <h3>
          {state.gold
            ? "Published Gold dataset preview"
            : "Candidate Gold dataset preview"}
        </h3>
        <DataTable
          rows={result ? goldRows(result.records) : []}
          empty="Complete all three privacy steps to create the Gold candidate dataset."
        />
        <div className="actions">
          <button
            className="btn"
            disabled={!!busy || !valid || state.gold}
            onClick={publishGold}
          >
            Publish to Gold
          </button>
          {state.gold && (
            <>
              <Link className="btn secondary" to="/lineage">
                View lineage <ArrowRight size={15} />
              </Link>
              <button className="btn secondary" onClick={openAgent}>
                Open analytics agent <ArrowRight size={15} />
              </button>
            </>
          )}
        </div>
      </section>
      <div className="notice">
        Synthetic-data demonstration only. Field classification and allowlisting
        are not production de-identification or privacy certification. Clinical
        free-text labels are not scanned for embedded identifiers. Sequential
        tokens are not cryptographic; source snapshots and mappings remain
        internal evidence and never enter the Gold/Agent records.
      </div>
    </>
  );
}
