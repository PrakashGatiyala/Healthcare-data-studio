import { useState } from "react";
import type { DataRow } from "../types";

export function displayValue(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

export default function DataTable({
  rows,
  columns,
  empty = "No records to display.",
  pageSize = 10,
}: {
  rows: DataRow[];
  columns?: string[];
  empty?: string;
  pageSize?: number;
}) {
  const [page, setPage] = useState(0);
  const keys = columns || [...new Set(rows.flatMap((row) => Object.keys(row)))];
  const pages = Math.max(1, Math.ceil(rows.length / pageSize));
  const current = Math.min(page, pages - 1);
  if (!rows.length) return <p className="empty">{empty}</p>;
  return (
    <>
      <div
        className="tablewrap"
        role="region"
        aria-label="Data records"
        tabIndex={0}
      >
        <table>
          <thead>
            <tr>
              {keys.map((key) => (
                <th key={key} scope="col">
                  {key.replaceAll("_", " ")}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows
              .slice(current * pageSize, (current + 1) * pageSize)
              .map((row, index) => (
                <tr key={index}>
                  {keys.map((key) => (
                    <td key={key} title={displayValue(row[key])}>
                      {displayValue(row[key])}
                    </td>
                  ))}
                </tr>
              ))}
          </tbody>
        </table>
      </div>
      <div className="row pagination">
        <span className="muted">
          Showing {current * pageSize + 1}–
          {Math.min((current + 1) * pageSize, rows.length)} of {rows.length}{" "}
          records
        </span>
        {pages > 1 && (
          <div className="inlineactions">
            <button
              className="btn secondary small"
              disabled={!current}
              onClick={() => setPage(current - 1)}
            >
              Previous
            </button>
            <span className="muted">
              {current + 1} / {pages}
            </span>
            <button
              className="btn secondary small"
              disabled={current >= pages - 1}
              onClick={() => setPage(current + 1)}
            >
              Next
            </button>
          </div>
        )}
      </div>
    </>
  );
}
