import { useEffect, useState } from "react";
import {
  ArrowRight,
  CircleMinus,
  Equal,
  GitBranch,
  LoaderCircle,
  TriangleAlert,
  TrendingUp,
} from "lucide-react";
import { useApp } from "../context/AppContext";
import {
  CONNECTORS,
  KPI_DEFINITIONS,
  calculateAnalytics,
  formatKpi,
  formatKpiDelta,
  impactUnavailable,
} from "../services/mockService";
import type { ConnectorId, ImpactScenario, KpiId } from "../types";
import DataTable from "./DataTable";

const statusLabels = {
  changed: "Value changed",
  affected: "Affected inputs; value unchanged",
  unaffected: "Unaffected",
  blocked: "Projection blocked",
};
export default function ImpactExplorer({
  selected,
  select,
}: {
  selected: KpiId;
  select: (id: KpiId) => void;
}) {
  const { state, busy, previewImpact, clearImpact } = useApp();
  const [scenario, setScenario] = useState<ImpactScenario>(
    state.impact?.scenario || {
      kind: "remove-source",
      connectorId: state.files[0]?.connectorId || "salesforce",
    },
  );
  const impact = state.impact;
  const baseline =
    state.gold && state.privacy
      ? calculateAnalytics(state.privacy.records)
      : null;
  const definition = KPI_DEFINITIONS.find((item) => item.id === selected)!;
  const comparison = impact?.comparisons.find((item) => item.id === selected);
  useEffect(() => {
    if (impact) setScenario(impact.scenario);
  }, [impact]);
  function change(next: ImpactScenario) {
    setScenario(next);
    clearImpact();
  }
  const scenarios: { value: ImpactScenario; label: string; detail: string }[] =
    [
      {
        value: {
          kind: "remove-source",
          connectorId:
            scenario.kind === "remove-source"
              ? scenario.connectorId
              : state.files[0]?.connectorId || "salesforce",
        },
        label: "Remove a source",
        detail: "Exclude a connector’s rows",
      },
      {
        value: { kind: "reverse-merge" },
        label: "Reverse Sarah’s merge",
        detail: "Approve ↔ reject PAT-1001 / PAT-1099",
      },
      {
        value: { kind: "diagnosis" },
        label: "Correct a diagnosis",
        detail: "Sarah’s EHR + Claims · E11.9 → I10",
      },
      {
        value: { kind: "medication" },
        label: "Correct a medication",
        detail: "RX-002 · Semaglutide → Metformin",
      },
    ];
  const unavailable = impactUnavailable(
    scenario,
    state.files,
    state.processing,
  );
  const totals = [
    state.files.length
      ? state.files.reduce((sum, file) => sum + file.rows.length, 0)
      : null,
    state.bronze
      ? (state.processing?.inputCount ??
        state.files.reduce((sum, file) => sum + file.rows.length, 0))
      : null,
    state.silver ? (state.processing?.records.length ?? null) : null,
    state.gold ? (state.privacy?.records.length ?? null) : null,
    state.gold ? KPI_DEFINITIONS.length : null,
  ];
  return (
    <>
      <section className="card impact-controls" aria-labelledby="impact-title">
        <div className="row">
          <div>
            <div className="eyebrow">Change → downstream effect</div>
            <h2 id="impact-title">What-if impact preview</h2>
          </div>
          <span className="pill">Isolated simulation</span>
        </div>
        <p>
          Select one change to trace its effect through the processing layers
          and KPIs. The preview reuses the real demo rules on copied data;
          published data stays unchanged.
        </p>
        <div
          className="scenario-grid"
          role="group"
          aria-label="What-if scenarios"
        >
          {scenarios.map(({ value, label, detail }) => {
            const reason = impactUnavailable(
              value,
              state.files,
              state.processing,
            );
            return (
              <div
                key={value.kind}
                className={`scenario-option ${scenario.kind === value.kind ? "selected" : ""}`}
              >
                <button
                  aria-pressed={scenario.kind === value.kind}
                  disabled={!!busy || !!reason || !state.gold}
                  onClick={() => change(value)}
                >
                  <b>{label}</b>
                  <small>{detail}</small>
                </button>
                {reason && <small className="muted">{reason}</small>}
              </div>
            );
          })}
        </div>
        {scenario.kind === "remove-source" && (
          <div className="source-picker">
            <label htmlFor="impact-connector">Connector to exclude</label>
            <select
              id="impact-connector"
              disabled={!!busy || !state.gold}
              value={scenario.connectorId}
              onChange={(event) =>
                change({
                  kind: "remove-source",
                  connectorId: event.target.value as ConnectorId,
                })
              }
            >
              {CONNECTORS.map((connector) => (
                <option
                  key={connector.id}
                  value={connector.id}
                  disabled={
                    !state.files.some(
                      (file) => file.connectorId === connector.id,
                    )
                  }
                >
                  {connector.name} / {connector.source}
                  {!state.files.some(
                    (file) => file.connectorId === connector.id,
                  )
                    ? " — no checked data"
                    : ""}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="row impact-run">
          <button
            className="btn"
            disabled={!!busy || !state.gold || !!unavailable}
            onClick={() => void previewImpact(scenario)}
          >
            {busy === "Calculating lineage impact" ? (
              <LoaderCircle size={16} className="spin" />
            ) : (
              <GitBranch size={16} />
            )}{" "}
            Preview impact
          </button>
          {impact && (
            <button className="textbtn" disabled={!!busy} onClick={clearImpact}>
              Clear preview
            </button>
          )}
          <span className="muted">
            {!state.gold
              ? "Publish Gold to calculate baseline and projected KPIs."
              : unavailable || "No changes are applied to the workspace."}
          </span>
        </div>
        {impact && (
          <div className="impact-summary" role="status">
            <b>{impact.title}</b>
            <p>
              {impact.blockedReason ||
                `${impact.comparisons.filter((item) => item.status === "changed").length} KPI values change. Review affected dependencies below.`}
            </p>
            <small>
              Projection uses the baseline processing date:{" "}
              {new Date(impact.processedAt).toLocaleString()}.
            </small>
          </div>
        )}
      </section>
      <section className="card" aria-labelledby="impact-graph-title">
        <h2 id="impact-graph-title">Source-to-KPI impact path</h2>
        <p>
          {impact
            ? "Highlighted stages must be recomputed for this scenario. Counts compare published inputs with the projection."
            : "Select a KPI to inspect its dependencies, or run a scenario to highlight affected stages."}
        </p>
        <div className="flow impact-flow">
          {["Sources", "Bronze", "Silver", "Gold", "KPIs"].map(
            (name, index) => {
              const stage = impact?.stages[index];
              return (
                <div className="flowitem" key={name}>
                  {index > 0 && <ArrowRight className="arrow" size={19} />}
                  <div
                    className={`node ${stage?.affected ? "impact-node" : totals[index] !== null ? "complete" : ""}`}
                  >
                    <div className="eyebrow">{name}</div>
                    <h3>
                      {stage
                        ? `${stage.before} → ${stage.after ?? "Blocked"}`
                        : (totals[index] ?? "Pending")}
                    </h3>
                    <p>
                      {stage?.detail ||
                        [
                          "Checked valid source rows",
                          "Raw source rows",
                          "Published patient masters",
                          "Published analytics records",
                          "Published aggregate metrics",
                        ][index]}
                    </p>
                    <span className={`pill ${stage?.affected ? "warn" : ""}`}>
                      {stage
                        ? stage.affected
                          ? "↻ Recomputed"
                          : "= Unchanged upstream"
                        : totals[index] === null
                          ? "Pending"
                          : "Available"}
                    </span>
                  </div>
                </div>
              );
            },
          )}
        </div>
        <div className="dependency-detail">
          <div className="eyebrow">Selected KPI dependency</div>
          <h3>{definition.label}</h3>
          <div className="dependency-path">
            <span>Source fields: {definition.fields.join(", ")}</span>
            <ArrowRight size={16} />
            <span>Bronze: raw values</span>
            <ArrowRight size={16} />
            <span>Silver: {definition.silver}</span>
            <ArrowRight size={16} />
            <span>Gold: {definition.gold}</span>
          </div>
          {comparison && (
            <p>
              <b>{statusLabels[comparison.status]}.</b> {comparison.reason}
            </p>
          )}
        </div>
      </section>
      <section className="card" aria-labelledby="kpi-title">
        <div className="row">
          <h2 id="kpi-title">KPI impact matrix</h2>
          <span className="muted">Select a KPI to trace its fields</span>
        </div>
        <div className="kpi-grid">
          {KPI_DEFINITIONS.map((item) => {
            const row = impact?.comparisons.find(
              (value) => value.id === item.id,
            );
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
                id={`kpi-${item.id}`}
                key={item.id}
                className={`kpi-card ${row?.status || "baseline"} ${selected === item.id ? "selected" : ""}`}
                aria-pressed={selected === item.id}
                onClick={() => select(item.id)}
              >
                <b>{item.label}</b>
                <div className="kpi-numbers">
                  <span>
                    <small>Published</small>
                    <strong>
                      {baseline
                        ? formatKpi(item.id, baseline.values[item.id])
                        : "Pending"}
                    </strong>
                  </span>
                  {impact && (
                    <>
                      <ArrowRight size={16} />
                      <span>
                        <small>Projected</small>
                        <strong>
                          {impact.projected
                            ? formatKpi(item.id, row!.after)
                            : "Blocked"}
                        </strong>
                      </span>
                    </>
                  )}
                </div>
                {row ? (
                  <>
                    <span className="kpi-status">
                      <Icon size={15} />
                      {statusLabels[row.status]}
                    </span>
                    <small>Delta: {formatKpiDelta(item.id, row.delta)}</small>
                  </>
                ) : (
                  <small>
                    {baseline
                      ? "Run a scenario to compare"
                      : "Awaiting Gold publication"}
                  </small>
                )}
              </button>
            );
          })}
        </div>
        <p className="muted">
          Diabetes counts each matching patient once. Practice and diagnosis
          distributions can overlap. The switch rate is an illustrative proxy;
          rate differences use percentage points (pp).
        </p>
        {impact && (
          <details className="impact-evidence">
            <summary>
              Field changes and affected records ({impact.changes.length})
            </summary>
            <DataTable
              rows={impact.changes.map((row) => ({
                Record: row.record,
                Field: row.field,
                Before: row.before,
                After: row.after,
              }))}
            />
          </details>
        )}
        <details className="impact-evidence">
          <summary>
            Diagnosis, practice, medication and source-coverage comparisons
          </summary>
          {(["diagnosis", "practice", "medication", "source"] as const).map(
            (key) => {
              const before =
                impact?.baseline.distributions[key] ||
                baseline?.distributions[key] ||
                [];
              const after = impact?.projected?.distributions[key];
              const labels = [
                ...new Set([
                  ...before.map((item) => item.label),
                  ...(after || []).map((item) => item.label),
                ]),
              ].sort();
              return (
                <div key={key}>
                  <h3>
                    {key === "source"
                      ? "Source coverage"
                      : `${key[0].toUpperCase()}${key.slice(1)} distribution`}
                  </h3>
                  <DataTable
                    rows={labels.map((label) => {
                      const a =
                        before.find((item) => item.label === label)?.value || 0;
                      const b =
                        after?.find((item) => item.label === label)?.value || 0;
                      return {
                        Category: label,
                        Published: a,
                        Projected: after ? b : "—",
                        Delta: after ? b - a : "—",
                      };
                    })}
                    empty="Publish Gold to view category counts."
                  />
                </div>
              );
            },
          )}
        </details>
      </section>
    </>
  );
}
