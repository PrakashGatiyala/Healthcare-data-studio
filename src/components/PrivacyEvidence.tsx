import { useApp } from "../context/AppContext";
import DataTable from "./DataTable";
export default function PrivacyEvidence() {
  const { state } = useApp();
  const result = state.privacy;
  if (!result)
    return (
      <p className="empty">
        Build Gold candidates to execute privacy processing. No transformations
        have run yet.
      </p>
    );
  const reference = result.inputSnapshots.find((row) =>
    row.patientIds.includes("PAT-1001"),
  );
  const mapping = result.tokenMappings.find(
    (row) => row.masterId === reference?.id,
  );
  const intermediate = result.intermediate.find(
    (row) => row.masterId === reference?.id,
  );
  const output = result.records.find(
    (row) => row.patient_token === mapping?.token,
  );
  return (
    <>
      <p className="notice">
        Internal evidence only. Original identifiers and token mappings are
        excluded from published products and agent retrieval. Privacy is a
        demonstration policy, not certification.
      </p>
      {result.stages.map((stage) => (
        <details
          className="evidence-panel"
          key={stage.id}
          open={stage.id === "identify"}
          aria-label={`${stage.title} evidence`}
        >
          <summary>
            {stage.title}
            <span>
              {stage.status} · {stage.inputCount} → {stage.outputCount}
            </span>
          </summary>
          <div className="evidence-body">
            {stage.id === "identify" && (
              <>
                <p>
                  Inspect every populated scalar, including nested claims,
                  events, aliases and provenance.
                </p>
                <DataTable
                  rows={result.findings
                    .filter((f) => f.masterId === reference?.id)
                    .map((f) => ({
                      Path: f.path,
                      Value: f.value,
                      Classification: f.classification,
                      Treatment: f.action,
                      Reason: f.reason,
                    }))}
                />
                <details>
                  <summary>
                    Batch classifications · {result.findings.length} occurrences
                  </summary>
                  <DataTable rows={result.findings.map((f) => ({ ...f }))} />
                </details>
              </>
            )}
            {stage.id === "deidentify" && (
              <>
                <div className="snapshotgrid grid g2">
                  <div>
                    <h3>Sarah: published Silver input</h3>
                    <pre className="jsonpreview">
                      {reference
                        ? JSON.stringify(reference, null, 2)
                        : "Sarah is absent from this snapshot."}
                    </pre>
                  </div>
                  <div>
                    <h3>Allowlisted person intermediate</h3>
                    <pre className="jsonpreview">
                      {JSON.stringify(intermediate?.record || null, null, 2)}
                    </pre>
                  </div>
                </div>
                <DataTable
                  rows={result.transformations
                    .filter((f) => f.masterId === reference?.id)
                    .map((f) => ({
                      Path: f.path,
                      Before: f.value,
                      After: f.after,
                      Treatment: f.action,
                      Reason: f.reason,
                    }))}
                />
              </>
            )}
            {stage.id === "tokenize" && (
              <>
                <h3>Sarah’s private person-token mapping</h3>
                <pre className="jsonpreview">
                  {JSON.stringify(mapping || null, null, 2)}
                </pre>
                <h3>Person projection used to build domain products</h3>
                <pre className="jsonpreview">
                  {JSON.stringify(output || null, null, 2)}
                </pre>
                <p>
                  Member and claim tokens are separately generated at their own
                  grains. Tokens are sequential and have no persistent vault.
                </p>
                <details>
                  <summary>All private person mappings</summary>
                  <DataTable
                    rows={result.tokenMappings.map((m) => ({ ...m }))}
                  />
                </details>
              </>
            )}
          </div>
        </details>
      ))}
      <h3>Domain product transformations</h3>
      <p>
        These additional findings inspect the actual Member, Coverage, Claim,
        ClaimLine and Adjudication projections. Original keys stay in this
        internal evidence view.
      </p>
      <DataTable
        rows={(state.products?.privacyEvidence || []).map((f) => ({
          Product: f.product,
          Entity: f.entity,
          Record: f.record,
          Field: f.field,
          Classification: f.classification,
          Treatment: f.treatment,
          Target: f.target || "Excluded",
          Before: f.before,
          After: f.after,
          Rule: f.reason,
        }))}
      />
      {reference &&
        state.products &&
        (() => {
          const member = state.domain?.tables.Member.find(
            (row) => row.person_id === reference.id,
          );
          const token = state.products.privacyEvidence?.find(
            (f) =>
              f.entity === "Member" &&
              f.field === "member_id" &&
              f.before === member?.member_id,
          )?.after;
          const output = state.products.member360.rows.find(
            (row) => "member_token" in row && row.member_token === token,
          );
          return (
            <>
              <h3>Sarah’s actual Member 360 candidate</h3>
              <pre className="jsonpreview" aria-label="Sarah Member 360 record">
                {JSON.stringify(output || null, null, 2)}
              </pre>
              <h3>Related Claims 360 records</h3>
              <DataTable
                rows={state.products.claims360.rows
                  .filter(
                    (row) =>
                      "member_token" in row && row.member_token === token,
                  )
                  .map((row) => ({ ...row }))}
              />
            </>
          );
        })()}
      <h3>Privacy validation</h3>
      <DataTable rows={result.validations.map((c) => ({ ...c }))} />
    </>
  );
}
