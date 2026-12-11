import { useId, useMemo, useRef, useState } from "react";
import type { GraphNode, GraphTrace } from "../graph";
const kinds: Record<GraphNode["kind"], string> = {
  concept: "Business concept",
  rule: "Business rule",
  document: "Retrieved context",
  product: "Data product",
  measure: "Measure",
  evidence: "Calculated evidence",
};
export default function GraphCanvas({
  graph,
  compact = false,
}: {
  graph: GraphTrace;
  compact?: boolean;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const marker = "graph-arrow-" + useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const [selected, setSelected] = useState<string | null>(null),
    [zoom, setZoom] = useState(compact ? 0.8 : 1);
  const visible = useMemo(() => {
    if (!compact) return graph.nodes;
    const ids = new Set<string>();
    // The compact graph is one complete retrieved path plus its execution evidence.
    graph.paths
      .slice(0, 1)
      .forEach((p) => p.nodeIds.forEach((id) => ids.add(id)));
    graph.nodes
      .filter((n) => n.kind === "product" || n.id === "filter:diabetes")
      .forEach((n) => ids.add(n.id));
    graph.nodes
      .filter((n) => n.kind === "evidence")
      .slice(0, 1)
      .forEach((n) => ids.add(n.id));
    graph.seedIds.slice(0, 1).forEach((id) => ids.add(id));
    return graph.nodes.filter((n) => ids.has(n.id));
  }, [graph, compact]);
  const layout = useMemo(() => {
    const columns: GraphNode[][] = [[], [], [], []];
    for (const node of visible) {
      const col =
        node.kind === "document"
          ? 2
          : node.kind === "evidence"
            ? 3
            : node.kind === "rule" || node.kind === "product"
              ? 1
              : 0;
      columns[col].push(node);
    }
    columns.forEach((c) =>
      c.sort(
        (a, b) =>
          Number(!!b.seed) - Number(!!a.seed) || a.label.localeCompare(b.label),
      ),
    );
    const positions = new Map<string, { x: number; y: number }>();
    columns.forEach((nodes, c) =>
      nodes.forEach((n, r) =>
        positions.set(n.id, { x: 18 + c * 220, y: 20 + r * 102 }),
      ),
    );
    return {
      positions,
      width: compact ? 870 : 900,
      height: Math.max(1, ...columns.map((c) => c.length)) * 102 + 30,
    };
  }, [visible, compact]);
  const node = graph.nodes.find((n) => n.id === selected);
  if (!graph.nodes.length)
    return (
      <div className="graph-empty">
        No relevant graph entry point was found. The agent did not invent a
        graph path or supporting data.
      </div>
    );
  return (
    <div className={`graph-canvas-container ${compact ? "compact" : ""}`}>
      <div className="graph-toolbar">
        <span>
          {visible.length} of {graph.nodes.length} selected nodes
        </span>
        <div>
          <button
            type="button"
            onClick={() =>
              setZoom(
                Math.max(
                  0.25,
                  Math.min(
                    1,
                    (viewport.current?.clientWidth || 400) / layout.width,
                  ),
                ),
              )
            }
          >
            Fit
          </button>
          <button
            type="button"
            aria-label="Zoom out graph"
            onClick={() => setZoom((z) => Math.max(0.4, z - 0.15))}
          >
            −
          </button>
          <button
            type="button"
            aria-label="Reset graph zoom"
            onClick={() => setZoom(compact ? 0.8 : 1)}
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            aria-label="Zoom in graph"
            onClick={() => setZoom((z) => Math.min(1.4, z + 0.15))}
          >
            +
          </button>
        </div>
      </div>
      <div
        className="graph-scroll"
        ref={viewport}
        role="region"
        aria-label="Retrieved healthcare graph; scroll to pan"
        tabIndex={0}
      >
        <div
          style={{ width: layout.width * zoom, height: layout.height * zoom }}
        >
          <div
            className="graph-plane"
            style={{
              width: layout.width,
              height: layout.height,
              transform: `scale(${zoom})`,
              transformOrigin: "top left",
            }}
          >
            <svg
              className="graph-edges"
              width={layout.width}
              height={layout.height}
              aria-hidden="true"
            >
              <defs>
                <marker
                  id={marker}
                  viewBox="0 0 10 10"
                  refX="9"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 0 L 10 5 L 0 10 z" fill="#7f9abc" />
                </marker>
              </defs>
              {graph.edges
                .filter(
                  (e) =>
                    layout.positions.has(e.from) && layout.positions.has(e.to),
                )
                .map((e) => {
                  const a = layout.positions.get(e.from)!,
                    b = layout.positions.get(e.to)!;
                  const forward = b.x >= a.x,
                    x1 = a.x + (forward ? 180 : 0),
                    x2 = b.x + (forward ? 0 : 180),
                    y1 = a.y + 36,
                    y2 = b.y + 36;
                  return (
                    <g key={e.id}>
                      <path
                        d={`M${x1},${y1} C${(x1 + x2) / 2},${y1} ${(x1 + x2) / 2},${y2} ${x2},${y2}`}
                        stroke={
                          selected === e.from || selected === e.to
                            ? "#286adb"
                            : "#b4c6df"
                        }
                        strokeWidth={
                          selected === e.from || selected === e.to ? 3 : 1.5
                        }
                        fill="none"
                        markerEnd={`url(#${marker})`}
                      >
                        <title>{e.label}</title>
                      </path>
                      {(e.id.startsWith("cohort:") ||
                        selected === e.from ||
                        selected === e.to) && (
                        <text
                          x={(x1 + x2) / 2}
                          y={(y1 + y2) / 2 - 8}
                          textAnchor="middle"
                          fontSize="9"
                          fill="#335a89"
                          stroke="white"
                          strokeWidth="4"
                          paintOrder="stroke"
                        >
                          {e.label}
                        </text>
                      )}
                    </g>
                  );
                })}
            </svg>
            {visible.map((n) => {
              const point = layout.positions.get(n.id)!;
              return (
                <button
                  type="button"
                  key={n.id}
                  className={`graph-node graph-${n.kind} ${n.seed ? "graph-seed" : ""} ${selected === n.id ? "selected" : ""}`}
                  style={{ left: point.x, top: point.y }}
                  aria-pressed={selected === n.id}
                  aria-label={`${kinds[n.kind]}: ${n.label}`}
                  onClick={() => setSelected(n.id)}
                >
                  <small>
                    {n.seed ? "Matched · " : ""}
                    {kinds[n.kind]}
                  </small>
                  <b>{n.label}</b>
                </button>
              );
            })}
          </div>
        </div>
      </div>
      <p className="graph-pan-hint">
        Scroll to pan · select a node to inspect its definition and actual
        relationships.
      </p>
      {node && (
        <section
          className="graph-node-inspector"
          aria-label="Selected graph node"
        >
          <div className="row">
            <b>{node.label}</b>
            <button
              type="button"
              className="textbtn"
              onClick={() => setSelected(null)}
            >
              Close details
            </button>
          </div>
          <p>{node.description}</p>
          <small>
            {node.source} · {node.version}
          </small>
          <ul>
            {graph.edges
              .filter((e) => e.from === node.id || e.to === node.id)
              .map((e) => (
                <li key={e.id}>
                  {graph.nodes.find((n) => n.id === e.from)?.label}{" "}
                  <strong>→ {e.label} →</strong>{" "}
                  {graph.nodes.find((n) => n.id === e.to)?.label}
                </li>
              ))}
          </ul>
        </section>
      )}
    </div>
  );
}
