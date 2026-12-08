import { ArrowRight } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { useApp } from "../context/AppContext";
import DataTable from "../components/DataTable";
import {
  CONNECTORS,
  formatNumber,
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
  const { state } = useApp();
  const [params] = useSearchParams();
  const response = state.chat.find(
    (message) => message.id === params.get("response"),
  );
  const selected = response?.answer.lineage || params.get("metric");
  const total = state.files.reduce((sum, file) => sum + file.rows.length, 0);
  const result = state.processing;
  const inspections = state.connectors.flatMap(
    (connector) => connector.inspections,
  );
  const checks = summarizeInspections(inspections);
  const nodes = [
    {
      title: "Sources",
      count: `${state.connectors.filter((connector) => connector.status === "ready").length} checked sources`,
      detail: `${checks.checked} extracts checked · ${checks.corrupted + checks.unsupported} excluded`,
      done: !!state.files.length,
    },
    {
      title: "Bronze",
      count: state.bronze ? `${formatNumber(total)} records` : "Pending",
      detail: `${state.files.length} valid connector extracts`,
      done: state.bronze,
    },
    {
      title: "Silver",
      count: state.silver
        ? `${formatNumber(result?.records.length || 0)} masters`
        : "Pending",
      detail: result
        ? "Standardized · matched · reviewed"
        : "Awaiting processing",
      done: state.silver,
    },
    {
      title: "Gold",
      count: state.gold
        ? `${formatNumber(state.privacy?.records.length || 0)} patients`
        : "Pending",
      detail: "Demo privacy · tokenized output",
      done: state.gold,
    },
    {
      title: "Analytics",
      count: state.gold ? "Gold connected" : "Locked",
      detail: `${state.chat.filter((message) => message.answer.kind === "calculated").length} analytical responses`,
      done: state.gold,
    },
  ];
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
        {state.gold ? (
          <Link className="btn" to="/agent">
            Open Agent Studio <ArrowRight size={15} />
          </Link>
        ) : (
          <button className="btn" disabled title="Publish Gold first">
            Open Agent Studio <ArrowRight size={15} />
          </button>
        )}
      </div>
      {response && (
        <section className="notice">
          <b>Lineage for analytical response</b>
          <p className="lineage-question">“{response.question}”</p>
          <span className="muted">
            This response used Healthcare Analytics v1.0 in the current
            workspace. Counts below describe the complete dataset; the
            highlighted metric describes its fields and transformation path.
          </span>
        </section>
      )}
      <section className="card">
        <h2>Source-to-product graph</h2>
        <p>
          {state.gold
            ? "Published lineage for Healthcare Analytics v1.0"
            : "Publish Gold to complete the lineage path."}
        </p>
        <div className="flow">
          {nodes.map((node, index) => (
            <div className="flowitem" key={node.title}>
              {index > 0 && <ArrowRight className="arrow" size={20} />}
              <div className={`node ${node.done ? "complete" : ""}`}>
                <div className="eyebrow">{node.title}</div>
                <h3>{node.count}</h3>
                <p>{node.detail}</p>
                <span className={`pill ${node.done ? "ok" : ""}`}>
                  {node.done ? "Available" : "Pending"}
                </span>
              </div>
            </div>
          ))}
        </div>
      </section>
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
          {selected && (
            <Link className="textbtn" to="/lineage">
              Show all metrics
            </Link>
          )}
        </div>
        <DataTable
          rows={metrics
            .filter(
              (metric) =>
                !selected ||
                metric.key === selected ||
                !metrics.some((item) => item.key === selected),
            )
            .map((metric) => ({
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
