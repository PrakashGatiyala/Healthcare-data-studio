import { ArrowRight, Check, X } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { useApp } from "../context/AppContext";
import DataTable from "../components/DataTable";
import { CONNECTORS, formatNumber } from "../services/mockService";

export default function SilverLayer() {
  const { state, busy, process, review, publishSilver } = useApp();
  const navigate = useNavigate();
  const result = state.processing;
  const pending = result?.reviews.filter((item) => !item.decision).length || 0;
  const total = state.files.reduce((sum, file) => sum + file.rows.length, 0);
  const stages = [
    "Preprocessing & schema standardization",
    "Data cleansing & whitespace normalization",
    "Exact record deduplication",
    "Patient identity matching",
    "Survivorship & master record merge",
  ];
  return (
    <>
      <div className="heading">
        <div>
          <div className="eyebrow">02 / Silver</div>
          <h1>Processing &amp; master data</h1>
          <p>
            Standardize source data, resolve duplicates and review identity
            conflicts.
          </p>
        </div>
        <span className="pill">Simulated MDM workflow</span>
      </div>
      {!state.bronze && (
        <div className="notice">
          Connect a source, complete its checks and ingest valid extracts into
          Bronze before processing. <Link to="/">Go to Dashboard →</Link>
        </div>
      )}
      <section className="card">
        <div className="row">
          <h2>Bronze input summary</h2>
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
                  .filter((file) => file.source === source)
                  .reduce((sum, file) => sum + file.rows.length, 0),
              )}{" "}
              records
            </span>
          ))}
        </div>
        <div className="muted">
          {state.files.length} valid connector extracts · {formatNumber(total)}{" "}
          total parsed records · Failed extracts excluded
        </div>
      </section>
      <div className="grid g2">
        <section className="card">
          <h2>Transformation pipeline</h2>
          {stages.map((stage) => (
            <div className="checkrow" key={stage}>
              <span>{stage}</span>
              <span className={`pill ${result ? "ok" : ""}`}>
                {result ? "Demo complete" : "Pending"}
              </span>
            </div>
          ))}
          <div className="actions">
            <button
              className="btn"
              disabled={!!busy || !state.bronze || !!result}
              onClick={process}
            >
              Run processing
            </button>
          </div>
        </section>
        <section className="card">
          <div className="row">
            <h2>Steward review queue</h2>
            {result && (
              <span className={`pill ${pending ? "warn" : "ok"}`}>
                {pending} pending
              </span>
            )}
          </div>
          {!result ? (
            <p className="empty">
              Run processing to identify potential identity conflicts.
            </p>
          ) : !result.reviews.length ? (
            <p className="empty">
              No potential name conflicts found in this dataset. Silver is ready
              to publish.
            </p>
          ) : (
            <>
              <p>
                Similar names with different identifiers require a manual
                decision.
              </p>
              <div className="reviewlist">
                {result.reviews.map((item) => (
                  <div className="reviewitem" key={item.id}>
                    <div className="row">
                      <b>
                        {item.leftId} ↔ {item.rightId}
                      </b>
                      <span className="pill warn">
                        {item.confidence}% demo match
                      </span>
                    </div>
                    <p>
                      {item.leftName} / {item.rightName}
                    </p>
                    <div className="muted">
                      Heuristic name similarity · Verify identity before
                      approving.
                    </div>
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
                  </div>
                ))}
              </div>
            </>
          )}
        </section>
      </div>
      <div className="grid g4 sectiongap">
        {[
          ["Input records", formatNumber(total), "Parsed source rows"],
          [
            "Exact duplicates removed",
            result ? formatNumber(result.duplicateCount) : "—",
            "Calculated within each source",
          ],
          [
            "Standardized records",
            result ? formatNumber(result.standardizedCount) : "—",
            "Header or whitespace changes",
          ],
          [
            "Consolidated masters",
            result ? formatNumber(result.records.length) : "—",
            "After matching & steward decisions",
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
          <div>
            <h2>Silver processing report</h2>
            <p>Master records, match confidence and source crosswalks.</p>
          </div>
          <span className={`pill ${state.silver ? "ok" : "warn"}`}>
            {state.silver
              ? "Published"
              : result && !pending
                ? "Ready to publish"
                : "Pending"}
          </span>
        </div>
        <DataTable
          rows={
            result?.records.map((record) => ({
              "Master record": record.id,
              "Patient ID": record.patientId,
              Name: record.name,
              "Source systems": record.sources.join(", "),
              "Source records": record.sourceRecords.join(", "),
              "Match confidence": record.confidence
                ? `${record.confidence}% · demo`
                : "Unmatched",
              Diagnosis: record.diagnosis.join(", "),
            })) || []
          }
          empty="Run processing to view consolidated master records."
        />
        <div className="actions">
          <button
            className="btn"
            disabled={!!busy || !result || !!pending || state.silver}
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
        Demonstration rules: normalize headers and whitespace, remove exact
        duplicate source rows, and merge matching patient IDs. Match confidence
        is heuristic, not a clinical probability. Name review scans at most 500
        masters and returns up to 20 non-overlapping cases. All statistics above
        are calculated from this local workflow.
      </div>
    </>
  );
}
