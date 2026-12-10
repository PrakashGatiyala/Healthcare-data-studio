import { useSearchParams } from "react-router-dom";
import { useApp } from "../context/AppContext";
import StageIntro from "../components/StageIntro";
import ProductImpactExplorer from "../components/ProductImpactExplorer";
import DataTable from "../components/DataTable";
import { CONTRACTS, DATASETS, VERSIONS } from "../model/registry";
export default function DataLineage() {
  const { state, openAgent } = useApp();
  const [params] = useSearchParams();
  const response = state.chat.find((m) => m.id === params.get("response"));
  return (
    <>
      <StageIntro
        layer="architecture"
        title="Follow the evidence. Understand the impact."
        description="Trace source fields, canonical relationships, rules, product contracts and the measure behind an agent answer. Simulate changes without modifying published products."
      />
      {response && (
        <section className="notice">
          <b>Lineage for analytical response</b>
          <p>“{response.question}”</p>
          <small>
            {response.answer.provenance === "projected"
              ? "What-if projection; published products were unchanged."
              : "Calculated from the cited published product snapshot."}{" "}
            {response.answer.scenarioId &&
            response.answer.scenarioId !== state.productImpact?.id
              ? "The original projection is no longer selected."
              : ""}
          </small>
          {response.answer.trace && (
            <p>
              Tool: {response.answer.trace.tool || "Knowledge retrieval"} ·
              Knowledge:{" "}
              {response.answer.trace.retrieval.map((r) => r.id).join(", ")}
            </p>
          )}
        </section>
      )}
      <ProductImpactExplorer />
      <section className="card">
        <div className="row">
          <h2>Published product provenance</h2>
          <button className="btn secondary small" onClick={openAgent}>
            Ask the agent
          </button>
        </div>
        <DataTable
          rows={CONTRACTS.map((c) => ({
            Product: c.name,
            Grain: c.grain,
            State: state.products?.[c.id].published
              ? "Published"
              : state.products
                ? "Candidate"
                : "Not built",
            Rows: state.products?.[c.id].rows.length ?? "—",
            Snapshot: state.products?.id || "—",
            "Silver run": state.products?.silverRunId || "—",
            Rules: c.ruleIds.join(", "),
            Ontology: VERSIONS.ontology,
          }))}
        />
      </section>
      <section className="card">
        <h2>Source table → canonical entity → product</h2>
        <DataTable
          rows={state.files.map((f) => ({
            Connector: f.connectorId,
            Extract: f.name,
            Table: DATASETS[f.name]?.label || f.source,
            "Raw rows": f.rows.length,
            Silver: (
              {
                ehr: "Person / SourceIdentity / Diagnosis",
                claims: "Claim / Adjudication / Diagnosis",
                pharmacy: "MedicationEvent",
                members: "Member / IdentityCrosswalk",
                coverage: "Coverage",
                providers: "Provider / Practice",
                claimLines: "ClaimLine",
              } as Record<string, string>
            )[DATASETS[f.name]?.kind || "ehr"],
            Gold:
              DATASETS[f.name]?.kind === "pharmacy"
                ? "Member 360"
                : "Member 360 / Claims 360",
            Status: state.bronze ? "Ingested" : "Checked",
          }))}
          empty="Connect and inspect a source to establish its lineage."
        />
      </section>
      <section className="card">
        <h2>Extract inspection provenance</h2>
        <DataTable
          rows={state.connectors
            .flatMap((c) => c.inspections)
            .map((i) => ({
              Connector: i.connectorId,
              Extract: i.name,
              Result: i.status,
              Records: i.recordCount,
              Disposition:
                i.status === "valid" ? "Accepted raw input" : "Excluded",
              Reason: i.reason,
            }))}
        />
      </section>
    </>
  );
}
