import { ArrowRight } from "lucide-react";
import type { AttributeOrigin, ProcessingResult, ReviewCase } from "../types";
import DataTable from "./DataTable";
export const sourceName = (source: string) =>
  source === "Membership" ? "Member" : source;
export function originLabel(origin?: AttributeOrigin) {
  return origin
    ? `${sourceName(origin.source)} · ${origin.extract} · ${origin.sourceRecordId}`
    : "No supplied source value";
}
export default function MatchingEvidence({
  review,
  result,
}: {
  review: ReviewCase;
  result: ProcessingResult;
}) {
  const profiles = [review.leftId, review.rightId].map((id) =>
    result.baseRecords.find((r) => r.id === id),
  );
  return (
    <div className="matching-evidence">
      <div
        className="identity-flow"
        aria-label="Cross-source identity decisions"
      >
        {[
          "Source patient identifiers",
          "Verified associations",
          "Compare patient details",
          "Steward review",
          "Patient golden record",
        ].map((s, i) => (
          <span key={s}>
            {s}
            {i < 4 && <ArrowRight size={14} />}
          </span>
        ))}
      </div>
      <p>
        Verified enterprise associations link EHR, Claims and Pharmacy records
        only when supplied birth dates do not conflict. Equal patient-ID text
        from unrelated systems is insufficient. Member details contribute
        through a unique verified association.
      </p>
      <div className="comparison-profiles">
        {profiles.map((profile, i) => (
          <div key={i}>
            <small>
              {i === 0
                ? "Established patient profile"
                : "Candidate patient profile"}
            </small>
            <h4>{profile?.name || "Unnamed patient"}</h4>
            <b>{profile?.patientId}</b>
            <p>
              {[
                ...new Set([
                  ...(profile?.sources || []).map(sourceName),
                  ...Object.values(profile?.attributeOrigins || {}).map((o) =>
                    sourceName(o!.source),
                  ),
                ]),
              ].join(" · ")}
            </p>
            <small>Each value below names its actual source and file.</small>
          </div>
        ))}
      </div>
      <div
        className="tablewrap"
        role="region"
        aria-label="Source-attributed matching attributes"
        tabIndex={0}
      >
        <table className="matching-comparison">
          <thead>
            <tr>
              <th scope="col">Patient attribute</th>
              <th scope="col">
                {review.leftName || "Established patient"}
                <small>{profiles[0]?.patientId}</small>
              </th>
              <th scope="col">
                {review.rightName || "Candidate patient"}
                <small>{profiles[1]?.patientId}</small>
              </th>
              <th scope="col">Weight</th>
              <th scope="col">Contribution</th>
              <th scope="col">Evidence</th>
            </tr>
          </thead>
          <tbody>
            {review.model?.features.map((f) => (
              <tr
                key={f.field}
                className={
                  !f.available
                    ? "unavailable-feature"
                    : f.result === "Agreement"
                      ? "matching-agreement"
                      : ""
                }
              >
                <th scope="row">{f.field}</th>
                <td>
                  <b>{f.left}</b>
                  <small>{originLabel(f.leftOrigin)}</small>
                </td>
                <td>
                  <b>{f.right}</b>
                  <small>{originLabel(f.rightOrigin)}</small>
                </td>
                <td>{f.weight}%</td>
                <td>
                  {f.contribution.toFixed(1)} / {f.weight}
                </td>
                <td>{f.result}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="matching-score">
        <b>{review.model?.score}/100 · Simulated evidence score</b>
        <p>
          Sum of weight × similarity. First and last names use normalized edit
          similarity; other attributes use exact normalized agreement.
          Unavailable values contribute zero, separately from disagreement.
        </p>
        <p>
          <strong>Decision rule:</strong> 60–84.9 enters stewardship review; 85+
          recommends stronger verification. A conflicting birth date requires
          manual verification. Different identities never merge without
          approval.
        </p>
      </div>
      <details className="compact-details">
        <summary>Additional identifier and demographic evidence</summary>
        <DataTable
          rows={review.evidence.map((e) => ({
            Attribute: e.field,
            [`Established profile · ${review.leftName} · ${profiles[0]?.patientId}`]:
              e.left,
            [`Candidate profile · ${review.rightName} · ${profiles[1]?.patientId}`]:
              e.right,
            Evidence: e.result,
          }))}
        />
      </details>
    </div>
  );
}
