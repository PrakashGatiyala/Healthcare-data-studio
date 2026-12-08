import { ArrowRight } from "lucide-react";
import { Link } from "react-router-dom";
import { useApp } from "../context/AppContext";
import DataTable from "../components/DataTable";
import { formatNumber } from "../services/mockService";
import type { PrivacyOptions } from "../types";

const options: { key: keyof PrivacyOptions; title: string; detail: string }[] =
  [
    {
      key: "identify",
      title: "Sensitive data identification",
      detail: "Identify known patient ID, name, DOB, phone and email fields.",
    },
    {
      key: "deidentify",
      title: "De-identification",
      detail:
        "Exclude direct identifiers; generalize birth dates into age bands.",
    },
    {
      key: "tokenize",
      title: "Patient tokenization",
      detail: "Assign a unique demonstration token to each patient master.",
    },
  ];

export default function GoldLayer() {
  const { state, busy, privacy, setPrivacyOptions, publishGold } = useApp();
  const result = state.privacy;
  const silver = state.processing?.records || [];
  const before = silver[0];
  const after = result?.records[0];
  const valid = !!result && result.validations.every((check) => check.passed);
  return (
    <>
      <div className="heading">
        <div>
          <div className="eyebrow">03 / Gold</div>
          <h1>Privacy &amp; data publication</h1>
          <p>
            Prepare approved healthcare data products for controlled analytical
            use.
          </p>
        </div>
        <span className="pill">Simulated privacy workflow</span>
      </div>
      {!state.silver && (
        <div className="notice">
          Publish Silver before running privacy processing.{" "}
          <Link to="/silver">Go to Silver →</Link>
        </div>
      )}
      <div className="grid g2">
        <section className="card">
          <h2>Privacy processing</h2>
          {options.map((option) => (
            <label className="checkrow option" key={option.key}>
              <input
                type="checkbox"
                checked={state.privacyOptions[option.key]}
                disabled={!!busy || !state.silver}
                onChange={(event) =>
                  setPrivacyOptions({
                    ...state.privacyOptions,
                    [option.key]: event.target.checked,
                  })
                }
              />
              <span>
                <b>{option.title}</b>
                <small>{option.detail}</small>
              </span>
              <span
                className={`pill ${result?.options[option.key] ? "ok" : ""}`}
              >
                {result
                  ? result.options[option.key]
                    ? "Demo complete"
                    : "Skipped"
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
        </section>
        <section className="card">
          <h2>Transformation preview</h2>
          <p>
            {before
              ? "First approved Silver patient · actual demo transformation"
              : "Publish Silver to preview a patient transformation."}
          </p>
          <DataTable
            rows={
              before
                ? [
                    {
                      Field: "Patient name",
                      Silver: before.name || "Not supplied",
                      Gold: after ? "Excluded" : "Pending",
                    },
                    {
                      Field: "Patient identifier",
                      Silver: before.patientId,
                      Gold: after?.patient_token || "Pending tokenization",
                    },
                    {
                      Field: "Date of birth → age band",
                      Silver: before.dob || "Not supplied",
                      Gold: after?.age_band || "Pending",
                    },
                    {
                      Field: "Phone / email",
                      Silver:
                        [before.phone, before.email]
                          .filter(Boolean)
                          .join(" / ") || "Not supplied",
                      Gold: after ? "Excluded" : "Pending",
                    },
                    {
                      Field: "Diagnosis",
                      Silver: before.diagnosis.join(", ") || "Not supplied",
                      Gold: after?.diagnoses.join(", ") || "Pending",
                    },
                  ]
                : []
            }
            empty="No published Silver records available."
          />
        </section>
      </div>
      <div className="grid g3 sectiongap">
        {[
          [
            "Sensitive values identified",
            result ? formatNumber(result.sensitiveValues) : "—",
            "Known direct identifier fields only",
          ],
          [
            "Direct identifier values excluded",
            result ? formatNumber(result.removedValues) : "—",
            "When de-identification is selected",
          ],
          [
            "Patient tokens created",
            result
              ? formatNumber(
                  result.options.tokenize ? result.records.length : 0,
                )
              : "—",
            "Demonstration tokens; not cryptographic",
          ],
        ].map(([label, value, note]) => (
          <div className="card" key={label}>
            <div className="muted">{label}</div>
            <div className="metric">{value}</div>
            <div className="muted">{note}</div>
          </div>
        ))}
      </div>
      <section className="card sectiongap">
        <div className="row">
          <h2>Privacy validation results</h2>
          <span className={`pill ${valid ? "ok" : "warn"}`}>
            {result
              ? valid
                ? "Demo checks passed"
                : "Action required"
              : "Not run"}
          </span>
        </div>
        {result ? (
          result.validations.map((check) => (
            <div className="checkrow" key={check.label}>
              <span>{check.label}</span>
              <span className={`pill ${check.passed ? "ok" : "warn"}`}>
                {check.passed ? "Pass" : "Fail"}
              </span>
            </div>
          ))
        ) : (
          <p className="empty">
            Select the privacy steps and run processing to validate the output.
          </p>
        )}
        {result && !valid && (
          <p className="muted">
            All three privacy steps are required for Gold publication. Update
            the options and run processing again.
          </p>
        )}
      </section>
      <section className="card">
        <div className="row">
          <div>
            <div className="eyebrow">Data product</div>
            <h2>Healthcare Analytics · v1.0</h2>
            <p>Aggregate healthcare analytics for this workspace</p>
          </div>
          <span className={`pill ${state.gold ? "ok" : ""}`}>
            {state.gold ? "Published in demo" : "Not published"}
          </span>
        </div>
        <div className="grid g3">
          <div className="card">
            <div className="muted">Gold patient records</div>
            <div className="metric">
              {result ? formatNumber(result.records.length) : "—"}
            </div>
            <div className="muted">Calculated output count</div>
          </div>
          <div className="card">
            <div className="muted">Validation checks</div>
            <div className="metric">
              {result
                ? `${result.validations.filter((item) => item.passed).length} / ${result.validations.length}`
                : "—"}
            </div>
            <div className="muted">Demonstration checks only</div>
          </div>
          <div className="card">
            <div className="muted">Consumer access</div>
            <div className="metric metrictext">Aggregate only</div>
            <div className="muted">Automatic Agent Studio connection</div>
          </div>
        </div>
        {state.gold && (
          <>
            <h3 className="sectiongap">Published Gold dataset preview</h3>
            <DataTable
              rows={result!.records.map((row) => ({
                Token: row.patient_token,
                "Age band": row.age_band,
                Diagnoses: row.diagnoses.join(", "),
                Practices: row.practices.join(", "),
                Medications: row.medications.join(", "),
                Sources: row.sources.join(", "),
              }))}
            />
          </>
        )}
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
              <Link className="btn secondary" to="/agent">
                Open Agent Studio <ArrowRight size={15} />
              </Link>
            </>
          )}
        </div>
      </section>
      <div className="notice">
        Privacy rules and tokens are for a synthetic-data demonstration. Output
        uses an allowlist of analytics fields; arbitrary source fields are
        excluded. Clinical free text in retained labels is not inspected. These
        checks do not establish production de-identification, consent or privacy
        compliance.
      </div>
    </>
  );
}
