import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  Bot,
  GitBranch,
  LoaderCircle,
  Maximize2,
  Minimize2,
  Minus,
  Send,
  X,
} from "lucide-react";
import { Link } from "react-router-dom";
import { useApp } from "../context/AppContext";
import DataTable from "./DataTable";

export default function FloatingAgent() {
  const { state, busy, error, ask, openAgent, setAgentMode, setAgentDraft } =
    useApp();
  const [pending, setPending] = useState("");
  const [mobile, setMobile] = useState(
    () => window.matchMedia("(max-width: 640px)").matches,
  );
  const panel = useRef<HTMLDivElement>(null);
  const launcher = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const messages = useRef<HTMLDivElement>(null);
  const wasOpen = useRef(false);
  const open = state.agent.mode !== "closed";
  const modal = open && (mobile || state.agent.mode === "expanded");
  useEffect(() => {
    const query = window.matchMedia("(max-width: 640px)");
    const update = () => setMobile(query.matches);
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  useEffect(() => {
    if (open) input.current?.focus();
    else if (wasOpen.current) launcher.current?.focus();
    wasOpen.current = open;
  }, [open]);
  useEffect(() => {
    if (!busy) setPending("");
  }, [busy]);
  useEffect(() => {
    messages.current?.scrollTo({
      top: messages.current.scrollHeight,
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
    });
  }, [state.chat.length, pending, open]);
  useEffect(() => {
    if (!open) return;
    const background = [
      document.querySelector("main"),
      document.querySelector("aside"),
    ].filter((item): item is HTMLElement => item instanceof HTMLElement);
    const previousOverflow = document.body.style.overflow;
    if (modal) {
      background.forEach((item) => {
        item.inert = true;
      });
      document.body.style.overflow = "hidden";
      if (!panel.current?.contains(document.activeElement))
        input.current?.focus();
    }
    const keydown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setAgentMode("closed");
      }
      if (modal && event.key === "Tab") {
        const controls = Array.from(
          panel.current?.querySelectorAll<HTMLElement>(
            'button:not(:disabled), a[href], textarea:not(:disabled), [tabindex="0"]',
          ) || [],
        ).filter((item) => item.getClientRects().length);
        const first = controls[0],
          last = controls.at(-1);
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first?.focus();
        }
      }
    };
    document.addEventListener("keydown", keydown);
    return () => {
      background.forEach((item) => {
        item.inert = false;
      });
      if (modal) document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", keydown);
    };
  }, [open, modal, setAgentMode]);
  async function submit(value: string) {
    if (!value.trim() || busy) return;
    setPending(value.trim());
    if (await ask(value.trim())) setAgentDraft("");
    setPending("");
  }
  function onSubmit(event: FormEvent) {
    event.preventDefault();
    void submit(state.agent.draft);
  }
  const examples = state.gold
    ? [
        "How many members have active coverage?",
        "What are submitted, allowed and paid amounts?",
        "How many members have diabetes?",
        "Explain the Member 360 ontology",
        ...(state.productImpact ? ["Why did the KPIs change?"] : []),
      ]
    : [
        "Explain the Silver golden record",
        "How does identity matching work?",
        "Explain production architecture",
      ];
  return (
    <>
      {!open && (
        <button
          ref={launcher}
          className="agent-launcher"
          onClick={openAgent}
          aria-label="Open analytics agent"
          aria-haspopup="dialog"
        >
          <Bot size={25} />
          <span>Ask agent</span>
        </button>
      )}
      {modal && <div className="agent-backdrop" aria-hidden="true" />}
      {open && (
        <div
          ref={panel}
          className={`agent-panel ${modal ? "agent-expanded" : ""}`}
          role="dialog"
          aria-modal={modal ? true : undefined}
          aria-labelledby="agent-title"
        >
          <div className="agent-heading">
            <div className="agent-title">
              <Bot size={22} />
              <div>
                <b id="agent-title">Healthcare analytics agent</b>
                <small>
                  {state.gold
                    ? "Published Gold connected"
                    : "Workflow help · Gold not published"}
                </small>
              </div>
            </div>
            <div className="agent-actions">
              {!mobile && (
                <button
                  className="iconbtn"
                  aria-label={
                    state.agent.mode === "expanded"
                      ? "Restore chat panel"
                      : "Expand chat"
                  }
                  onClick={() =>
                    setAgentMode(
                      state.agent.mode === "expanded" ? "docked" : "expanded",
                    )
                  }
                >
                  {state.agent.mode === "expanded" ? (
                    <Minimize2 size={17} />
                  ) : (
                    <Maximize2 size={17} />
                  )}
                </button>
              )}
              <button
                className="iconbtn"
                aria-label="Minimize chat"
                onClick={() => setAgentMode("closed")}
              >
                <Minus size={17} />
              </button>
              <button
                className="iconbtn"
                aria-label="Close chat"
                onClick={() => setAgentMode("closed")}
              >
                <X size={17} />
              </button>
            </div>
          </div>
          <div className="agent-local">
            Actual local retrieval + typed tools · Simulated generation
          </div>
          <div
            ref={messages}
            className="agent-messages"
            role="log"
            aria-live="polite"
            aria-label="Analytics conversation"
            tabIndex={0}
          >
            {!state.chat.length && !pending && (
              <div className="agent-welcome">
                <h2>What would you like to explore?</h2>
                <p>
                  Explore the model and business rules, or ask a question about
                  published Member 360 and Claims 360. Inspect the evidence
                  behind each answer.
                </p>
                <div className="suggest vertical">
                  {examples.map((example) => (
                    <button
                      key={example}
                      disabled={!!busy}
                      onClick={() => void submit(example)}
                    >
                      {example}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {state.chat.map((message) => (
              <article className="exchange" key={message.id}>
                <div className="bubble">
                  <span className="sr-only">You: </span>
                  {message.question}
                </div>
                <div className="answer">
                  <span
                    className={`pill ${message.answer.provenance === "projected" ? "warn" : ""}`}
                  >
                    {message.answer.provenance === "projected"
                      ? "What-if projection"
                      : message.answer.provenance === "published"
                        ? "Calculated · Published Gold"
                        : message.answer.kind === "clarification"
                          ? "Clarification needed"
                          : message.answer.kind === "blocked"
                            ? "Aggregate access only"
                            : "Local workflow help"}
                  </span>
                  <p>{message.answer.text}</p>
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
                          Top eight categories; the table contains all
                          categories.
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
                  {message.answer.trace && (
                    <details className="answer-trace">
                      <summary>How this answer was produced</summary>
                      <p>
                        <b>Generation:</b> {message.answer.trace.generation}
                      </p>
                      <p>
                        <b>Concepts:</b>{" "}
                        {message.answer.trace.concepts.join(", ") ||
                          "Lexical knowledge lookup"}
                      </p>
                      <p>
                        <b>Related concepts:</b>{" "}
                        {message.answer.trace.expandedConcepts.join(", ") ||
                          "None"}
                      </p>
                      <p>
                        <b>Tool:</b>{" "}
                        {message.answer.trace.tool || "No numeric tool used"}
                      </p>
                      <pre>
                        {JSON.stringify(
                          message.answer.trace.parameters,
                          null,
                          2,
                        )}
                      </pre>
                      <p>
                        <b>Product snapshots:</b>{" "}
                        {message.answer.trace.productSnapshots.join(", ") ||
                          "Knowledge only"}
                      </p>
                      {message.answer.trace.retrieval.map((hit) => (
                        <div className="retrieval-hit" key={hit.id}>
                          <b>
                            {hit.id} · {hit.title}
                          </b>
                          <small>
                            {hit.version} · rank {hit.score}
                          </small>
                          <p>{hit.text}</p>
                          <small>{hit.source}</small>
                        </div>
                      ))}
                    </details>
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
                      onClick={() => setAgentMode("closed")}
                      to={`/lineage?measure=${message.answer.productMetric || "members"}&response=${message.id}`}
                    >
                      <GitBranch size={14} /> View response lineage
                    </Link>
                  )}
                </div>
              </article>
            ))}
            {pending && (
              <>
                <div className="bubble">{pending}</div>
                <div className="answer loading" role="status">
                  <LoaderCircle size={17} className="spin" /> Preparing local
                  answer…
                </div>
              </>
            )}
          </div>
          {error && (
            <div className="agent-error" role="alert">
              {error}
            </div>
          )}
          <form className="agent-composer" onSubmit={onSubmit}>
            <label className="sr-only" htmlFor="agent-question">
              Ask the analytics agent
            </label>
            <textarea
              ref={input}
              id="agent-question"
              rows={2}
              maxLength={2000}
              value={state.agent.draft}
              disabled={!!busy}
              placeholder="Ask a question or follow up…"
              onChange={(event) => setAgentDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  void submit(state.agent.draft);
                }
              }}
            />
            <button
              className="btn"
              disabled={!!busy || !state.agent.draft.trim()}
              aria-label="Send question"
            >
              <Send size={18} />
            </button>
          </form>
          <div className="agent-hint">
            Enter to send · Shift+Enter for a new line
          </div>
        </div>
      )}
    </>
  );
}
