import { useEffect } from "react";
import type { KpiId } from "../types";
import ImpactExplorer from "../components/ImpactExplorer";
import { ArrowRight } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { useApp } from "../context/AppContext";
import DataTable from "../components/DataTable";
import {
  CONNECTORS,
  KPI_DEFINITIONS,
  summarizeInspections,
} from "../services/mockService";

const metrics = [
  {
    key: "overview",
    metric: "Patient counts & source coverage",
    gold: "Patient tokens + source labels",
    silver: "Patient ID matching; steward-reviewed merges",
    bronze: "EHR + Claims + Pharmacy",
  },
  {
    key: "cohort",
    metric: "Diagnosis cohorts",
    gold: "Diagnosis code arrays",
    silver: "Diagnosis normalization; patient consolidation",
    bronze: "EHR + Claims",
  },
  {
    key: "practice",
    metric: "Practice counts",
    gold: "Practice label arrays",
    silver: "Practice attribution; patient consolidation",
    bronze: "Claims + EHR",
  },
  {
    key: "medication",
    metric: "Medication & switch demo proxy",
    gold: "Medication labels + event months",
    silver: "Patient matching; medication event consolidation",
    bronze: "Pharmacy",
  },
];

export default function DataLineage() {
  const { state, openAgent } = useApp();
  const [params, setParams] = useSearchParams();
  const response = state.chat.find(
    (message) => message.id === params.get("response"),
  );
  const selected = response?.answer.lineage || params.get("metric");
  const kpi = (KPI_DEFINITIONS.find((item) => item.id === params.get("kpi"))
    ?.id ||
    response?.answer.kpi ||
    KPI_DEFINITIONS.find((item) => item.group === selected)?.id ||
    "patients") as KpiId;
  function selectKpi(id: KpiId) {
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        next.set("kpi", id);
        return next;
      },
      { replace: true },
    );
  }
  useEffect(() => {
    if (params.get("response")) {
      const frame = requestAnimationFrame(() => {
        document.getElementById(`kpi-${kpi}`)?.focus({ preventScroll: true });
        document
          .getElementById(`kpi-${kpi}`)
          ?.scrollIntoView({ block: "center", behavior: "instant" });
      });
      return () => cancelAnimationFrame(frame);
    }
  }, [params, kpi]);
  const total = state.files.reduce((sum, file) => sum + file.rows.length, 0);
  const result = state.processing;
  const inspections = state.connectors.flatMap(
    (connector) => connector.inspections,
  );
  const checks = summarizeInspections(inspections);
  return (
    <>
      <div className="heading">
        <div>
          <div className="eyebrow">04 / Lineage</div>
          <h1>End-to-end data lineage</h1>
          <p>
            Trace data products and analytical metrics back to source feeds.
          </p>
        </div>
        <button className="btn" onClick={openAgent}>
          Open analytics agent <ArrowRight size={15} />
        </button>
      </div>
      {response && (
        <section className="notice">
          <b>Lineage for analytical response</b>
          <p className="lineage-question">“{response.question}”</p>
          <span className="muted">
            {response.answer.provenance === "projected"
              ? "This response describes a what-if projection. Published Gold remains unchanged."
              : "This response used published Gold in the current workspace."}
            {response.answer.provenance === "projected" &&
              response.answer.scenarioId !== state.impact?.id &&
              " The original preview is no longer selected; run that scenario again to inspect its comparison."}
            The selected KPI shows its source fields and transformation path.
          </span>
        </section>
      )}
      <ImpactExplorer selected={kpi} select={selectKpi} />
      <section className="card">
        <h2>Stage transformation details</h2>
        <DataTable
          rows={[
            {
              Stage: "Bronze",
              Input: total,
              Output: state.bronze ? total : "—",
              Transformation: `Connector checks; ${checks.valid} valid extracts; ${checks.corrupted + checks.unsupported} failed extracts excluded; preserve raw rows`,
              Status: state.bronze ? "Ingested" : "Pending",
            },
            {
              Stage: "Silver",
              Input: state.bronze ? total : "—",
              Output: state.silver ? result!.records.length : "—",
              Transformation: result
                ? `${result.quarantine.length} source rows quarantined; ${result.duplicateCount} duplicates removed; ${result.retainedRows.length} rows retained; ${result.reviews.filter((item) => item.decision === "approved").length} merges approved; field-level survivorship and validation recorded`
                : "Normalize, deduplicate, match, steward review",
              Status: state.silver
                ? "Published"
                : result
                  ? "Processed; awaiting publication"
                  : "Pending",
            },
            {
              Stage: "Gold",
              Input: state.silver ? result!.records.length : "—",
              Output: state.gold ? state.privacy!.records.length : "—",
              Transformation: state.privacy
                ? `${state.privacy.findings.length} populated fields classified; ${state.privacy.removedValues} direct identifier values excluded/replaced; ${state.privacy.datesGeneralized} dates generalized; ${state.privacy.tokenMappings.length} sequential tokens; ${state.privacy.stages.map((stage) => `${stage.title}: ${stage.status}`).join("; ")}`
                : "Full-master field classification; allowlisted projection; dates generalized; internal token mapping excluded from Gold",
              Status: state.gold
                ? "Published"
                : state.privacy
                  ? "Privacy processed; awaiting publication"
                  : "Pending",
            },
          ]}
        />
      </section>
      <section className="card">
        <div className="row">
          <h2>Metric lineage · demonstration rules</h2>
        </div>
        <DataTable
          rows={metrics.map((metric) => ({
            "Business metric": metric.metric,
            "Gold fields": metric.gold,
            "Silver transformation": metric.silver,
            "Bronze source": metric.bronze
              .split(" + ")
              .map(
                (source) =>
                  `${CONNECTORS.find((connector) => connector.source === source)?.name} / ${source}`,
              )
              .join(" + "),
          }))}
        />
      </section>
      <section className="card">
        <h2>Connector extract provenance</h2>
        <DataTable
          rows={inspections.map((inspection) => ({
            Connector: CONNECTORS.find(
              (connector) => connector.id === inspection.connectorId,
            )!.name,
            Feed: CONNECTORS.find(
              (connector) => connector.id === inspection.connectorId,
            )!.source,
            Extract: inspection.name,
            Records:
              inspection.status === "valid" ? inspection.recordCount : "—",
            Status:
              inspection.status === "valid"
                ? state.bronze
                  ? "Ingested into Bronze"
                  : "Checked; ready for ingestion"
                : "Excluded",
            Detail:
              inspection.status === "valid"
                ? "CSV/JSON parsing passed"
                : inspection.reason,
          }))}
          empty="Connect a source to begin its extract inspection and lineage trail."
        />
      </section>
    </>
  );
}
