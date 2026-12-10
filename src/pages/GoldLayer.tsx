import { useState } from "react";
import { ArrowRight, Database, ShieldCheck, Sparkles } from "lucide-react";
import { Link } from "react-router-dom";
import { useApp } from "../context/AppContext";
import type { ProductId } from "../domain";
import { CONTRACTS } from "../model/registry";
import {
  canPublishProduct,
  canPublishBothProducts,
} from "../services/domainService";
import {
  calculateProductMetrics,
  formatMetric,
} from "../services/agentService";
import StageIntro from "../components/StageIntro";
import DataTable from "../components/DataTable";
export default function GoldLayer() {
  const {
    state,
    busy,
    buildGoldProducts,
    publishDataProduct,
    publishBothDataProducts,
    setPrivacyOptions,
    openInspector,
    openAgent,
  } = useApp();
  const [selected, setSelected] = useState<ProductId>("member360");
  const contract = CONTRACTS.find((c) => c.id === selected)!;
  const candidate = state.products?.[selected];
  const metrics = calculateProductMetrics(state.products, false).values;
  const checks = candidate?.checks || [];
  const blocked = checks.filter((c) => c.blocking && !c.passed);
  const warnings = checks.filter((c) => !c.blocking && !c.passed);
  const bothPublished =
    !!state.products?.member360.published &&
    !!state.products?.claims360.published;
  const bothReady = canPublishBothProducts(state.products);
  const blockedProducts = state.products
    ? CONTRACTS.filter((c) => !canPublishProduct(state.products, c.id)).map(
        (c) => c.name,
      )
    : [];

  return (
    <>
      <StageIntro
        layer="gold"
        title="Make trusted healthcare insights available"
        description="Member 360 brings together member health and coverage; Claims 360 explains billed services and financial outcomes. Each view has its own business rules and release checks."
      />
      {!state.silver && (
        <div className="notice">
          Publish the Silver golden records before building products.{" "}
          <Link to="/silver">Go to Silver →</Link>
        </div>
      )}
      <section className="card pipeline-control">
        <div>
          <h2>
            <Database size={19} /> Published Silver → domain products
          </h2>
          <p>
            {state.silver
              ? `${state.processing?.records.length} patient golden records · ${state.domain?.tables.Member.length || 0} payer members · snapshot ${state.domain?.asOf}`
              : "Reviewed patient identities and accepted healthcare records must be available first."}
          </p>
        </div>
        <div className="actions">
          <button
            className="btn"
            disabled={!!busy || !state.silver || !!state.products}
            onClick={() => void buildGoldProducts()}
          >
            <Sparkles size={16} /> Build Gold products
          </button>
        </div>
      </section>
      <details className="card privacy-options">
        <summary>
          <ShieldCheck size={16} /> Product privacy controls{" "}
          <span>All three steps required</span>
        </summary>
        <p>
          Changing the policy clears candidates, publications, impact previews
          and affected conversations.
        </p>
        <div className="privacy-switches">
          {(["identify", "deidentify", "tokenize"] as const).map((id, i) => (
            <label key={id}>
              <input
                type="checkbox"
                checked={state.privacyOptions[id]}
                disabled={!!busy}
                aria-label={`Enable ${["Sensitive data identification", "De-identification", "Patient tokenization"][i]}`}
                onChange={(event) =>
                  setPrivacyOptions({
                    ...state.privacyOptions,
                    [id]: event.target.checked,
                  })
                }
              />
              {
                [
                  "Identify sensitive fields",
                  "Protect identifying details",
                  "Assign demonstration tokens",
                ][i]
              }
            </label>
          ))}
        </div>
        <button
          className="textbtn"
          onClick={() => openInspector("gold", "evidence")}
        >
          Inspect privacy transformations and Sarah’s example →
        </button>
      </details>
      <div className="product-grid">
        {CONTRACTS.map((c) => {
          const p = state.products?.[c.id];
          return (
            <button
              className={`product-card ${selected === c.id ? "selected" : ""}`}
              key={c.id}
              aria-pressed={selected === c.id}
              onClick={() => setSelected(c.id)}
            >
              <span className="eyebrow">
                Domain data product · v{c.version}
              </span>
              <div className="row">
                <h2>{c.name}</h2>
                <span
                  className={`pill ${p?.published ? "ok" : p && !canPublishProduct(state.products, c.id) ? "warn" : ""}`}
                >
                  {p?.published
                    ? "Published"
                    : p
                      ? canPublishProduct(state.products, c.id)
                        ? "Validated candidate"
                        : "Blocked"
                      : "Not built"}
                </span>
              </div>
              <p>{c.description}</p>
              <div className="grain">
                <b>Each record represents</b> {c.grain}
              </div>
              <div className="product-count">
                <strong>{p?.rows.length ?? "—"}</strong>
                <span>
                  {c.id === "member360" ? "member records" : "medical claims"}
                  {p && !p.published ? " · candidate" : ""}
                </span>
              </div>
            </button>
          );
        })}
      </div>
      <section
        className="card publication-control combined-publication"
        aria-label="Publish both domain products"
      >
        <div>
          <h2>
            <ShieldCheck size={19} /> Publish both domain products
          </h2>
          <p>
            {bothPublished
              ? "Member 360 and Claims 360 are published and available to the analytics agent."
              : !state.products
                ? "Build Gold products, then publish Member 360 and Claims 360 together in one action."
                : bothReady
                  ? "Both products pass their publication checks. Publish them together to unlock member and claims questions."
                  : `Resolve the blocking checks for ${blockedProducts.join(" and ")} before publishing both products together. You can still publish a valid product individually below.`}
          </p>
          <div className="combined-product-statuses">
            {CONTRACTS.map((c) => (
              <span
                key={c.id}
                className={`pill ${state.products?.[c.id].published || (state.products && canPublishProduct(state.products, c.id)) ? "ok" : state.products ? "warn" : ""}`}
              >
                {c.name} ·{" "}
                {state.products?.[c.id].published
                  ? "Published"
                  : !state.products
                    ? "Not built"
                    : canPublishProduct(state.products, c.id)
                      ? "Ready"
                      : "Blocked"}
              </span>
            ))}
          </div>
        </div>
        <button
          className="btn"
          disabled={!!busy || !state.silver || !bothReady || bothPublished}
          onClick={() => void publishBothDataProducts()}
        >
          {bothPublished
            ? "Both products published"
            : "Publish Member 360 & Claims 360"}
        </button>
      </section>
      <section
        className="card product-workspace"
        aria-label={`${contract.name} workspace`}
      >
        <div className="row">
          <div>
            <h2>{contract.name}</h2>
            <p>
              {contract.id === "member360"
                ? "Member health and coverage with associated claims and medication activity."
                : "Submitted medical claims, billed services and supplied financial decisions."}
            </p>
          </div>
          <button
            className="textbtn"
            onClick={() => openInspector("gold", "model")}
          >
            Inspect definitions and relationships →
          </button>
        </div>
        {state.products ? (
          <>
            <div className="product-metrics">
              {(selected === "member360"
                ? ["members", "active", "diabetes", "medicationEvents"]
                : ["claims", "submitted", "paid", "denialRate"]
              ).map((id) => (
                <div key={id}>
                  <small>
                    {
                      (
                        {
                          members: "Payer members",
                          active: "Active coverage",
                          diabetes: "Diabetes cohort",
                          medicationEvents: "Linked medication events",
                          claims: "Medical claims",
                          submitted: "Submitted amount",
                          paid: "Known paid amount",
                          denialRate: "Denial rate · finalized",
                        } as Record<string, string>
                      )[id]
                    }
                  </small>
                  <b>
                    {formatMetric(
                      id as Parameters<typeof formatMetric>[0],
                      metrics[id as keyof typeof metrics],
                    )}
                  </b>
                </div>
              ))}
            </div>
            <p className="muted">
              {candidate?.published
                ? "Published snapshot"
                : "Candidate preview"}{" "}
              · as of {state.products.asOf} · USD in this synthetic dataset.
              Pending outcomes remain unknown. Denial rates exclude pending
              claims.
            </p>
            <DataTable
              rows={(candidate?.rows || []).map((row) => ({ ...row }))}
              pageSize={5}
            />
            {selected === "claims360" && (
              <details className="compact-details">
                <summary>
                  Billed services · {candidate?.lines.length} service lines
                </summary>
                <p>
                  Each billed service is retained. Claim-level amounts are
                  counted once per claim, without multiplying them by the number
                  of services.
                </p>
                <DataTable
                  rows={(candidate?.lines || []).map((row) => ({ ...row }))}
                />
              </details>
            )}
          </>
        ) : (
          <div className="product-pending">
            <Database size={30} />
            <h3>Business view defined. No results have been built.</h3>
            <p>
              Build the business views to associate accepted healthcare records,
              protect patient identities and check the results. Business rules
              are available now.
            </p>
            <div className="concept-chips">
              {contract.questions.map((q) => (
                <span key={q} className="pill">
                  {q}
                </span>
              ))}
            </div>
          </div>
        )}
      </section>
      <section
        className="card publication-control"
        aria-label="Product validation gate"
      >
        <div>
          <h2>
            <ShieldCheck size={19} /> {contract.name} publication gate
          </h2>
          <p>
            {candidate
              ? `${checks.length} checks · ${blocked.length} blocking failures · ${warnings.length} warnings.`
              : "Each business view checks its required healthcare sources, patient associations, privacy protections and calculated measures."}
          </p>
          <span
            className={`pill ${candidate && !blocked.length ? "ok" : "warn"}`}
          >
            {candidate?.published
              ? "Published"
              : candidate
                ? blocked.length
                  ? "Publication blocked"
                  : "Ready to publish"
                : "Not built"}
          </span>
          <button
            className="textbtn"
            onClick={() => openInspector("gold", "evidence")}
          >
            Inspect full validation matrix →
          </button>
          {blocked.length > 0 && (
            <ul className="blocking-list">
              {blocked.slice(0, 4).map((c, i) => (
                <li key={`${c.id}-${i}`}>
                  {c.label}: {c.detail}
                </li>
              ))}
            </ul>
          )}
        </div>
        <button
          className="btn"
          disabled={
            !!busy ||
            !canPublishProduct(state.products, selected) ||
            !!candidate?.published
          }
          onClick={() => void publishDataProduct(selected)}
        >
          Publish {contract.name}
        </button>
      </section>
      {state.gold && (
        <section className="card next-action">
          <div>
            <h2>Products are ready for governed questions</h2>
            <p>
              The agent answers from approved published business views and
              supporting definitions. Patient identities remain in the internal
              evidence workspace.
            </p>
          </div>
          <div className="actions">
            <button className="btn" onClick={openAgent}>
              Open analytics agent <ArrowRight size={15} />
            </button>
            <Link className="btn secondary" to="/lineage">
              Explore lineage
            </Link>
          </div>
        </section>
      )}
    </>
  );
}
