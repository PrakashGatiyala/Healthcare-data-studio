import { useState } from "react";
import { ArrowRight, Download, Network } from "lucide-react";
import {
  ENTITIES,
  MEASURES,
  RELATIONSHIPS,
  CONTRACTS,
  DATASETS,
  ontologyJsonLd,
  VERSIONS,
} from "../model/registry";
import type { Layer } from "../domain";
import DataTable from "./DataTable";
export default function ModelExplorer({ layer }: { layer: Layer }) {
  const [selected, setSelected] = useState(
    layer === "gold" ? "Member360" : "Person",
  );
  const [mode, setMode] = useState<"logical" | "semantic">("logical");
  const entity = ENTITIES.find((e) => e.id === selected)!;
  const related = RELATIONSHIPS.filter(
    (r) => r.from === selected || r.to === selected,
  );
  function download() {
    const blob = new Blob([JSON.stringify(ontologyJsonLd(), null, 2)], {
      type: "application/ld+json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "healthdata-ontology.jsonld";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <>
      <div className="row">
        <div>
          <h2>One model, two views</h2>
          <p>
            Physical relationships explain the joins. Semantic concepts explain
            what those joins mean.
          </p>
        </div>
        <button className="btn secondary small" onClick={download}>
          <Download size={15} /> Export JSON-LD
        </button>
      </div>
      <div className="segmented" role="group" aria-label="Model view">
        <button
          aria-pressed={mode === "logical"}
          onClick={() => setMode("logical")}
        >
          Logical data model
        </button>
        <button
          aria-pressed={mode === "semantic"}
          onClick={() => setMode("semantic")}
        >
          Semantic ontology
        </button>
      </div>
      <div className="model-story" aria-label="Core entity relationships">
        {["Person", "Member", "Coverage"].map((id, i) => (
          <div key={id}>
            {i > 0 && <ArrowRight size={16} />}
            <button
              onClick={() => setSelected(id)}
              className={selected === id ? "active" : ""}
            >
              {id}
              <small>
                {i === 0
                  ? "mastered identity"
                  : i === 1
                    ? "payer-specific role"
                    : "effective period"}
              </small>
            </button>
          </div>
        ))}
      </div>
      <div className="entity-grid">
        {ENTITIES.map((e) => (
          <button
            key={e.id}
            aria-pressed={selected === e.id}
            className={`entity-card ${selected === e.id ? "selected" : ""} ${related.some((r) => r.from === e.id || r.to === e.id) ? "related" : ""}`}
            onClick={() => setSelected(e.id)}
          >
            <span className="eyebrow">{e.layer}</span>
            <b>{e.label}</b>
            <small>{e.grain}</small>
          </button>
        ))}
      </div>
      <section className="inspector-section">
        <div className="row">
          <h2>
            <Network size={18} /> {entity.label}
          </h2>
          <span className="pill">{VERSIONS.ontology}</span>
        </div>
        <p>{entity.description}</p>
        <div className="grain">
          <b>Grain</b> {entity.grain}
        </div>
        {mode === "logical" ? (
          <DataTable
            rows={entity.fields.map((f) => ({
              Field: f.name,
              Type: f.type,
              "Value required": f.required ? "Yes" : "Nullable / optional",
              Meaning: f.description,
            }))}
          />
        ) : (
          <>
            <h3>Business vocabulary</h3>
            <div className="concept-chips">
              {entity.synonyms.map((word) => (
                <span className="pill" key={word}>
                  {word}
                </span>
              ))}
            </div>
            <p>
              Stable concept: <code>urn:healthdata:{entity.id}</code>. Rules:{" "}
              {entity.ruleIds.join(", ")}. These definitions also guide
              retrieval and validation.
            </p>
            <p className="muted">
              Practical semantic model with JSON-LD interchange; no OWL reasoner
              or graph database is running.
            </p>
          </>
        )}
        <h3>
          {mode === "logical"
            ? "Relationships and cardinalities"
            : "Semantic relationships used by retrieval"}
        </h3>
        <div className="relation-list">
          {related.map((r, i) => (
            <button
              className="relation"
              key={i}
              onClick={() => setSelected(r.from === selected ? r.to : r.from)}
            >
              <b>{r.from}</b>
              <span>
                {r.label} <small>{r.cardinality}</small>
              </span>
              <ArrowRight size={15} />
              <b>{r.to}</b>
            </button>
          ))}
        </div>
      </section>
      {layer === "bronze" && (
        <>
          <h3>Source contracts</h3>
          <DataTable
            rows={Object.entries(DATASETS).map(([Extract, d]) => ({
              Extract,
              Table: d.label,
              Grain: d.grain,
              "Dataset kind": d.kind,
            }))}
          />
        </>
      )}
      {layer === "gold" &&
        CONTRACTS.map((c) => (
          <section className="inspector-section" key={c.id}>
            <h3>
              {c.name} contract · v{c.version}
            </h3>
            <p>{c.description}</p>
            <p>
              <b>Grain:</b> {c.grain}
            </p>
            <p>
              <b>Required tables:</b> {c.dependencies.join(", ")}
            </p>
            <p>
              <b>Model path:</b> {c.entities.join(" → ")}
            </p>
            <h4>Owned measure definitions</h4>
            <DataTable
              rows={MEASURES.filter((m) => m.product === c.id).map((m) => ({
                Measure: m.label,
                Unit: m.unit,
                Formula: m.formula,
              }))}
              pageSize={5}
            />
          </section>
        ))}
    </>
  );
}
