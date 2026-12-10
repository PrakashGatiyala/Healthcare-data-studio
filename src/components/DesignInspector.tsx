import { useEffect, useRef } from "react";
import { X, Layers, Network, BookOpen, FileSearch } from "lucide-react";
import { useApp } from "../context/AppContext";
import { CONTRACTS, DATASETS } from "../model/registry";
import BusinessRules from "./BusinessRules";
import ModelExplorer from "./ModelExplorer";
import ProcessingEvidence from "./ProcessingEvidence";
import PrivacyEvidence from "./PrivacyEvidence";
import DataTable from "./DataTable";
export default function DesignInspector() {
  const { state, closeInspector, openInspector } = useApp();
  const panel = useRef<HTMLDivElement>(null);
  const active = !!state.inspector;
  useEffect(() => {
    if (!active) return;
    const previous = document.activeElement as HTMLElement | null;
    const background = [
      document.querySelector("main"),
      document.querySelector("aside"),
    ].filter((e): e is HTMLElement => e instanceof HTMLElement);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    background.forEach((e) => (e.inert = true));
    panel.current?.querySelector<HTMLButtonElement>("button")?.focus();
    const keydown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeInspector();
      }
      if (event.key === "Tab") {
        const controls = [
          ...panel.current!.querySelectorAll<HTMLElement>(
            'button:not(:disabled),a[href],select,[tabindex="0"]',
          ),
        ].filter((e) => e.getClientRects().length);
        const first = controls[0],
          last = controls.at(-1);
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first?.focus();
        }
      }
    };
    document.addEventListener("keydown", keydown);
    return () => {
      background.forEach((e) => (e.inert = false));
      document.body.style.overflow = overflow;
      document.removeEventListener("keydown", keydown);
      if (previous?.isConnected) previous.focus();
    };
  }, [active]);
  if (!state.inspector) return null;
  const { layer, tab, focus } = state.inspector;
  const tabs = [
    ["rules", "Business rules", BookOpen],
    ["model", "Model & ontology", Network],
    ["evidence", "Execution evidence", FileSearch],
  ] as const;
  return (
    <div className="inspector-overlay">
      <div className="inspector-backdrop" onClick={closeInspector} />
      <div
        className="design-inspector"
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby="inspector-title"
      >
        <div className="inspector-heading">
          <div>
            <span className="eyebrow">Architecture to execution</span>
            <h2 id="inspector-title">
              <Layers size={20} />{" "}
              {layer === "architecture"
                ? "Architecture"
                : layer[0].toUpperCase() + layer.slice(1)}{" "}
              inspector
            </h2>
          </div>
          <button
            className="iconbtn"
            aria-label="Close inspector"
            onClick={closeInspector}
          >
            <X size={20} />
          </button>
        </div>
        <div
          className="inspector-tabs"
          role="tablist"
          aria-label="Inspection views"
        >
          {tabs.map(([id, label, Icon]) => (
            <button
              key={id}
              id={`inspector-tab-${id}`}
              role="tab"
              aria-selected={tab === id}
              aria-controls="inspector-content"
              tabIndex={tab === id ? 0 : -1}
              onClick={() => openInspector(layer, id, focus)}
              onKeyDown={(event) => {
                if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
                  event.preventDefault();
                  const next =
                    tabs[
                      (tabs.findIndex((t) => t[0] === id) +
                        (event.key === "ArrowRight" ? 1 : tabs.length - 1)) %
                        tabs.length
                    ][0];
                  openInspector(layer, next, focus);
                  requestAnimationFrame(() =>
                    document.getElementById(`inspector-tab-${next}`)?.focus(),
                  );
                }
              }}
            >
              <Icon size={15} />
              {label}
            </button>
          ))}
        </div>
        <div
          className="inspector-content"
          id="inspector-content"
          role="tabpanel"
          aria-labelledby={`inspector-tab-${tab}`}
          tabIndex={0}
        >
          {tab === "model" && <ModelExplorer layer={layer} />}
          {tab === "rules" && <BusinessRules layer={layer} />}
          {tab === "evidence" &&
            (layer === "bronze" ? (
              <>
                <h2>Inspected source extracts</h2>
                <DataTable
                  rows={state.connectors
                    .flatMap((c) => c.inspections)
                    .map((i) => ({
                      Connector: i.connectorId,
                      Extract: i.name,
                      Table: DATASETS[i.name]?.label || "Failed extract",
                      Rows: i.recordCount,
                      Result: i.status,
                      Reason: i.reason,
                    }))}
                />
                {state.files.map((f) => (
                  <details className="evidence-panel" key={f.id}>
                    <summary>
                      {f.name}
                      <span>{f.rows.length} raw rows</span>
                    </summary>
                    <div className="evidence-body">
                      <DataTable rows={f.rows} />
                    </div>
                  </details>
                ))}
              </>
            ) : layer === "gold" ? (
              <>
                <h2>Product contracts and privacy evidence</h2>
                {state.products ? (
                  CONTRACTS.map((c) => (
                    <section className="inspector-section" key={c.id}>
                      <h3>
                        {c.name} ·{" "}
                        {state.products![c.id].published
                          ? "Published"
                          : "Candidate"}
                      </h3>
                      <p>
                        Snapshot {state.products!.id} · Silver run{" "}
                        {state.products!.silverRunId} · as of{" "}
                        {state.products!.asOf}
                      </p>
                      <DataTable
                        rows={state.products![c.id].checks.map((check) => ({
                          Rule: check.id,
                          Check: check.label,
                          Checked: check.checked,
                          Issues: check.issues,
                          Result: check.passed
                            ? "Pass"
                            : check.blocking
                              ? "Blocked"
                              : "Warning",
                          Disposition: check.detail,
                        }))}
                      />
                    </section>
                  ))
                ) : (
                  <p className="empty">
                    Build product candidates to see measured contract checks.
                  </p>
                )}
                <PrivacyEvidence />
              </>
            ) : (
              <ProcessingEvidence focus={focus} />
            ))}
        </div>
      </div>
    </div>
  );
}
