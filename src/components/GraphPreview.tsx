import { lazy, Suspense, useCallback, useState } from "react";
import { Network, Maximize2 } from "lucide-react";
import type { GraphTrace } from "../graph";
import GraphCanvas from "./GraphCanvas";
const GraphExplorer = lazy(() => import("./GraphExplorer"));
export default function GraphPreview({
  graph,
  sample = false,
}: {
  graph: GraphTrace;
  sample?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const close = useCallback(() => setExpanded(false), []);
  return (
    <section
      className="graph-preview"
      aria-label={sample ? "Sample healthcare graph" : "Question graph preview"}
    >
      <div className="row">
        <h4>
          <Network size={15} />{" "}
          {sample ? "Sample healthcare graph" : "Graph used for this answer"}
        </h4>
        <button
          type="button"
          className="textbtn"
          onClick={() => setExpanded(true)}
        >
          <Maximize2 size={13} /> Expand graph
        </button>
      </div>
      <p>
        {sample
          ? "Example knowledge paths; no patient-data query has run."
          : graph.disposition}
      </p>
      <div className="graph-legend">
        <span className="legend-concept">Concept</span>
        <span className="legend-rule">Rule</span>
        <span className="legend-document">Context</span>
        <span className="legend-evidence">Evidence</span>
      </div>
      <GraphCanvas graph={graph} compact />
      {graph.facts.slice(0, 2).map((f) => (
        <div className="graph-fact-summary" key={f.id}>
          <b>{f.label}</b>
          <span>{f.value}</span>
          <small>{f.relationship}</small>
        </div>
      ))}
      <small>
        {graph.contextIds.length} context entries · {graph.paths.length}{" "}
        retrieved paths ·{" "}
        {graph.scope === "knowledge"
          ? "No data tool executed"
          : graph.scope === "projected"
            ? "Projection aggregates"
            : "Published sample data"}
      </small>
      {expanded && (
        <Suspense fallback={<p role="status">Opening graph explorer…</p>}>
          <GraphExplorer graph={graph} sample={sample} onClose={close} />
        </Suspense>
      )}
    </section>
  );
}
