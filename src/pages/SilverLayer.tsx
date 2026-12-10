import {
  ArrowRight,
  Check,
  FileSearch,
  Layers,
  ShieldCheck,
  UserRound,
  X,
} from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { useApp } from "../context/AppContext";
import { canPublishSilver, SILVER_STEPS } from "../services/mockService";
import StageIntro from "../components/StageIntro";
import DataTable from "../components/DataTable";
export default function SilverLayer() {
  const { state, busy, process, review, publishSilver, openInspector } =
    useApp();
  const navigate = useNavigate();
  const result = state.processing,
    pending = result?.reviews.filter((r) => !r.decision).length || 0,
    valid = canPublishSilver(result);
  const sarah = result?.records.find((r) => r.patientIds.includes("PAT-1001"));
  const warnings =
    state.domain?.issues.filter((i) => i.disposition === "warning").length || 0;
  async function publish() {
    if (await publishSilver()) navigate("/gold");
  }
  return (
    <>
      <StageIntro
        layer="silver"
        title="Model once. Establish a trusted identity."
        description="Standardize source records, resolve identities and retain the evidence behind every chosen value. The MDM golden record belongs here; payer membership remains a separate entity."
      />
      {!state.bronze && (
        <div className="notice">
          Ingest valid source tables into Bronze before processing.{" "}
          <Link to="/">Go to sources →</Link>
        </div>
      )}
      <section className="card pipeline-control">
        <div>
          <h2>
            <Layers size={19} /> Standardize → master → validate
          </h2>
          <p>
            {state.domain
              ? `${result!.inputCount} clinical rows + ${state.domain.inputRows - result!.inputCount} reference rows inspected`
              : "One run executes the five stages and constructs the canonical entity tables."}
          </p>
        </div>
        <button
          className="btn"
          disabled={!!busy || !state.bronze || !!result}
          onClick={() => void process()}
        >
          Run processing
        </button>
      </section>
      <div className="processing-grid">
        {SILVER_STEPS.map((step, i) => {
          const measured = result?.stages.find((s) => s.id === step.id);
          return (
            <button
              className="process-card"
              key={step.id}
              onClick={() => openInspector("silver", "evidence", step.id)}
            >
              <span className="num">{i + 1}</span>
              <h3>{step.title}</h3>
              <p>{measured ? measured.summary : step.rules[0]}</p>
              <span className={`pill ${measured ? "ok" : ""}`}>
                {measured
                  ? `${measured.inputCount} → ${measured.outputCount}`
                  : "Rules available"}
              </span>
              <small>
                <FileSearch size={13} /> Inspect rules and execution
              </small>
            </button>
          );
        })}
      </div>
      {result && (
        <div className="grid g4 silvermetrics">
          {[
            ["Clinical source rows", result.inputCount],
            ["Quarantined rows", result.quarantine.length],
            ["Duplicates removed", result.duplicateCount],
            ["Retained clinical rows", result.retainedRows.length],
          ].map(([label, value]) => (
            <div className="card" key={label}>
              <span className="muted">{label}</span>
              <b className="metric">{value}</b>
            </div>
          ))}
        </div>
      )}
      <section
        className="card identity-review"
        aria-label="Steward review queue"
      >
        <div className="row">
          <div>
            <div className="eyebrow">
              Simulated ML + deterministic identity links
            </div>
            <h2>Make the identity decision explicit</h2>
          </div>
          <span className={`pill ${pending ? "warn" : result ? "ok" : ""}`}>
            {result ? `${pending} pending` : "Not run"}
          </span>
        </div>
        {!result ? (
          <p className="empty">
            Run processing to generate actual candidates. No identity decision
            or score has been executed yet.
          </p>
        ) : !result.reviews.length ? (
          <p>No potential identity conflicts found in these inputs.</p>
        ) : (
          result.reviews.map((item) => (
            <article className="reviewitem" key={item.id}>
              <div className="row">
                <h3>
                  {item.leftName} ↔ {item.rightName}
                </h3>
                <span className="pill warn">
                  {item.confidence}/100 · Simulated score
                </span>
              </div>
              <p>{item.model?.recommendation || item.reason}</p>
              <p className="muted">
                Feature-weighted demonstration, not a trained model or
                calibrated probability. Different-ID candidates require
                stewardship.
              </p>
              <details className="compact-details">
                <summary>Compare the actual features and contributions</summary>
                <DataTable
                  rows={(item.model?.features || []).map((f) => ({
                    Feature: f.field,
                    Left: f.left,
                    Right: f.right,
                    Weight: f.weight,
                    Contribution: f.contribution,
                    Evidence: f.result,
                  }))}
                />
                <DataTable rows={item.evidence.map((e) => ({ ...e }))} />
              </details>
              {item.decision ? (
                <div className="reviewdecision">
                  <span className="pill ok">
                    {item.decision === "approved"
                      ? "Approved · Merged"
                      : "Rejected · Kept separate"}
                  </span>
                  <button
                    className="textbtn"
                    disabled={!!busy || state.silver}
                    onClick={() => review(item.id, null)}
                  >
                    Undo
                  </button>
                </div>
              ) : (
                <div className="actions">
                  <button
                    className="btn secondary small"
                    disabled={!!busy || state.silver}
                    onClick={() => review(item.id, "rejected")}
                  >
                    <X size={14} /> Reject merge
                  </button>
                  <button
                    className="btn small"
                    disabled={!!busy || state.silver}
                    onClick={() => review(item.id, "approved")}
                  >
                    <Check size={14} /> Approve merge
                  </button>
                </div>
              )}
            </article>
          ))
        )}
      </section>
      <section className="card golden-record" aria-label="Silver golden record">
        <div className="row">
          <div>
            <div className="eyebrow">Silver output / reference identity</div>
            <h2>
              <UserRound size={19} /> The golden record
            </h2>
          </div>
          <span className={`pill ${state.silver ? "ok" : "warn"}`}>
            {state.silver
              ? "Published Silver"
              : result
                ? "Provisional"
                : "Not created"}
          </span>
        </div>
        {sarah ? (
          <>
            <div className="golden-person">
              <div className="person-avatar">SJ</div>
              <div>
                <h2>{sarah.name}</h2>
                <p>
                  {sarah.patientId} · {sarah.id}
                </p>
                <small>
                  Accepted clinical aliases: {sarah.patientIds.join(", ")}.{" "}
                  {pending
                    ? "Sara stays a separate candidate until reviewed."
                    : ""}
                </small>
              </div>
            </div>
            <div className="golden-fields">
              {(["dob", "email", "phone"] as const).map((field) => {
                const decision = result!.survivorship.find(
                  (s) => s.masterId === sarah.id && s.field === field,
                );
                const winner = decision?.candidates.find(
                  (c) => c.rowId === decision.winnerRowId,
                );
                return (
                  <div key={field}>
                    <small>{field.toUpperCase()}</small>
                    <b>{sarah[field] || "Not supplied"}</b>
                    <span>
                      {winner
                        ? `${winner.source} value survives`
                        : "No valid source value"}
                    </span>
                  </div>
                );
              })}
            </div>
            <div className="golden-related">
              <span>
                <b>{sarah.claims.length}</b> distinct claims retained
              </span>
              <span>
                <b>{sarah.events.length}</b> medication events retained
              </span>
              <span>
                <b>{sarah.sources.length}</b> contributing clinical feeds
              </span>
            </div>
            <p>
              Winning attributes do not replace related transactions. Sources,
              competing values and duplicate contributions remain traceable.
            </p>
          </>
        ) : (
          <p className="empty">
            {result
              ? "Sarah is absent from this batch. No other person is substituted."
              : "The same Sarah reference will appear here after processing."}
          </p>
        )}
        <button
          className="textbtn"
          onClick={() => openInspector("silver", "evidence", "survivorship")}
        >
          Inspect selected values and preserved transactions{" "}
          <ArrowRight size={14} />
        </button>
      </section>
      <section className="card">
        <div className="row">
          <div>
            <h2>Person ≠ payer member</h2>
            <p>
              A person may have several payer-specific memberships and coverage
              periods. Matching does not create an insurance membership.
            </p>
          </div>
          <button
            className="btn secondary small"
            onClick={() => openInspector("silver", "model")}
          >
            Explore entity relationships
          </button>
        </div>
        <div className="model-story">
          <div>
            <b>Person</b>
            <small>{result?.records.length ?? "—"} masters</small>
          </div>
          <ArrowRight size={18} />
          <div>
            <b>Member</b>
            <small>
              {state.domain?.tables.Member.length ?? "—"} payer records
            </small>
          </div>
          <ArrowRight size={18} />
          <div>
            <b>Coverage</b>
            <small>{state.domain?.tables.Coverage.length ?? "—"} periods</small>
          </div>
        </div>
      </section>
      <section
        className="card publication-control"
        aria-label="Silver validation matrix"
      >
        <div>
          <h2>
            <ShieldCheck size={19} /> Publish a validated foundation
          </h2>
          <p>
            {result
              ? `${result.records.length} output patient masters from ${result.retainedRows.length} retained source rows. ${warnings} reference warnings.`
              : "Publication requires actual processing, resolved reviews and passing output validation."}
          </p>
          <span className={`pill ${valid ? "ok" : "warn"}`}>
            {state.silver
              ? "Published in this session"
              : valid
                ? "Ready to publish"
                : result
                  ? "Publication blocked"
                  : "Not run"}
          </span>
          <button
            className="textbtn"
            onClick={() => openInspector("silver", "evidence")}
          >
            Inspect validation matrix →
          </button>
        </div>
        <button
          className="btn"
          disabled={!!busy || !valid || state.silver}
          onClick={() => void publish()}
        >
          Publish to Silver <ArrowRight size={15} />
        </button>
      </section>
    </>
  );
}
