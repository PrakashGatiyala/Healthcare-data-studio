import {
  CheckCircle2,
  CircleHelp,
  Network,
  Search,
  ShieldCheck,
  AlertTriangle,
  LoaderCircle,
} from "lucide-react";
import GraphPreview from "./GraphPreview";
import type { AnswerTrace, AgentGuardrail, AgentTraceStage } from "../domain";
const stageLabels: Record<AgentTraceStage["status"], string> = {
  completed: "Completed",
  "no-match": "No match",
  limited: "Limited",
  blocked: "Stopped",
};
const guardLabels: Record<AgentGuardrail["status"], string> = {
  passed: "Passed",
  blocked: "Stopped",
  clarification: "Clarify",
  "not-required": "Not reached / needed",
};
export default function AgentAnswerTrace({
  trace,
  activeStage = 3,
  revealFacts = true,
}: {
  trace: AnswerTrace;
  activeStage?: number;
  revealFacts?: boolean;
}) {
  const previewNodes = trace.graph.nodes.filter(
    (n) => n.kind !== "evidence" && !n.id.startsWith("filter:"),
  );
  const previewIds = new Set(previewNodes.map((n) => n.id));
  const visibleGraph = revealFacts
    ? trace.graph
    : {
        ...trace.graph,
        facts: [],
        nodes: previewNodes,
        edges: trace.graph.edges.filter(
          (e) => previewIds.has(e.from) && previewIds.has(e.to),
        ),
      };
  const icons = { ontology: Network, rag: Search, synthesis: ShieldCheck };
  return (
    <section className="answer-trace" aria-label="How this answer was produced">
      <h3>How this answer was produced</h3>
      <p className="trace-evidence-note">
        Timed demo playback of recorded local processing · LLM generation is
        simulated.
      </p>
      <ol className="agent-trace-stages">
        {trace.stages.map((stage, index) => {
          const Icon = icons[stage.id];
          const complete = index < activeStage;
          const current = index === activeStage;
          const state = complete
            ? stage.status
            : current
              ? "running"
              : "waiting";
          return (
            <li key={stage.id}>
              <details
                className={`agent-trace-stage stage-${state}`}
                key={`${stage.id}-${complete}`}
              >
                <summary
                  aria-disabled={!complete}
                  tabIndex={complete ? 0 : -1}
                  onClick={(event) => {
                    if (!complete) event.preventDefault();
                  }}
                  onKeyDown={(event) => {
                    if (
                      !complete &&
                      (event.key === "Enter" || event.key === " ")
                    )
                      event.preventDefault();
                  }}
                >
                  <span className="trace-step-number">{index + 1}</span>
                  <span className="trace-step-heading">
                    <b>
                      {current ? (
                        <LoaderCircle size={14} className="spin" />
                      ) : (
                        <Icon size={14} />
                      )}
                      {stage.label}
                    </b>
                    <small>
                      {complete
                        ? stage.summary
                        : current
                          ? "Playing back this processing step…"
                          : "Waiting for the previous step."}
                    </small>
                  </span>
                  <span className="trace-stage-status">
                    {complete
                      ? stageLabels[stage.status]
                      : current
                        ? "Processing"
                        : "Waiting"}
                  </span>
                </summary>
                {complete && (
                  <div className="trace-stage-content">
                    {stage.id === "ontology" && (
                      <>
                        <p>
                          <b>Ontology version:</b> {trace.ontologyVersion}
                        </p>
                        <p>
                          Concepts are resolved from healthcare names and
                          synonyms. Graph RAG follows typed relationships with a
                          bounded traversal budget.
                        </p>
                        {trace.ontologyEntries.length ? (
                          trace.ontologyEntries.map((entry) => (
                            <div className="trace-concept" key={entry.id}>
                              <b>{entry.label}</b>
                              <small>
                                {entry.id} ·{" "}
                                {entry.matchedDirectly
                                  ? "Matched concept"
                                  : "Related concept"}
                              </small>
                              <small>
                                Known terms:{" "}
                                {entry.synonyms.join(", ") || entry.label}
                              </small>
                              <p>{entry.description}</p>
                              <small>Represents: {entry.grain}</small>
                              <small>
                                Business rules:{" "}
                                {entry.ruleIds.join(", ") || "None linked"}
                              </small>
                            </div>
                          ))
                        ) : (
                          <p className="trace-empty">
                            No ontology concept matched this question. Keyword
                            retrieval was attempted independently.
                          </p>
                        )}
                        {!!trace.relationships.length && (
                          <details className="trace-related">
                            <summary
                              aria-disabled={!complete}
                              tabIndex={complete ? 0 : -1}
                              onClick={(event) => {
                                if (!complete) event.preventDefault();
                              }}
                              onKeyDown={(event) => {
                                if (
                                  !complete &&
                                  (event.key === "Enter" || event.key === " ")
                                )
                                  event.preventDefault();
                              }}
                            >
                              Relationships followed ·{" "}
                              {trace.relationships.length}
                            </summary>
                            <ul>
                              {trace.relationships.map((edge, i) => (
                                <li key={i}>
                                  {edge.from} → {edge.to}
                                  <small>
                                    {edge.label} · {edge.cardinality}
                                  </small>
                                </li>
                              ))}
                            </ul>
                          </details>
                        )}
                      </>
                    )}
                    {stage.id === "rag" && (
                      <>
                        <p>
                          <b>Retrieval query:</b> {trace.retrievalQuery}
                        </p>
                        <p>
                          Actual local keyword ranking, boosted by ontology
                          concepts and related concepts. Up to five relevant
                          entries are returned. No vector database or external
                          search is used.
                        </p>
                        {trace.retrieval.length ? (
                          trace.retrieval.map((hit, i) => (
                            <div className="retrieval-hit" key={hit.id}>
                              <b>
                                {i + 1}. {hit.title}
                              </b>
                              <small>
                                {hit.id} · {hit.version} · relevance {hit.score}
                              </small>
                              <p>{hit.text}</p>
                              <small>Source: {hit.source}</small>
                            </div>
                          ))
                        ) : (
                          <p className="trace-empty">
                            No supporting context retrieved. The agent will
                            clarify or decline rather than invent an answer.
                          </p>
                        )}
                      </>
                    )}
                    {stage.id === "synthesis" && (
                      <>
                        <div className="trace-simulation">
                          <b>Simulated LLM synthesis</b>
                          <p>{trace.synthesis.outcome}</p>
                        </div>
                        <p>
                          <b>Response inputs:</b>{" "}
                          {trace.synthesis.usedContext
                            ? "Retrieved knowledge passages"
                            : trace.synthesis.usedTool
                              ? "Calculated aggregates and shared business definitions"
                              : "Local clarification / response policy"}
                          . Patient identities and private token mappings are
                          excluded.
                        </p>
                        <p>
                          <b>Tool:</b> {trace.tool || "Not run"}
                        </p>
                        {trace.tool && (
                          <>
                            <p>
                              <b>Tool parameters</b>
                            </p>
                            <pre>
                              {JSON.stringify(trace.parameters, null, 2)}
                            </pre>
                            <p>
                              <b>Business view / preview snapshots:</b>{" "}
                              {trace.productSnapshots
                                .filter(Boolean)
                                .join(", ") || "No product snapshot"}
                            </p>
                          </>
                        )}
                        <h4>Guardrail outcomes</h4>
                        <ul className="trace-guardrails">
                          {trace.guardrails.map((check) => (
                            <li
                              key={check.id}
                              className={`guard-${check.status}`}
                            >
                              <div>
                                {check.status === "passed" ? (
                                  <CheckCircle2 size={14} />
                                ) : check.status === "blocked" ? (
                                  <AlertTriangle size={14} />
                                ) : (
                                  <CircleHelp size={14} />
                                )}
                                <b>{check.label}</b>
                                <span>{guardLabels[check.status]}</span>
                              </div>
                              <p>{check.detail}</p>
                            </li>
                          ))}
                        </ul>
                        <p className="trace-evidence-note">
                          These are the local demo’s enforced checks, not a
                          production authorization or LLM-safety certification.
                        </p>
                      </>
                    )}
                  </div>
                )}
              </details>
              {complete && stage.id === "rag" && (
                <GraphPreview graph={visibleGraph} />
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
