import { useEffect, useRef } from "react";
import {
  X,
  Layers,
  Network,
  BookOpen,
  FileSearch,
  Workflow,
} from "lucide-react";
import { useApp } from "../context/AppContext";
import {
  RULES,
  PRODUCTION,
  VERSIONS,
  CONTRACTS,
  DATASETS,
} from "../model/registry";
import ModelExplorer from "./ModelExplorer";
import ProcessingEvidence from "./ProcessingEvidence";
import PrivacyEvidence from "./PrivacyEvidence";
import DataTable from "./DataTable";
export default function DesignInspector() {
  const { state, closeInspector, openInspector } = useApp();
  const panel = useRef<HTMLDivElement>(null);
  const active = !!state.inspector;
  useEffect(() => {
    if (!active) return;
    const previous = document.activeElement as HTMLElement | null;
    const background = [
      document.querySelector("main"),
      document.querySelector("aside"),
    ].filter((e): e is HTMLElement => e instanceof HTMLElement);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    background.forEach((e) => (e.inert = true));
    panel.current?.querySelector<HTMLButtonElement>("button")?.focus();
    const keydown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeInspector();
      }
      if (event.key === "Tab") {
        const controls = [
          ...panel.current!.querySelectorAll<HTMLElement>(
            'button:not(:disabled),a[href],select,[tabindex="0"]',
          ),
        ].filter((e) => e.getClientRects().length);
        const first = controls[0],
          last = controls.at(-1);
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first?.focus();
        }
      }
    };
    document.addEventListener("keydown", keydown);
    return () => {
      background.forEach((e) => (e.inert = false));
      document.body.style.overflow = overflow;
      document.removeEventListener("keydown", keydown);
      if (previous?.isConnected) previous.focus();
    };
  }, [active]);
  if (!state.inspector) return null;
  const { layer, tab, focus } = state.inspector;
  const tabs = [
    ["model", "Model & ontology", Network],
    ["rules", "Business rules", BookOpen],
    ["evidence", "Execution evidence", FileSearch],
    ["production", "Production design", Workflow],
  ] as const;
  return (
    <div className="inspector-overlay">
      <div className="inspector-backdrop" onClick={closeInspector} />
      <div
        className="design-inspector"
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby="inspector-title"
      >
        <div className="inspector-heading">
          <div>
            <span className="eyebrow">Architecture to execution</span>
            <h2 id="inspector-title">
              <Layers size={20} />{" "}
              {layer === "architecture"
                ? "Architecture"
                : layer[0].toUpperCase() + layer.slice(1)}{" "}
              inspector
            </h2>
          </div>
          <button
            className="iconbtn"
            aria-label="Close inspector"
            onClick={closeInspector}
          >
            <X size={20} />
          </button>
        </div>
        <div
          className="inspector-tabs"
          role="tablist"
          aria-label="Inspection views"
        >
          {tabs.map(([id, label, Icon]) => (
            <button
              key={id}
              id={`inspector-tab-${id}`}
              role="tab"
              aria-selected={tab === id}
              aria-controls="inspector-content"
              tabIndex={tab === id ? 0 : -1}
              onClick={() => openInspector(layer, id, focus)}
              onKeyDown={(event) => {
                if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
                  event.preventDefault();
                  const next =
                    tabs[
                      (tabs.findIndex((t) => t[0] === id) +
                        (event.key === "ArrowRight" ? 1 : 3)) %
                        4
                    ][0];
                  openInspector(layer, next, focus);
                  requestAnimationFrame(() =>
                    document.getElementById(`inspector-tab-${next}`)?.focus(),
                  );
                }
              }}
            >
              <Icon size={15} />
              {label}
            </button>
          ))}
        </div>
        <div
          className="inspector-content"
          id="inspector-content"
          role="tabpanel"
          aria-labelledby={`inspector-tab-${tab}`}
          tabIndex={0}
        >
          {tab === "model" && <ModelExplorer layer={layer} />}
          {tab === "rules" && (
            <>
              <h2>Rules are executable contracts</h2>
              <p>
                Stable definitions are linked to measured populations and actual
                handlers. The catalog is read-only; curated lineage scenarios
                demonstrate policy changes.
              </p>
              <DataTable
                rows={RULES.filter(
                  (r) =>
                    layer === "architecture" ||
                    r.layer === layer ||
                    (layer === "gold" && r.id === "REF-001"),
                ).map((r) => {
                  const execution = state.domain?.ruleExecutions.find(
                    (e) => e.ruleId === r.id,
                  );
                  const productChecks = state.products
                    ? [
                        ...state.products.member360.checks,
                        ...state.products.claims360.checks,
                      ].filter((c) => c.id === r.id)
                    : [];
                  return {
                    ID: r.id,
                    Version: r.version,
                    Rule: r.label,
                    Inputs: r.inputs,
                    Condition: r.description,
                    Outcome: r.action,
                    Severity: r.severity,
                    Handler: r.handler,
                    Checked:
                      execution?.checked ??
                      (productChecks.length
                        ? productChecks.reduce((sum, c) => sum + c.checked, 0)
                        : "Not run"),
                    Issues:
                      execution?.issues ??
                      (productChecks.length
                        ? productChecks.reduce((sum, c) => sum + c.issues, 0)
                        : "—"),
                  };
                })}
                pageSize={8}
              />
              <div className="run-banner">
                <b>{VERSIONS.rules}</b>
                <span>
                  Rules, diagrams and knowledge entries share this registry.
                </span>
              </div>
            </>
          )}
          {tab === "evidence" &&
            (layer === "bronze" ? (
              <>
                <h2>Inspected source extracts</h2>
                <DataTable
                  rows={state.connectors
                    .flatMap((c) => c.inspections)
                    .map((i) => ({
                      Connector: i.connectorId,
                      Extract: i.name,
                      Table: DATASETS[i.name]?.label || "Failed extract",
                      Rows: i.recordCount,
                      Result: i.status,
                      Reason: i.reason,
                    }))}
                />
                {state.files.map((f) => (
                  <details className="evidence-panel" key={f.id}>
                    <summary>
                      {f.name}
                      <span>{f.rows.length} raw rows</span>
                    </summary>
                    <div className="evidence-body">
                      <DataTable rows={f.rows} />
                    </div>
                  </details>
                ))}
              </>
            ) : layer === "gold" ? (
              <>
                <h2>Product contracts and privacy evidence</h2>
                {state.products ? (
                  CONTRACTS.map((c) => (
                    <section className="inspector-section" key={c.id}>
                      <h3>
                        {c.name} ·{" "}
                        {state.products![c.id].published
                          ? "Published"
                          : "Candidate"}
                      </h3>
                      <p>
                        Snapshot {state.products!.id} · Silver run{" "}
                        {state.products!.silverRunId} · as of{" "}
                        {state.products!.asOf}
                      </p>
                      <DataTable
                        rows={state.products![c.id].checks.map((check) => ({
                          Rule: check.id,
                          Check: check.label,
                          Checked: check.checked,
                          Issues: check.issues,
                          Result: check.passed
                            ? "Pass"
                            : check.blocking
                              ? "Blocked"
                              : "Warning",
                          Disposition: check.detail,
                        }))}
                      />
                    </section>
                  ))
                ) : (
                  <p className="empty">
                    Build product candidates to see measured contract checks.
                  </p>
                )}
                <PrivacyEvidence />
              </>
            ) : (
              <ProcessingEvidence focus={focus} />
            ))}
          {tab === "production" && (
            <>
              <div className="production-notice">
                <b>Production reference only</b>
                <p>
                  The React application executes local synthetic-data
                  demonstrations. The services below are an architecture
                  explanation, not live connections or a production deployment.
                </p>
              </div>
              <div className="production-pipeline">
                {[
                  "Sources",
                  "Immutable raw",
                  "Canonical + MDM",
                  "Domain products",
                  "Retrieval + tools",
                  "Model gateway",
                ].map((label, i) => (
                  <div key={label}>
                    <span>{i + 1}</span>
                    <b>{label}</b>
                  </div>
                ))}
              </div>
              {PRODUCTION.map((p) => (
                <section
                  className={`production-card ${layer === p.stage.toLowerCase() ? "highlighted" : ""}`}
                  key={p.stage}
                >
                  <h2>{p.stage}</h2>
                  <div className="grid g2">
                    <div>
                      <span className="pill ok">Runs in this browser</span>
                      <p>{p.demo}</p>
                    </div>
                    <div>
                      <span className="pill">Production counterpart</span>
                      <p>{p.production}</p>
                    </div>
                  </div>
                  <small>Inspect here: {p.evidence}</small>
                </section>
              ))}
              <h3>Operational responsibilities</h3>
              <DataTable
                rows={[
                  {
                    Concern: "Change capture & replay",
                    Production:
                      "Persistent checkpoints, immutable source versions and idempotent business keys",
                    Demo: "Source recheck replaces data; no durable CDC is claimed",
                  },
                  {
                    Concern: "Matching quality",
                    Production:
                      "Candidate blocking, labeled evaluation, calibration, false-merge monitoring and steward audit",
                    Demo: "Reproducible weighted simulation; no trained model",
                  },
                  {
                    Concern: "Publication",
                    Production:
                      "Transactional snapshots, contracts, freshness SLOs and rollback",
                    Demo: "Versioned in-memory candidates; independent product gates",
                  },
                  {
                    Concern: "Security",
                    Production:
                      "Authentication, least privilege, row/column policies, consent controls, encryption and audit",
                    Demo: "Synthetic records only; no production authorization or privacy certification",
                  },
                  {
                    Concern: "RAG and agents",
                    Production:
                      "Permission-filtered retrieval, model gateway, tool authorization, grounding evaluation and observability",
                    Demo: "Actual local retrieval and typed aggregate tools; simulated answer generation",
                  },
                ]}
              />
              <p className="muted">
                The model is inspired by healthcare concepts; this is not a FHIR
                server, an adjudication system or a terminology service.
              </p>
              <p>
                <a
                  href="https://www.databricks.com/blog/what-is-medallion-architecture"
                  target="_blank"
                  rel="noreferrer"
                >
                  Medallion architecture
                </a>{" "}
                ·{" "}
                <a
                  href="https://hl7.org/fhir/R4/coverage.html"
                  target="_blank"
                  rel="noreferrer"
                >
                  HL7 Coverage concepts
                </a>{" "}
                ·{" "}
                <a
                  href="https://hl7.org/fhir/R4/explanationofbenefit.html"
                  target="_blank"
                  rel="noreferrer"
                >
                  Claim outcomes
                </a>
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
