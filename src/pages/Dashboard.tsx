import { useState } from "react";
import {
  ArrowRight,
  Eye,
  FileJson,
  FileSpreadsheet,
  Pill,
  Stethoscope,
  Trash2,
  Upload,
} from "lucide-react";
import { Link } from "react-router-dom";
import { useApp } from "../context/AppContext";
import DataTable from "../components/DataTable";
import { formatNumber, formatSize } from "../services/mockService";
import type { Source } from "../types";

const sources = [
  {
    type: "EHR" as Source,
    icon: Stethoscope,
    description: "Patient, provider and encounter records",
  },
  {
    type: "Claims" as Source,
    icon: FileSpreadsheet,
    description: "Medical claims and practice attribution",
  },
  {
    type: "Pharmacy" as Source,
    icon: Pill,
    description: "Medication dispense history",
  },
];

export default function Dashboard() {
  const { state, busy, loadSamples, upload, removeFile, ingest } = useApp();
  const [previewId, setPreviewId] = useState<string | null>(null);
  const total = state.files.reduce((sum, file) => sum + file.rows.length, 0);
  const preview = state.files.find((file) => file.id === previewId);
  return (
    <>
      <div className="heading">
        <div>
          <div className="eyebrow">01 / Bronze</div>
          <h1>Data ingestion dashboard</h1>
          <p>
            Upload synthetic EHR, claims and pharmacy feeds into the raw data
            layer.
          </p>
        </div>
        <button
          className="btn secondary"
          disabled={!!busy}
          onClick={loadSamples}
        >
          Load sample data
        </button>
      </div>
      <div className="grid g3">
        {sources.map(({ type, description, icon: Icon }) => {
          const files = state.files.filter((file) => file.source === type);
          return (
            <section className="card" key={type}>
              <div className="sourceicon">
                <Icon size={21} />
              </div>
              <h2>{type} data</h2>
              <p>{description}</p>
              <label className={`drop ${busy ? "disabled" : ""}`}>
                <span>
                  <Upload size={16} /> Choose synthetic files
                </span>
                <span className="muted">
                  CSV or JSON · Up to 20 MB per file
                </span>
                <input
                  type="file"
                  multiple
                  accept=".csv,.json"
                  aria-label={`Upload ${type} files`}
                  disabled={!!busy}
                  onChange={(event) => {
                    const selected = Array.from(event.target.files || []);
                    event.target.value = "";
                    if (selected.length) void upload(type, selected);
                  }}
                />
              </label>
              <div className="row source-summary">
                <span className="muted">
                  {files.length} {files.length === 1 ? "file" : "files"} ·{" "}
                  {formatNumber(
                    files.reduce((sum, file) => sum + file.rows.length, 0),
                  )}{" "}
                  records
                </span>
                <span
                  className={`pill ${files.length && state.bronze ? "ok" : ""}`}
                >
                  {files.length
                    ? state.bronze
                      ? "Ingested"
                      : "Ready"
                    : "No files"}
                </span>
              </div>
            </section>
          );
        })}
      </div>
      <div className="grid g3 sectiongap">
        <div className="card">
          <div className="muted">Files selected</div>
          <div className="metric">{state.files.length}</div>
          <div className="muted">Independent source uploads</div>
        </div>
        <div className="card">
          <div className="muted">Source records</div>
          <div className="metric">{formatNumber(total)}</div>
          <div className="muted">Calculated from parsed file contents</div>
        </div>
        <div className="card">
          <div className="muted">Bronze status</div>
          <div className="metric">
            {state.bronze
              ? "Ingested"
              : busy === "Ingesting into Bronze"
                ? "Ingesting…"
                : "Pending"}
          </div>
          <div className="muted">
            {formatSize(state.files.reduce((sum, file) => sum + file.size, 0))}{" "}
            selected
          </div>
        </div>
      </div>
      <section className="card sectiongap">
        <div className="row">
          <h2>Source manifest</h2>
          <span className={`pill ${state.bronze ? "ok" : ""}`}>
            {state.bronze ? "Ingested in demo" : "Awaiting ingestion"}
          </span>
        </div>
        {state.files.length ? (
          <div className="tablewrap">
            <table>
              <thead>
                <tr>
                  <th>File</th>
                  <th>Source</th>
                  <th>Records</th>
                  <th>Size</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {state.files.map((file) => (
                  <tr key={file.id}>
                    <td>
                      <span className="filename">
                        <FileJson size={15} />
                        {file.name}
                      </span>
                    </td>
                    <td>{file.source}</td>
                    <td>{formatNumber(file.rows.length)}</td>
                    <td>{formatSize(file.size)}</td>
                    <td>
                      <span className={`pill ${state.bronze ? "ok" : ""}`}>
                        {state.bronze ? "Ingested" : "Ready"}
                      </span>
                    </td>
                    <td>
                      <div className="inlineactions">
                        <button
                          className="btn secondary small"
                          onClick={() =>
                            setPreviewId(previewId === file.id ? null : file.id)
                          }
                          aria-expanded={previewId === file.id}
                        >
                          <Eye size={14} />
                          Preview
                        </button>
                        <button
                          className="iconbtn dangertext"
                          aria-label={`Remove ${file.name}`}
                          disabled={!!busy}
                          onClick={() => removeFile(file.id)}
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="empty">
            Choose files or load the synthetic demo dataset.
          </p>
        )}
        <div className="actions">
          <button
            className="btn"
            disabled={!!busy || !state.files.length || state.bronze}
            onClick={ingest}
          >
            Ingest into Bronze
          </button>
          {state.bronze && (
            <Link className="btn secondary" to="/silver">
              Continue to Silver <ArrowRight size={15} />
            </Link>
          )}
        </div>
      </section>
      {preview && (
        <section className="card" aria-label="Source data preview">
          <div className="row">
            <div>
              <h2>Data preview · {preview.source}</h2>
              <p>{preview.name} · Raw parsed source records</p>
            </div>
            <button
              className="btn secondary small"
              onClick={() => setPreviewId(null)}
            >
              Close preview
            </button>
          </div>
          <DataTable key={preview.id} rows={preview.rows} />
        </section>
      )}
      <div className="notice">
        Browser-only POC: files are read locally for actual record counts and
        previews. Use synthetic data only. Uploading or removing files clears
        downstream processing and publication.
      </div>
    </>
  );
}
