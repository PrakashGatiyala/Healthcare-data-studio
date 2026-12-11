import { useEffect } from "react";
import { GitBranch } from "lucide-react";
import { Link } from "react-router-dom";
import type { ChatMessage } from "../types";
import AgentAnswerTrace from "./AgentAnswerTrace";
import DataTable from "./DataTable";
import { useReplyPresentation } from "./useReplyPresentation";
export default function AgentReply({
  message,
  disabled,
  reducedMotion,
  onFollowUp,
  onSkip,
  onClose,
  onAdvance,
}: {
  message: ChatMessage;
  disabled: boolean;
  reducedMotion: boolean;
  onFollowUp: (question: string) => void;
  onSkip: (id: string) => void;
  onClose: () => void;
  onAdvance: () => void;
}) {
  const presentation = useReplyPresentation(message, reducedMotion);
  useEffect(() => {
    onAdvance();
  }, [
    presentation.activeStage,
    presentation.visibleCharacters,
    presentation.complete,
    onAdvance,
  ]);
  return (
    <article className="exchange">
      <div className="bubble">
        <span className="sr-only">You: </span>
        {message.question}
      </div>
      <div className="answer" aria-busy={!presentation.complete}>
        {message.answer.trace && (
          <AgentAnswerTrace
            trace={message.answer.trace}
            activeStage={presentation.activeStage}
            revealFacts={presentation.complete}
          />
        )}
        {!presentation.complete && (
          <div className="reply-playback-controls">
            <span role="status">
              {presentation.revealStarted
                ? "Generating response…"
                : `${["Ontology", "RAG context", "LLM synthesis"][presentation.activeStage]} · demo playback`}
            </span>
            <button
              className="textbtn"
              type="button"
              onClick={() => onSkip(message.id)}
            >
              Skip animation
            </button>
          </div>
        )}
        {presentation.revealStarted && (
          <div
            className={`agent-response ${!presentation.complete ? "is-typing" : "is-complete"}`}
          >
            <span
              className={`pill ${message.answer.provenance === "projected" || message.answer.publicationRequired ? "warn" : ""}`}
            >
              {message.answer.publicationRequired
                ? "Publication required"
                : message.answer.provenance === "projected"
                  ? "What-if projection"
                  : message.answer.provenance === "published"
                    ? "Calculated · Published Gold"
                    : message.answer.kind === "clarification"
                      ? "Clarification needed"
                      : message.answer.kind === "blocked"
                        ? "Aggregate access only"
                        : "Local workflow help"}
            </span>
            <p className="answer-text" aria-hidden={!presentation.complete}>
              {Array.from(message.answer.text)
                .slice(0, presentation.visibleCharacters)
                .join("")}
              {!presentation.complete && (
                <span className="typing-cursor" aria-hidden="true">
                  ▍
                </span>
              )}
            </p>
            {presentation.complete && (
              <>
                {message.answer.publicationRequired && (
                  <Link
                    className="textbtn publication-link"
                    to="/gold"
                    onClick={onClose}
                  >
                    Go to Gold data products →
                  </Link>
                )}
                {message.answer.metrics && (
                  <div className="agent-metrics">
                    {message.answer.metrics.map((metric) => (
                      <div key={metric.label}>
                        <b>{metric.value}</b>
                        <span>{metric.label}</span>
                      </div>
                    ))}
                  </div>
                )}
                {!!message.answer.chart?.length && (
                  <div
                    className="agent-bars"
                    aria-label="Patient counts by category"
                  >
                    {message.answer.chart.slice(0, 8).map((row) => (
                      <div key={row.label}>
                        <span>{row.label}</span>
                        <div>
                          <i
                            style={{
                              width: `${Math.max(2, (row.value / Math.max(...message.answer.chart!.map((item) => item.value))) * 100)}%`,
                            }}
                          />
                        </div>
                        <b>{row.value}</b>
                      </div>
                    ))}
                    {message.answer.chart.length > 8 && (
                      <small>
                        Top eight categories; the table contains all categories.
                      </small>
                    )}
                  </div>
                )}
                {message.answer.rows && (
                  <DataTable
                    rows={message.answer.rows}
                    columns={message.answer.columns}
                    empty="No matching categories."
                  />
                )}
                {!!message.answer.trace?.retrieval.length && (
                  <div className="answer-citations">
                    {message.answer.trace.retrieval.map((hit) => (
                      <span key={hit.id} title={hit.text}>
                        [{hit.id}]
                      </span>
                    ))}
                  </div>
                )}
                {message.answer.kind === "calculated" && (
                  <Link
                    className="textbtn lineagelink"
                    onClick={onClose}
                    to={`/lineage?measure=${message.answer.productMetric || "members"}&response=${message.id}`}
                  >
                    <GitBranch size={14} /> View response lineage
                  </Link>
                )}
                <div className="agent-follow-up">
                  <small>Suggested follow-up</small>
                  <button
                    type="button"
                    className="follow-up-question"
                    disabled={disabled}
                    onClick={() =>
                      onFollowUp(
                        message.answer.followUpQuestion ||
                          "How does Gold publication work?",
                      )
                    }
                  >
                    {message.answer.followUpQuestion ||
                      "How does Gold publication work?"}
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </article>
  );
}
