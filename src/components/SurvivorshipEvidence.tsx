import { useState } from "react";
import type {
  MasterRecord,
  PatientAttribute,
  ProcessingResult,
} from "../types";
import DataTable from "./DataTable";
import { sourceName } from "./MatchingEvidence";
export default function SurvivorshipEvidence({
  result,
  patient,
}: {
  result: ProcessingResult;
  patient: MasterRecord;
}) {
  const [field, setField] = useState<PatientAttribute>("email");
  const decisions = result.survivorship.filter(
    (s) => s.masterId === patient.id,
  );
  const selected = decisions.find((s) => s.field === field);
  return (
    <div className="survivorship-evidence">
      <label className="field-picker">
        Explain this patient detail
        <select
          value={field}
          onChange={(e) => setField(e.target.value as PatientAttribute)}
        >
          {decisions.map((s) => (
            <option key={s.field} value={s.field}>
              {s.field.replaceAll("_", " ")}
            </option>
          ))}
        </select>
      </label>
      {selected && (
        <>
          <div className="survivor-explanation">
            <span className="pill ok">
              {selected.method === "newest"
                ? "Newest comparable update"
                : selected.method === "absent"
                  ? "Not supplied"
                  : "Source preference"}
            </span>
            <h4>{selected.value || "No valid supplied value"}</h4>
            <p>{selected.reason}</p>
          </div>
          <div
            className="tablewrap"
            role="region"
            aria-label="Competing patient values and source update times"
            tabIndex={0}
          >
            <table>
              <thead>
                <tr>
                  {[
                    "Source",
                    "File / source record",
                    "Valid supplied value",
                    "Field updated at (UTC)",
                    "Decision",
                  ].map((h) => (
                    <th scope="col" key={h}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {selected.candidates.map((c) => (
                  <tr
                    key={c.rowId}
                    className={c.selected ? "survivor-selected" : ""}
                  >
                    <td>{sourceName(c.source)}</td>
                    <td>
                      {c.extract}
                      <small>{c.sourceRecordId}</small>
                    </td>
                    <td>{c.value}</td>
                    <td>{c.updatedAt || "Unavailable / unreliable"}</td>
                    <td>
                      {c.selected
                        ? "✓ Selected"
                        : "Retained as supporting evidence"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      <details className="compact-details">
        <summary>All selected patient details and their explanations</summary>
        <DataTable
          rows={decisions.map((s) => ({
            Detail: s.field.replaceAll("_", " "),
            Selected: s.value,
            Source: sourceName(
              s.candidates.find((c) => c.selected)?.source || "Not supplied",
            ),
            Reason: s.reason,
          }))}
        />
      </details>
    </div>
  );
}
