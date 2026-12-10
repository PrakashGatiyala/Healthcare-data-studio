import { useState } from "react";
import {
  ArrowRight,
  Building2,
  Cloud,
  Database,
  LoaderCircle,
  Plug,
  RefreshCw,
  Unplug,
  UserRound,
  Users,
} from "lucide-react";
import { Link } from "react-router-dom";
import { useApp } from "../context/AppContext";
import { CONNECTORS, summarizeInspections } from "../services/mockService";
import {
  DATASETS,
  datasetKind,
  isClinicalDataset,
  SOURCE_BUSINESS_NAMES,
} from "../model/registry";
import DataTable from "../components/DataTable";
import StageIntro from "../components/StageIntro";
const icons = {
  salesforce: Cloud,
  siebel: Building2,
  sap: Database,
  membership: Users,
};
export default function Dashboard() {
  const {
    state,
    busy,
    connectConnector,
    recheckConnector,
    disconnectConnector,
    ingest,
    openInspector,
  } = useApp();
  const [tab, setTab] = useState<"ingestion" | "tables">("ingestion");
  const [selected, setSelected] = useState("");
  const inspections = state.connectors.flatMap((c) => c.inspections),
    totals = summarizeInspections(inspections);
  const file = state.files.find((f) => f.id === selected) || state.files[0];
  return (
    <>
      <StageIntro
        layer="bronze"
        title="Bring the patient’s healthcare history together"
        description="Receive patient care records, medical claims, medication dispensing and member coverage from four demonstration sources. Check received files before using their records."
      />
      <div className="page-tabs" role="tablist" aria-label="Bronze views">
        <button
          role="tab"
          id="bronze-ingestion-tab"
          tabIndex={tab === "ingestion" ? 0 : -1}
          onKeyDown={(e) => {
            if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
              e.preventDefault();
              setTab("tables");
              requestAnimationFrame(() =>
                document.getElementById("bronze-tables-tab")?.focus(),
              );
            }
          }}
          aria-selected={tab === "ingestion"}
          aria-controls="bronze-content"
          onClick={() => setTab("ingestion")}
        >
          Receive healthcare records
        </button>
        <button
          role="tab"
          id="bronze-tables-tab"
          tabIndex={tab === "tables" ? 0 : -1}
          onKeyDown={(e) => {
            if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
              e.preventDefault();
              setTab("ingestion");
              requestAnimationFrame(() =>
                document.getElementById("bronze-ingestion-tab")?.focus(),
              );
            }
          }}
          aria-selected={tab === "tables"}
          aria-controls="bronze-content"
          onClick={() => setTab("tables")}
        >
          Records received <span>{state.files.length}</span>
        </button>
      </div>
      <div
        role="tabpanel"
        id="bronze-content"
        aria-labelledby={`bronze-${tab}-tab`}
      >
        {tab === "ingestion" ? (
          <>
            <div className="connector-grid">
              {CONNECTORS.map((def) => {
                const connector = state.connectors.find(
                  (c) => c.id === def.id,
                )!;
                const counts = summarizeInspections(connector.inspections);
                const pending = ["connecting", "scanning"].includes(
                  connector.status,
                );
                const Icon = icons[def.id];
                return (
                  <section
                    key={def.id}
                    className="card connectorcard"
                    aria-label={`${def.name} connector`}
                  >
                    <div className="row">
                      <div className="sourceicon">
                        <Icon size={23} />
                      </div>
                      <span className="pill">{def.source}</span>
                    </div>
                    <h2>{SOURCE_BUSINESS_NAMES[def.source]}</h2>
                    <small className="muted">
                      {def.source === "Membership"
                        ? "Membership system"
                        : `${def.source} · ${def.name}`}
                    </small>
                    <p>{def.description}</p>
                    <span
                      className={`pill ${connector.status === "ready" ? (counts.corrupted + counts.unsupported ? "warn" : "ok") : ""}`}
                      role="status"
                    >
                      {pending && <LoaderCircle size={13} className="spin" />}
                      {connector.status === "ready"
                        ? counts.corrupted + counts.unsupported
                          ? "Connected · Issues found"
                          : "Connected · Checks passed"
                        : connector.status === "error"
                          ? "Retrieval error"
                          : connector.status === "disconnected"
                            ? "Disconnected"
                            : connector.status === "connecting"
                              ? "Connecting…"
                              : "Checking…"}
                    </span>
                    <p className="muted">
                      {connector.status === "ready"
                        ? `${counts.valid} usable files · ${counts.records} healthcare records`
                        : pending
                          ? "Checking received healthcare files."
                          : "Synthetic healthcare records for demonstration."}
                    </p>
                    {connector.error && (
                      <p className="error">{connector.error}</p>
                    )}
                    <div className="actions">
                      {connector.status === "disconnected" ? (
                        <button
                          className="btn"
                          disabled={!!busy}
                          onClick={() => void connectConnector(def.id)}
                          aria-label={`Connect ${def.name}`}
                        >
                          <Plug size={15} /> Connect
                        </button>
                      ) : (
                        <>
                          <button
                            className="btn secondary small"
                            disabled={!!busy}
                            onClick={() => void recheckConnector(def.id)}
                            aria-label={`Recheck ${def.name}`}
                          >
                            <RefreshCw size={14} /> Recheck
                          </button>
                          <button
                            className="iconbtn"
                            disabled={!!busy}
                            onClick={() => disconnectConnector(def.id)}
                            aria-label={`Disconnect ${def.name}`}
                          >
                            <Unplug size={16} />
                          </button>
                        </>
                      )}
                    </div>
                  </section>
                );
              })}
            </div>
            <section className="card">
              <div className="row">
                <div>
                  <h2>Pre-ingestion checks</h2>
                  <p>
                    Check that received files can be read and account for their
                    records. Clinical and business checks follow in Silver.
                  </p>
                </div>
                <button
                  className="textbtn"
                  onClick={() => openInspector("bronze", "evidence")}
                >
                  Inspect file-level evidence →
                </button>
              </div>
              <div
                className="tablewrap"
                role="region"
                aria-label="Pre-ingestion matrix"
                tabIndex={0}
              >
                <table>
                  <thead>
                    <tr>
                      <th>Healthcare source</th>
                      <th>Files discovered</th>
                      <th>Files checked</th>
                      <th>Valid</th>
                      <th>Corrupted</th>
                      <th>Unsupported</th>
                      <th>Records ready</th>
                    </tr>
                  </thead>
                  <tbody>
                    {CONNECTORS.map((def) => {
                      const c = state.connectors.find((c) => c.id === def.id)!;
                      const t = summarizeInspections(c.inspections);
                      return (
                        <tr key={def.id}>
                          <th scope="row">
                            {SOURCE_BUSINESS_NAMES[def.source]}
                          </th>
                          <td>
                            {c.status === "disconnected"
                              ? 0
                              : def.extracts.length}
                          </td>
                          <td>{t.checked}</td>
                          <td>{t.valid}</td>
                          <td>{t.corrupted}</td>
                          <td>{t.unsupported}</td>
                          <td>{t.records}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr>
                      <th>Total</th>
                      <td>
                        {state.connectors.reduce(
                          (n, c) =>
                            n +
                            (c.status === "disconnected"
                              ? 0
                              : CONNECTORS.find((d) => d.id === c.id)!.extracts
                                  .length),
                          0,
                        )}
                      </td>
                      <td>{totals.checked}</td>
                      <td>{totals.valid}</td>
                      <td>{totals.corrupted}</td>
                      <td>{totals.unsupported}</td>
                      <td>{totals.records}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
              {inspections
                .filter((i) => i.status !== "valid")
                .map((i) => (
                  <div className="extract-issue" key={i.id}>
                    <b>
                      {i.name} · {i.status}
                    </b>
                    <span>{i.reason} Excluded from ingestion.</span>
                  </div>
                ))}
            </section>
          </>
        ) : (
          <section className="card table-browser">
            <div className="row">
              <div>
                <h2>Records received</h2>
                <p>
                  Original records as supplied by each healthcare source.
                  Formatting and repeated submissions remain visible.
                </p>
              </div>
              <button
                className="textbtn"
                onClick={() => openInspector("bronze", "model")}
              >
                Inspect source definitions →
              </button>
            </div>
            {state.files.length ? (
              <>
                <label className="field-label" htmlFor="source-table">
                  Healthcare file
                </label>
                <select
                  id="source-table"
                  value={file.id}
                  onChange={(e) => setSelected(e.target.value)}
                >
                  {state.files.map((f) => (
                    <option key={f.id} value={f.id}>
                      {CONNECTORS.find((c) => c.id === f.connectorId)?.name} /{" "}
                      {DATASETS[f.name]?.label || f.name} · {f.rows.length} rows
                    </option>
                  ))}
                </select>
                <div className="table-contract">
                  <span className="pill">{datasetKind(file)}</span>
                  <b>{file.name}</b>
                  <span>{DATASETS[file.name]?.grain}</span>
                  <small>
                    {Object.keys(file.rows[0] || {}).length} raw columns ·{" "}
                    {file.rows.length} raw rows
                  </small>
                </div>
                <DataTable key={file.id} rows={file.rows} pageSize={5} />
              </>
            ) : (
              <p className="empty">
                Connect a healthcare source to inspect received records. Failed
                files show their investigation reason.
              </p>
            )}
          </section>
        )}
      </div>
      <section className="card ingestion-action">
        <div>
          <div className="eyebrow">Received healthcare records → Bronze</div>
          <h2>
            {state.bronze
              ? "Bronze is ready"
              : "Accept the usable healthcare records"}
          </h2>
          <p>
            {totals.records} healthcare records across {totals.valid} usable
            files. {totals.corrupted + totals.unsupported} failed files
            excluded.
          </p>
          <small>
            Patient care, claims, medication and enrollment records describe
            different business activities. Changing a source requires later
            results to be rebuilt.
          </small>
        </div>
        <div className="actions">
          <button
            className="btn"
            disabled={!!busy || !state.files.length || state.bronze}
            onClick={() => void ingest()}
          >
            Ingest valid data into Bronze
          </button>
          {state.bronze && (
            <Link className="btn secondary" to="/silver">
              Continue to Silver <ArrowRight size={15} />
            </Link>
          )}
        </div>
      </section>
      <details className="card reference-raw">
        <summary>
          <UserRound size={17} /> Reference example · Sarah / PAT-1001 across
          the three clinical feeds
        </summary>
        <p>
          No identity resolution has happened here. This view includes the
          duplicate claim.
        </p>
        <div className="grid g3 patientpreview">
          {CONNECTORS.filter((c) => c.id !== "membership").map((c) => {
            const rows = state.files
              .filter((f) => f.connectorId === c.id && isClinicalDataset(f))
              .flatMap((f) =>
                f.rows
                  .filter((r) => r.patient_id === "PAT-1001")
                  .map((r) => ({ Extract: f.name, ...r })),
              );
            return (
              <section key={c.id} aria-label={`${c.source} patient preview`}>
                <h3>
                  {c.name} / {c.source}
                </h3>
                <DataTable
                  rows={rows}
                  pageSize={5}
                  empty={`Connect ${c.name} to see this reference.`}
                />
              </section>
            );
          })}
        </div>
      </details>
    </>
  );
}
