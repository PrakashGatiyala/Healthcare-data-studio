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
} from "lucide-react";
import { Link } from "react-router-dom";
import { useApp } from "../context/AppContext";
import DataTable, { displayValue } from "../components/DataTable";
import {
  CONNECTORS,
  formatNumber,
  formatSize,
  summarizeInspections,
} from "../services/mockService";
import type { ConnectorStatus } from "../types";

const icons = { salesforce: Cloud, siebel: Building2, sap: Database };
const statusLabels: Record<ConnectorStatus, string> = {
  disconnected: "Disconnected",
  connecting: "Connecting…",
  scanning: "Connected · Checking…",
  ready: "Connected",
  error: "Connected · Checks failed",
};

export default function Dashboard() {
  const {
    state,
    busy,
    connectConnector,
    recheckConnector,
    disconnectConnector,
    ingest,
  } = useApp();
  const inspections = state.connectors.flatMap(
    (connector) => connector.inspections,
  );
  const totals = summarizeInspections(inspections);
  const discovered = state.connectors.reduce(
    (sum, connector) =>
      sum +
      (connector.status === "disconnected" || connector.status === "connecting"
        ? 0
        : CONNECTORS.find((item) => item.id === connector.id)!.extracts.length),
    0,
  );
  const excluded = totals.corrupted + totals.unsupported;

  return (
    <>
      <div className="heading">
        <div>
          <div className="eyebrow">01 / Bronze</div>
          <h1>Data ingestion dashboard</h1>
          <p>
            Connect source systems, check their extracts and review data before
            Bronze ingestion.
          </p>
        </div>
        <span className="pill">Simulated connectors</span>
      </div>
      <div className="grid g3">
        {CONNECTORS.map(({ id, name, source, description }) => {
          const connector = state.connectors.find((item) => item.id === id)!;
          const counts = summarizeInspections(connector.inspections);
          const Icon = icons[id];
          const pending =
            connector.status === "connecting" ||
            connector.status === "scanning";
          return (
            <section
              className="card connectorcard"
              key={id}
              aria-label={`${name} connector`}
            >
              <div className="row">
                <div className="sourceicon">
                  <Icon size={22} />
                </div>
                <span className="pill">{source} feed</span>
              </div>
              <h2>{name}</h2>
              <p>{description}</p>
              <span
                className={`pill connectorstatus ${connector.status === "ready" ? (counts.corrupted + counts.unsupported ? "warn" : "ok") : connector.status === "error" ? "warn" : ""}`}
                role="status"
              >
                {pending && <LoaderCircle className="spin" size={13} />}
                {statusLabels[connector.status]}
                {connector.status === "ready"
                  ? counts.corrupted + counts.unsupported
                    ? " · Issues found"
                    : " · Checks passed"
                  : ""}
              </span>
              <p className="muted source-summary">
                {connector.status === "ready"
                  ? `${counts.valid} valid extract${counts.valid === 1 ? "" : "s"} · ${formatNumber(counts.records)} records ready`
                  : connector.status === "disconnected"
                    ? "Connect to discover and inspect synthetic extracts."
                    : pending
                      ? "Pre-ingestion checks run automatically after connection."
                      : "Extract checks failed. Recheck to retry."}
              </p>
              {connector.error && (
                <p className="connectorerror" role="alert">
                  {connector.error}
                </p>
              )}
              {connector.checkedAt && (
                <div className="muted">
                  Last checked: {new Date(connector.checkedAt).toLocaleString()}
                </div>
              )}
              <div className="actions">
                {connector.status === "disconnected" ? (
                  <button
                    className="btn"
                    aria-label={`Connect ${name}`}
                    disabled={!!busy}
                    onClick={() => connectConnector(id)}
                  >
                    <Plug size={15} />
                    Connect
                  </button>
                ) : (
                  <>
                    <button
                      className="btn secondary small"
                      aria-label={`Recheck ${name}`}
                      disabled={!!busy}
                      onClick={() => recheckConnector(id)}
                    >
                      <RefreshCw size={14} />
                      Recheck
                    </button>
                    <button
                      className="btn secondary small"
                      aria-label={`Disconnect ${name}`}
                      disabled={!!busy}
                      onClick={() => disconnectConnector(id)}
                    >
                      <Unplug size={14} />
                      Disconnect
                    </button>
                  </>
                )}
              </div>
            </section>
          );
        })}
      </div>
      <div className="notice">
        Connect → Automatic pre-ingestion checks → Review metrics and patient
        records → Ingest valid data. These are illustrative platform-to-feed
        assignments using bundled synthetic extracts; no credentials or external
        systems are used.
      </div>
      <div className="grid g4">
        {[
          ["Files checked", totals.checked, "Inspected before ingestion"],
          ["Valid files", totals.valid, "Ready for Bronze"],
          ["Corrupted files", totals.corrupted, "CSV/JSON parsing failed"],
          [
            "Unsupported formats",
            totals.unsupported,
            "Excluded from ingestion",
          ],
        ].map(([label, value, note]) => (
          <div className="card" key={label}>
            <div className="muted">{label}</div>
            <div className="metric">{formatNumber(Number(value))}</div>
            <div className="muted">{note}</div>
          </div>
        ))}
      </div>
      <section className="card sectiongap">
        <div className="row">
          <div>
            <h2>Pre-ingestion checks</h2>
            <p>
              Per-source file inspection matrix. Checked files = valid +
              corrupted + unsupported.
            </p>
          </div>
          <span className="pill">
            {formatNumber(totals.records)} records ready
          </span>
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
                <th scope="col">Connector / feed</th>
                <th scope="col">Discovered</th>
                <th scope="col">Checked</th>
                <th scope="col">Valid</th>
                <th scope="col">Corrupted</th>
                <th scope="col">Unsupported</th>
                <th scope="col">Records ready</th>
              </tr>
            </thead>
            <tbody>
              {CONNECTORS.map((definition) => {
                const connector = state.connectors.find(
                  (item) => item.id === definition.id,
                )!;
                const counts = summarizeInspections(connector.inspections);
                return (
                  <tr key={definition.id}>
                    <th scope="row">
                      {definition.name} / {definition.source}
                    </th>
                    <td>
                      {connector.status === "disconnected" ||
                      connector.status === "connecting"
                        ? 0
                        : definition.extracts.length}
                    </td>
                    <td>{counts.checked}</td>
                    <td>{counts.valid}</td>
                    <td>{counts.corrupted}</td>
                    <td>{counts.unsupported}</td>
                    <td>{formatNumber(counts.records)}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row">Total</th>
                <td>{discovered}</td>
                <td>{totals.checked}</td>
                <td>{totals.valid}</td>
                <td>{totals.corrupted}</td>
                <td>{totals.unsupported}</td>
                <td>{formatNumber(totals.records)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
        {!inspections.length && (
          <p className="empty">
            Connect a source to run its automatic pre-ingestion checks.
          </p>
        )}
      </section>
      <section className="card">
        <h2>Extract inspection report</h2>
        <p>
          Failed extracts remain visible here and are excluded from Bronze
          ingestion.
        </p>
        <DataTable
          rows={inspections.map((inspection) => {
            const connector = CONNECTORS.find(
              (item) => item.id === inspection.connectorId,
            )!;
            return {
              Connector: connector.name,
              Feed: connector.source,
              Extract: inspection.name,
              Size: formatSize(inspection.size),
              Records:
                inspection.status === "valid" ? inspection.recordCount : "—",
              Result:
                inspection.status === "valid"
                  ? "Ready"
                  : inspection.status === "corrupted"
                    ? "Corrupted"
                    : "Unsupported format",
              Detail: inspection.reason,
            };
          })}
          empty="No extracts checked yet. Connect Salesforce, Oracle Siebel or SAP to begin."
        />
      </section>
      <section aria-label="Example patient across sources">
        <div className="heading">
          <div>
            <h2>
              <UserRound size={19} />
              Example patient · PAT-1001
            </h2>
            <p>
              Raw source records for the same synthetic patient. All associated
              rows are shown, including duplicates; no matching or merging is
              performed here.
            </p>
          </div>
        </div>
        <div className="grid g3 patientpreview">
          {CONNECTORS.map(({ id, name, source }) => {
            const connector = state.connectors.find((item) => item.id === id)!;
            const records = state.files
              .filter((file) => file.connectorId === id)
              .flatMap((file) =>
                file.rows
                  .filter((row) => row.patient_id === "PAT-1001")
                  .map((row, index) => ({ row, file: file.name, index })),
              );
            return (
              <section
                className="card"
                key={id}
                aria-label={`${source} patient preview`}
              >
                <div className="row">
                  <h3>{source}</h3>
                  <span className="pill">{name}</span>
                </div>
                <div className="muted">
                  {records.length} raw records for PAT-1001
                </div>
                {records.length ? (
                  records.map(({ row, file, index }) => (
                    <details
                      className="patientrecord"
                      key={`${file}:${index}`}
                      open
                    >
                      <summary>
                        Record {index + 1} · {file}
                      </summary>
                      <dl>
                        {Object.entries(row).map(([field, value]) => (
                          <div key={field}>
                            <dt>{field}</dt>
                            <dd>{displayValue(value)}</dd>
                          </div>
                        ))}
                      </dl>
                    </details>
                  ))
                ) : (
                  <p className="empty">
                    {connector.status === "disconnected"
                      ? `Connect ${name} to preview this patient's ${source} records.`
                      : connector.status === "error"
                        ? "Recheck this source to load the patient preview."
                        : connector.status === "ready"
                          ? "No records for this patient in the valid extracts."
                          : "Waiting for automatic checks to complete…"}
                  </p>
                )}
              </section>
            );
          })}
        </div>
      </section>
      <section className="card sectiongap">
        <div className="row">
          <div>
            <h2>Bronze ingestion</h2>
            <p>
              {formatNumber(totals.records)} records from {totals.valid} valid
              extracts are {state.bronze ? "ingested" : "ready for ingestion"}.
            </p>
            <div className="muted">
              {excluded
                ? `${excluded} failed extract${excluded === 1 ? " is" : "s are"} excluded. `
                : ""}
              Connecting every source is optional. Source changes clear
              downstream results.
            </div>
          </div>
          <span className={`pill ${state.bronze ? "ok" : "warn"}`}>
            {state.bronze ? "Ingested" : "Awaiting ingestion"}
          </span>
        </div>
        <div className="actions">
          <button
            className="btn"
            disabled={!!busy || !state.files.length || state.bronze}
            onClick={ingest}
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
    </>
  );
}
