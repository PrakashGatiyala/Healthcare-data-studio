import { useEffect, useState } from "react";
import {
  ArrowRight,
  Equal,
  GitBranch,
  TrendingUp,
  CircleMinus,
  TriangleAlert,
} from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { useApp } from "../context/AppContext";
import { CONNECTORS } from "../services/mockService";
import {
  METRICS,
  calculateProductMetrics,
  formatMetric,
} from "../services/agentService";
import { scenarioUnavailable } from "../services/productImpact";
import type { ProductMetric, ProductScenario } from "../domain";
import type { ConnectorId } from "../types";
import DataTable from "./DataTable";
const labels = {
  changed: "Value changed",
  affected: "Affected inputs; value unchanged",
  unaffected: "Unaffected",
  blocked: "Unavailable / blocked",
};
export default function ProductImpactExplorer() {
  const { state, busy, previewProducts, clearImpact, openInspector } = useApp();
  const [params, setParams] = useSearchParams();
  const [scenario, setScenario] = useState<ProductScenario>(
    state.productImpact?.scenario || {
      kind: "remove-source",
      connectorId: "membership",
    },
  );
  const selected = (METRICS.find((m) => m.id === params.get("measure"))?.id ||
    "members") as ProductMetric;
  const definition = METRICS.find((m) => m.id === selected)!;
  const impact = state.productImpact,
    baseline = calculateProductMetrics(state.products);
  useEffect(() => {
    if (impact) setScenario(impact.scenario);
  }, [impact]);
  useEffect(() => {
    if (params.get("response")) {
      const frame = requestAnimationFrame(() => {
        document
          .getElementById(`measure-${selected}`)
          ?.focus({ preventScroll: true });
        document
          .getElementById(`measure-${selected}`)
          ?.scrollIntoView({ block: "center" });
      });
      return () => cancelAnimationFrame(frame);
    }
  }, [params, selected]);
  const variants: {
    scenario: ProductScenario;
    label: string;
    detail: string;
  }[] = [
    {
      scenario: {
        kind: "remove-source",
        connectorId:
          scenario.kind === "remove-source"
            ? scenario.connectorId
            : "membership",
      },
      label: "Remove a source",
      detail: "Including membership & coverage",
    },
    {
      scenario: { kind: "reverse-merge" },
      label: "Reverse Sarah’s merge",
      detail: "Person identity ≠ membership",
    },
    {
      scenario: { kind: "diagnosis" },
      label: "Correct diagnosis",
      detail: "E11.9 → I10 in reference source rows",
    },
    {
      scenario: { kind: "medication" },
      label: "Correct medication",
      detail: "Semaglutide → Metformin for RX-002",
    },
    {
      scenario: { kind: "finalized-only" },
      label: "Finalized claims only",
      detail: "Change reporting policy CLM-003",
    },
  ];
  function choose(next: ProductScenario) {
    setScenario(next);
    clearImpact();
  }
  const reason = scenarioUnavailable(
    scenario,
    state.files,
    state.processing,
    state.products,
  );
  const comparison = impact?.comparisons.find((m) => m.id === selected);
  const stages = impact?.stages || [
    {
      name: "Sources",
      before: state.files.reduce((sum, f) => sum + f.rows.length, 0),
      after: null,
      detail: "Raw clinical + reference rows",
      affected: false,
    },
    {
      name: "Bronze",
      before: state.bronze
        ? state.files.reduce((sum, f) => sum + f.rows.length, 0)
        : 0,
      after: null,
      detail: "Valid raw rows; no mastering",
      affected: false,
    },
    {
      name: "Silver",
      before: state.silver ? state.processing?.records.length || 0 : 0,
      after: null,
      detail: "Published golden persons",
      affected: false,
    },
    {
      name: "Gold",
      before:
        Number(state.products?.member360.published || false) +
        Number(state.products?.claims360.published || false),
      after: null,
      detail: "Published domain products",
      affected: false,
    },
    {
      name: "KPIs",
      before: METRICS.filter((m) => baseline.values[m.id] !== null).length,
      after: null,
      detail: "Available measures at declared grains",
      affected: false,
    },
  ];
  return (
    <>
      <section className="card impact-controls">
        <div className="row">
          <div>
            <div className="eyebrow">Change → evidence → business impact</div>
            <h2>What-if impact preview</h2>
          </div>
          <span className="pill">Copied data only</span>
        </div>
        <p>
          Run a single scenario through the same mastering and product builders.
          Published data and stewardship decisions remain unchanged.
        </p>
        <div className="scenario-grid">
          {variants.map((v) => {
            const unavailable = scenarioUnavailable(
              v.scenario,
              state.files,
              state.processing,
              state.products,
            );
            return (
              <div
                className={`scenario-option ${scenario.kind === v.scenario.kind ? "selected" : ""}`}
                key={v.scenario.kind}
              >
                <button
                  aria-pressed={scenario.kind === v.scenario.kind}
                  disabled={!!busy || !!unavailable}
                  onClick={() => choose(v.scenario)}
                >
                  <b>{v.label}</b>
                  <small>{v.detail}</small>
                </button>
                {unavailable && <small className="muted">{unavailable}</small>}
              </div>
            );
          })}
        </div>
        {scenario.kind === "remove-source" && (
          <div className="source-picker">
            <label htmlFor="impact-connector">Source to exclude</label>
            <select
              id="impact-connector"
              value={scenario.connectorId}
              disabled={!!busy}
              onChange={(e) =>
                choose({
                  kind: "remove-source",
                  connectorId: e.target.value as ConnectorId,
                })
              }
            >
              {CONNECTORS.map((c) => (
                <option
                  key={c.id}
                  value={c.id}
                  disabled={!state.files.some((f) => f.connectorId === c.id)}
                >
                  {c.name} / {c.source}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="impact-run row">
          <button
            className="btn"
            disabled={!!busy || !!reason}
            onClick={() => void previewProducts(scenario)}
          >
            <GitBranch size={16} /> Preview impact
          </button>
          {impact && (
            <button className="textbtn" disabled={!!busy} onClick={clearImpact}>
              Clear preview
            </button>
          )}
          <span className="muted">
            {reason || "No source, review decision or product is modified."}
          </span>
        </div>
        {impact && (
          <div className="impact-summary" role="status">
            <b>{impact.title}</b>
            <p>
              {impact.comparisons.filter((c) => c.status === "changed").length}{" "}
              KPI values change. {impact.blocked.join(" ")}
            </p>
            <small>
              Projection reuses the published analytical date and privacy
              policy.
            </small>
          </div>
        )}
      </section>
      <section className="card">
        <h2>Source-to-answer dependency path</h2>
        <p>
          {impact
            ? "Highlighted stages are recomputed. Upstream stages remain unchanged for review or reporting-policy changes."
            : "Select a measure to inspect its semantics; publish products to calculate impacts."}
        </p>
        <div className="flow impact-flow">
          {stages.map((stage, i) => (
            <div className="flowitem" key={stage.name}>
              {i > 0 && <ArrowRight className="arrow" size={18} />}
              <div
                className={`node ${impact && stage.affected ? "impact-node" : "complete"}`}
              >
                <span className="eyebrow">{stage.name}</span>
                <h3>
                  {stage.before}
                  {impact ? ` → ${stage.after ?? "Blocked"}` : ""}
                </h3>
                <p>{stage.detail}</p>
                <span className="pill">
                  {impact
                    ? stage.affected
                      ? "↻ Recomputed"
                      : "= Unchanged upstream"
                    : "Current workspace"}
                </span>
              </div>
            </div>
          ))}
        </div>
        <div className="dependency-detail">
          <span className="eyebrow">
            Selected measure / {definition.product}
          </span>
          <h3>{definition.label}</h3>
          <p>{definition.formula}</p>
          <div className="dependency-path">
            <span>Source fields and keys</span>
            <ArrowRight size={15} />
            <span>
              Silver:{" "}
              {definition.product === "claims360"
                ? "Claim → ClaimLine / Member / Adjudication"
                : "Person → Member → Coverage / clinical events"}
            </span>
            <ArrowRight size={15} />
            <span>Gold: {definition.product}</span>
            <ArrowRight size={15} />
            <span>Typed analytics tool + cited knowledge</span>
          </div>
          {comparison && (
            <p>
              <b>{labels[comparison.status]}.</b> {comparison.reason}
            </p>
          )}
          <button
            className="textbtn"
            onClick={() =>
              openInspector(
                definition.product === "silver" ? "silver" : "gold",
                "model",
              )
            }
          >
            Inspect model and ontology →
          </button>
        </div>
      </section>
      <section className="card">
        <div className="row">
          <h2>KPI impact matrix</h2>
          <small>Amounts: USD · rate deltas: percentage points</small>
        </div>
        <div className="kpi-grid">
          {METRICS.map((metric) => {
            const row = impact?.comparisons.find((r) => r.id === metric.id);
            const Icon =
              row?.status === "changed"
                ? TrendingUp
                : row?.status === "affected"
                  ? Equal
                  : row?.status === "blocked"
                    ? TriangleAlert
                    : CircleMinus;
            return (
              <button
                id={`measure-${metric.id}`}
                key={metric.id}
                className={`kpi-card ${row?.status || ""} ${selected === metric.id ? "selected" : ""}`}
                aria-pressed={selected === metric.id}
                onClick={() =>
                  setParams(
                    (prev) => {
                      const next = new URLSearchParams(prev);
                      next.set("measure", metric.id);
                      return next;
                    },
                    { replace: true },
                  )
                }
              >
                <b>{metric.label}</b>
                <div className="kpi-numbers">
                  <span>
                    <small>Published</small>
                    <strong>
                      {formatMetric(metric.id, baseline.values[metric.id])}
                    </strong>
                  </span>
                  {row && (
                    <>
                      <ArrowRight size={14} />
                      <span>
                        <small>Projected</small>
                        <strong>{formatMetric(metric.id, row.after)}</strong>
                      </span>
                    </>
                  )}
                </div>
                <span className="kpi-status">
                  <Icon size={14} />
                  {row ? labels[row.status] : metric.product}
                </span>
                {row && (
                  <small>
                    Delta:{" "}
                    {row.delta === null
                      ? "N/A"
                      : formatMetric(metric.id, row.delta, true)}
                  </small>
                )}
              </button>
            );
          })}
        </div>
        <p className="muted">
          An unavailable source or denominator is not zero. A rejected clinical
          identity match does not create a new payer member.
        </p>
        {impact && (
          <>
            <details className="impact-evidence">
              <summary>
                Actual changed fields and records · {impact.changes.length}
              </summary>
              <DataTable rows={impact.changes} />
            </details>
            <details className="impact-evidence">
              <summary>
                Category comparisons: diagnoses, medications, practices and
                sources
              </summary>
              {Object.keys(impact.categories.baseline).map((key) => {
                const before = impact.categories.baseline[key],
                  after = impact.categories.projected[key];
                const labels = [
                  ...new Set([
                    ...before.map((row) => row.label),
                    ...after.map((row) => row.label),
                  ]),
                ].sort();
                return (
                  <div key={key}>
                    <h3>{key}</h3>
                    <DataTable
                      rows={labels.map((label) => {
                        const a =
                            before.find((r) => r.label === label)?.value || 0,
                          b = after.find((r) => r.label === label)?.value || 0;
                        return {
                          Category: label,
                          Published: a,
                          Projected: b,
                          Delta: b - a,
                        };
                      })}
                    />
                  </div>
                );
              })}
            </details>
          </>
        )}
      </section>
    </>
  );
}
