import { BookOpen, FileSearch, Network, Workflow } from "lucide-react";
import { useApp } from "../context/AppContext";
import type { Layer } from "../domain";
export default function StageIntro({
  layer,
  title,
  description,
}: {
  layer: Layer;
  title: string;
  description: string;
}) {
  const { openInspector } = useApp();
  return (
    <section className="stage-intro">
      <div>
        <div className="eyebrow">
          {layer === "architecture"
            ? "Reference architecture"
            : `${layer} / architecture to execution`}
        </div>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      <div className="inspection-actions">
        <button
          className="btn secondary small"
          onClick={() => openInspector(layer, "model")}
        >
          <Network size={15} /> Model & ontology
        </button>
        <button
          className="btn secondary small"
          onClick={() => openInspector(layer, "rules")}
        >
          <BookOpen size={15} /> Business rules
        </button>
        <button
          className="btn secondary small"
          onClick={() => openInspector(layer, "evidence")}
        >
          <FileSearch size={15} /> Execution evidence
        </button>
        <button
          className="textbtn"
          onClick={() => openInspector(layer, "production")}
        >
          <Workflow size={15} /> In production
        </button>
      </div>
    </section>
  );
}
