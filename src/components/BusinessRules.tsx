import { BookOpen, CheckCircle2, Clock3, AlertTriangle } from "lucide-react";
import { useApp } from "../context/AppContext";
import { RULES, VERSIONS } from "../model/registry";
import type { Layer, RuleDefinition } from "../domain";
import { summarizeInspections } from "../services/mockService";
import SurvivorshipRules from "./SurvivorshipRules";
export default function BusinessRules({ layer }: { layer: Layer }) {
  const { state } = useApp();
  function measured(rule: RuleDefinition) {
    if (rule.id === "ING-001") {
      const completed = state.connectors.some((c) => c.checkedAt);
      const totals = summarizeInspections(
        state.connectors.flatMap((c) => c.inspections),
      );
      return completed
        ? {
            checked: totals.checked,
            issues: totals.corrupted + totals.unsupported,
            text: `${totals.valid} usable files containing ${totals.records} healthcare records; ${totals.corrupted + totals.unsupported} files set aside.`,
          }
        : null;
    }
    if (rule.id === "RAG-001") {
      const answers = state.chat.filter((c) => c.answer.trace);
      return answers.length
        ? {
            checked: answers.length,
            issues: 0,
            text: `${answers.length} answers include a recorded evidence trace.`,
          }
        : null;
    }
    const run = state.domain?.ruleExecutions.find((e) => e.ruleId === rule.id);
    if (run) {
      const p = state.processing!;
      const text =
        rule.id === "ID-002"
          ? `${p.reviews.length} patient associations reviewed; ${p.reviews.filter((r) => !r.decision).length} awaiting a decision.`
          : rule.id === "ID-001"
            ? `${p.matches.filter((m) => m.rowIds.length > 1).length} verified patient groups contain multiple accepted healthcare records. Source patient identifiers remain traceable.`
            : rule.id === "REF-001"
              ? `${state.domain!.tables.Member.length} member enrollments, ${state.domain!.tables.Provider.length} providers and ${state.domain!.tables.ClaimLine.length} billed services accepted; ${run.issues} association or acceptance exceptions recorded.`
              : rule.id === "REF-002"
                ? `${state.domain!.tables.Coverage.length} recorded coverage periods retained; ${run.issues} coverage-date exceptions recorded without inferring claim decisions.`
                : rule.id === "SUR-001"
                  ? `${p.records.length} patient golden records; ${p.survivorship.filter((s) => s.method === "newest").length} details selected by newest comparable update; ${p.survivorship.filter((s) => s.method === "source-priority" && !!s.value).length} by source preference.`
                  : rule.id === "DUP-001"
                    ? `${p.duplicateCount} repeated submissions excluded; distinct healthcare activity retained.`
                    : rule.id === "DQ-001"
                      ? `${p.quarantine.length} invalid clinical records set aside; ${p.issues.filter((i) => i.severity === "warning").length} optional-detail warnings recorded.`
                      : rule.id === "CAN-001"
                        ? `${p.inputCount} patient and healthcare records aligned; ${p.demographicContributions.length} accepted enrollment records available for verified patient details.`
                        : rule.id === "PUB-001"
                          ? `${p.records.length} patient golden records; ${p.validations.filter((v) => v.status === "blocked").length} blocking checks.`
                          : run.disposition;
      return { ...run, text };
    }
    if (!state.products) return null;
    const checks = [state.products.member360, state.products.claims360]
      .flatMap((p) => p.checks)
      .filter((c) => c.id === rule.id);
    return checks.length
      ? {
          checked: checks.reduce((n, c) => n + c.checked, 0),
          issues: checks.reduce((n, c) => n + c.issues, 0),
          text: checks.map((c) => c.detail).join(" "),
        }
      : null;
  }
  return (
    <>
      <div className="business-rules-intro">
        <span className="eyebrow">Business decisions & outcomes</span>
        <h2>What must be true before we trust the result?</h2>
        <p>
          Read the business rule, inspect the actual result, and open supporting
          detail when needed. Results appear only after the relevant processing
          runs.
        </p>
      </div>
      {(layer === "silver" || layer === "architecture") && (
        <SurvivorshipRules />
      )}
      <div className="business-rules-grid">
        {RULES.filter(
          (r) =>
            layer === "architecture" ||
            r.layer === layer ||
            (layer === "gold" && r.id === "REF-001"),
        ).map((rule) => {
          const result = measured(rule);
          const Icon = !result
            ? Clock3
            : result.issues
              ? AlertTriangle
              : CheckCircle2;
          return (
            <article className="business-rule-card" key={rule.id}>
              <div className="row">
                <span className="pill">
                  <BookOpen size={13} />
                  {rule.id}
                  {layer === "architecture"
                    ? ` · ${rule.layer === "architecture" ? "Agent" : rule.layer}`
                    : ""}
                </span>
                <span
                  className={`pill ${!result ? "" : result.issues ? "warn" : "ok"}`}
                >
                  <Icon size={13} />
                  {!result
                    ? "Not evaluated"
                    : result.issues
                      ? "Review outcomes"
                      : "Evaluated"}
                </span>
              </div>
              <h3>{rule.businessQuestion}</h3>
              <p>{rule.businessRule}</p>
              <div className="business-outcome">
                <small>Expected business outcome</small>
                <p>{rule.businessOutcome}</p>
              </div>
              <div className="business-result">
                <small>Measured result</small>
                <p>
                  {result?.text ||
                    "Run the relevant processing to see the actual result."}
                </p>
                {result && (
                  <small>
                    {result.checked} considered · {result.issues} exceptions or
                    decisions
                  </small>
                )}
              </div>
              <details className="compact-details">
                <summary>Supporting rule definition</summary>
                <p>{rule.description}</p>
                <dl>
                  <dt>Version</dt>
                  <dd>{rule.version}</dd>
                  <dt>Inputs</dt>
                  <dd>{rule.inputs}</dd>
                  <dt>Implementation</dt>
                  <dd>
                    <code>{rule.handler}</code>
                  </dd>
                </dl>
              </details>
            </article>
          );
        })}
      </div>
      <p className="muted">
        {VERSIONS.rules} · Business rules, evidence and agent definitions share
        the same catalog.
      </p>
    </>
  );
}
