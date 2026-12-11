import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { X, Network, Download } from "lucide-react";
import type { GraphTrace } from "../graph";
import GraphCanvas from "./GraphCanvas";
export default function GraphExplorer({
  graph,
  onClose,
  sample = false,
}: {
  graph: GraphTrace;
  onClose: () => void;
  sample?: boolean;
}) {
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const backgrounds = [
      ...document.querySelectorAll<HTMLElement>("main,aside,.agent-panel"),
    ].map((el) => ({ el, inert: el.inert }));
    backgrounds.forEach(({ el }) => (el.inert = true));
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panel.current?.querySelector<HTMLButtonElement>("button")?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
        onClose();
      }
      if (e.key === "Tab") {
        const controls = [
          ...panel.current!.querySelectorAll<HTMLElement>(
            'button:not(:disabled),[tabindex="0"],summary',
          ),
        ].filter((n) => n.getClientRects().length);
        const first = controls[0],
          last = controls.at(-1);
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last?.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first?.focus();
        }
      }
    };
    document.addEventListener("keydown", key, true);
    return () => {
      document.removeEventListener("keydown", key, true);
      backgrounds.forEach(({ el, inert }) => (el.inert = inert));
      document.body.style.overflow = overflow;
      if (previous?.isConnected) previous.focus();
    };
  }, [onClose]);
  function download() {
    const blob = new Blob([JSON.stringify(graph, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "healthcare-graphrag-evidence.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return createPortal(
    <div className="graph-modal-overlay">
      <div className="graph-modal-backdrop" onClick={onClose} />
      <div
        ref={panel}
        className="graph-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="graph-dialog-title"
      >
        <header>
          <div>
            <small>
              {sample
                ? "Sample graph · knowledge preview"
                : "Recorded graph retrieval"}
            </small>
            <h2 id="graph-dialog-title">
              <Network size={20} />{" "}
              {sample
                ? "Healthcare knowledge graph"
                : "Graph used for this answer"}
            </h2>
          </div>
          <button
            type="button"
            className="iconbtn"
            aria-label="Close graph preview"
            onClick={onClose}
          >
            <X size={20} />
          </button>
        </header>
        <div className="graph-modal-body">
          <p className="graph-question">{graph.query}</p>
          <div className="graph-metadata">
            <span>{graph.version}</span>
            <span>
              {graph.visitedCount} knowledge nodes inspected · maximum{" "}
              {graph.maxHops} hops
            </span>
            <span>{graph.contextIds.length} context entries selected</span>
            <span>
              {graph.scope === "knowledge"
                ? "Knowledge only"
                : graph.scope === "projected"
                  ? "Isolated projection"
                  : "Published healthcare data"}
            </span>
          </div>
          <p>{graph.disposition}</p>
          {graph.truncated && (
            <p>
              Traversal budget reached. Only the selected evidence paths are
              shown.
            </p>
          )}
          <GraphCanvas graph={graph} />
          <section className="graph-paths">
            <h3>Retrieval paths and citations</h3>
            {graph.paths.length ? (
              graph.paths.map((path) => (
                <details key={path.id}>
                  <summary>
                    {path.nodeIds
                      .map((id) => graph.nodes.find((n) => n.id === id)?.label)
                      .join(" → ")}
                  </summary>
                  <p>{path.reason}</p>
                  <small>Citation: {path.evidenceId}</small>
                  <ol>
                    {path.edgeIds.map((id, i) => {
                      const edge = graph.edges.find((e) => e.id === id)!;
                      return (
                        <li key={id}>
                          {
                            graph.nodes.find((n) => n.id === path.nodeIds[i])
                              ?.label
                          }{" "}
                          — {edge.label}{" "}
                          {edge.from === path.nodeIds[i]
                            ? "→"
                            : "← (reverse lookup)"}{" "}
                          {
                            graph.nodes.find(
                              (n) => n.id === path.nodeIds[i + 1],
                            )?.label
                          }
                          <small>{edge.source}</small>
                        </li>
                      );
                    })}
                  </ol>
                </details>
              ))
            ) : (
              <p>No evidence path selected.</p>
            )}
          </section>
          {!!graph.facts.length && (
            <section className="graph-facts">
              <h3>Evidence from the healthcare graph</h3>
              {graph.facts.map((f) => (
                <article key={f.id}>
                  <b>
                    {f.label}: {f.value}
                  </b>
                  <p>{f.relationship}</p>
                  <small>
                    {f.inputCount} input records · {f.matchedCount} matched
                    units
                    {f.denominatorCount !== undefined
                      ? ` · ${f.denominatorCount} in denominator`
                      : ""}
                  </small>
                  <p>{f.detail}</p>
                </article>
              ))}
            </section>
          )}
          <button type="button" className="btn secondary" onClick={download}>
            <Download size={15} /> Export this graph evidence
          </button>
          <p className="muted">
            {graph.snapshotId ? `Snapshot: ${graph.snapshotId}. ` : ""}Patient
            identities and individual graph keys are not included in this
            preview or export. Local graph retrieval is real; LLM synthesis
            remains simulated.
          </p>
        </div>
      </div>
    </div>,
    document.body,
  );
}
