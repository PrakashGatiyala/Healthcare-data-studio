import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  Bot,
  LoaderCircle,
  Maximize2,
  Minimize2,
  Minus,
  Send,
  X,
} from "lucide-react";
import { useApp } from "../context/AppContext";
import GraphPreview from "./GraphPreview";
import { retrieveGraphKnowledge } from "../services/localGraphRag";
import AgentReply from "./AgentReply";
import { useReducedMotion, useReplyPresentation } from "./useReplyPresentation";

export default function FloatingAgent() {
  const {
    state,
    busy,
    error,
    ask,
    openAgent,
    setAgentMode,
    setAgentDraft,
    skipAgentAnimation,
  } = useApp();
  const [sampleGraph, setSampleGraph] = useState(false);
  const reducedMotion = useReducedMotion();
  const latest = useReplyPresentation(state.chat.at(-1), reducedMotion);
  const presenting = !latest.complete;
  useEffect(() => {
    const message = state.chat.at(-1);
    if (reducedMotion && message?.presentationStartedAt !== undefined)
      skipAgentAnimation(message.id);
  }, [
    reducedMotion,
    state.chat.at(-1)?.id,
    state.chat.at(-1)?.presentationStartedAt,
    skipAgentAnimation,
  ]);
  const [pending, setPending] = useState("");
  const [mobile, setMobile] = useState(
    () => window.matchMedia("(max-width: 640px)").matches,
  );
  const panel = useRef<HTMLDivElement>(null);
  const launcher = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const messages = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const scrollPresentation = useCallback(() => {
    if (pinned.current && messages.current)
      messages.current.scrollTop = messages.current.scrollHeight;
  }, []);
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
            'button:not(:disabled), a[href], textarea:not(:disabled), summary, [tabindex="0"]',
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
    if (!value.trim() || busy || presenting) return;
    pinned.current = true;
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
        "What was paid for members with diabetes?",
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
            Local GraphRAG + healthcare graph queries · Simulated LLM
          </div>
          <div
            ref={messages}
            onScroll={() => {
              const node = messages.current;
              if (node)
                pinned.current =
                  node.scrollHeight - node.scrollTop - node.clientHeight < 70;
            }}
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
                <button
                  type="button"
                  className="btn secondary small"
                  onClick={() => setSampleGraph((v) => !v)}
                >
                  {sampleGraph
                    ? "Hide sample graph"
                    : "Preview sample healthcare graph"}
                </button>
                {sampleGraph && (
                  <GraphPreview
                    graph={
                      retrieveGraphKnowledge(
                        "Explain member coverage and claims",
                      ).graph
                    }
                    sample
                  />
                )}
                <div className="suggest vertical">
                  {examples.map((example) => (
                    <button
                      key={example}
                      disabled={!!busy || presenting}
                      onClick={() => void submit(example)}
                    >
                      {example}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {state.chat.map((message) => (
              <AgentReply
                key={message.id}
                message={message}
                disabled={!!busy || presenting}
                reducedMotion={reducedMotion}
                onFollowUp={(question) => void submit(question)}
                onSkip={(id) => {
                  skipAgentAnimation(id);
                  requestAnimationFrame(() => input.current?.focus());
                }}
                onClose={() => setAgentMode("closed")}
                onAdvance={scrollPresentation}
              />
            ))}
            {pending && (
              <>
                <div className="bubble">{pending}</div>
                <div className="answer loading" role="status">
                  <LoaderCircle size={17} className="spin" /> Retrieving
                  concepts and context, then checking the response…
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
              disabled={!!busy || presenting}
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
              disabled={!!busy || presenting || !state.agent.draft.trim()}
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
