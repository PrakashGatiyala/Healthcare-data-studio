import { useEffect, useRef, useState, type FormEvent } from "react";
import { Bot, Database, GitBranch, LoaderCircle, Send } from "lucide-react";
import { Link } from "react-router-dom";
import DataTable from "../components/DataTable";
import { useApp } from "../context/AppContext";
import { formatNumber } from "../services/mockService";

const examples = [
  "How many patients are in the Gold dataset?",
  "Show patient counts by diagnosis.",
  "How many practices are included?",
  "Show the therapy-switch demo proxy.",
];

export default function AgentStudio() {
  const { state, busy, ask } = useApp();
  const [question, setQuestion] = useState("");
  const [pendingQuestion, setPendingQuestion] = useState("");
  const messages = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (messages.current && (state.chat.length || pendingQuestion)) {
      messages.current.scrollTo({
        top: messages.current.scrollHeight,
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "instant"
          : "smooth",
      });
    }
  }, [state.chat.length, pendingQuestion]);
  async function submit(value: string) {
    if (!value.trim() || busy) return;
    setPendingQuestion(value.trim());
    if (await ask(value.trim())) setQuestion("");
    setPendingQuestion("");
  }
  function onSubmit(event: FormEvent) {
    event.preventDefault();
    void submit(question);
  }
  return (
    <>
      <div className="heading">
        <div>
          <div className="eyebrow">05 / Intelligence</div>
          <h1>Agent Studio</h1>
          <p>
            Ask healthcare questions directly. Connected automatically to your
            published Gold data.
          </p>
        </div>
      </div>
      <div className="chatlayout">
        <section className="card chatbox">
          <div className="row">
            <h2>
              <Bot size={20} />
              Healthcare analytics agent
            </h2>
            <span className="pill ok connection">
              <span className="statusdot" />
              Connected to Gold Data Layer
            </span>
          </div>
          <div
            ref={messages}
            className="messages"
            role="log"
            aria-label="Analytics conversation"
            aria-live="polite"
          >
            {!state.chat.length && !pendingQuestion && (
              <div className="chatwelcome">
                <div className="sourceicon">
                  <Bot size={23} />
                </div>
                <h2>What would you like to explore?</h2>
                <p>
                  Explore patient cohorts, practices and medications in
                  Healthcare Analytics v1.0. Counts use the published Gold
                  records; the conversation uses local demonstration rules.
                </p>
                <div className="suggest">
                  {examples.map((example) => (
                    <button
                      key={example}
                      disabled={!!busy}
                      onClick={() => submit(example)}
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
                  <div className="eyebrow">
                    Healthcare analytics agent · local demo
                  </div>
                  <div className="answerlabel">
                    <span
                      className={`pill ${message.answer.kind === "calculated" ? "ok" : "warn"}`}
                    >
                      {message.answer.kind === "calculated"
                        ? "Calculated from published Gold"
                        : message.answer.kind === "blocked"
                          ? "Demo policy block"
                          : "Unsupported question"}
                    </span>
                  </div>
                  <p>{message.answer.text}</p>
                  {message.answer.metrics && (
                    <div className="grid g3">
                      {message.answer.metrics.map((metric) => (
                        <div className="card" key={metric.label}>
                          <div className="muted">{metric.label}</div>
                          <div className="metric">{metric.value}</div>
                        </div>
                      ))}
                    </div>
                  )}
                  {!!message.answer.chart?.length && (
                    <>
                      <h3 className="sectiongap">Patient counts by category</h3>
                      <div
                        className="bars"
                        role="img"
                        aria-label={message.answer.chart
                          .map((item) => `${item.label}: ${item.value}`)
                          .join("; ")}
                      >
                        {message.answer.chart.slice(0, 8).map((item) => (
                          <div className="barcol" key={item.label}>
                            <b>{item.value}</b>
                            <div
                              className="bar"
                              style={{
                                height: `${Math.max(3, (item.value / (message.answer.chart![0]?.value || 1)) * 110)}px`,
                              }}
                            />
                            <span>{item.label}</span>
                          </div>
                        ))}
                      </div>
                      {message.answer.chart.length > 8 && (
                        <p className="muted">
                          Chart shows the top 8 categories. The table includes
                          every category.
                        </p>
                      )}
                    </>
                  )}
                  {message.answer.rows && (
                    <DataTable
                      rows={message.answer.rows}
                      columns={message.answer.columns}
                      empty="No matching data in the published Gold dataset."
                    />
                  )}
                  {message.answer.kind === "calculated" && (
                    <Link
                      className="btn secondary small lineagelink"
                      to={`/lineage?metric=${message.answer.lineage}&response=${message.id}`}
                    >
                      <GitBranch size={15} />
                      View response lineage
                    </Link>
                  )}
                </div>
              </article>
            ))}
            {pendingQuestion && (
              <>
                <div className="bubble">{pendingQuestion}</div>
                <div className="answer loading" role="status">
                  <LoaderCircle className="spin" size={18} />
                  Calculating from published Gold records…
                </div>
              </>
            )}
          </div>
          <form className="composer" onSubmit={onSubmit}>
            <label className="sr-only" htmlFor="question">
              Healthcare analytics question
            </label>
            <input
              id="question"
              placeholder="Ask a healthcare analytics question…"
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
              disabled={!!busy}
              maxLength={2000}
              autoComplete="off"
            />
            <button className="btn" disabled={!!busy || !question.trim()}>
              <Send size={16} />
              Run Agent
            </button>
          </form>
          <p className="muted composerhint">
            Local simulated agent · Aggregate calculations only · No prompts or
            records are sent to an LLM.
          </p>
        </section>
        <div>
          <section className="card">
            <h2>
              <Database size={18} />
              Data connection
            </h2>
            <p>Healthcare Analytics · v1.0</p>
            <span className="pill ok">Published Gold · Connected</span>
            <div className="checkrow">
              <span>Patient records</span>
              <b>{formatNumber(state.privacy?.records.length || 0)}</b>
            </div>
            <div className="checkrow">
              <span>Access mode</span>
              <b>Read-only</b>
            </div>
            <div className="checkrow">
              <span>Output</span>
              <b>Aggregates</b>
            </div>
            <div className="checkrow">
              <span>Connection</span>
              <b>Automatic</b>
            </div>
          </section>
          <section className="card">
            <h2>Example questions</h2>
            <div className="suggest vertical">
              {examples.map((example) => (
                <button
                  key={example}
                  disabled={!!busy}
                  onClick={() => submit(example)}
                >
                  {example}
                </button>
              ))}
            </div>
          </section>
          <section className="card">
            <h2>Demonstration query path</h2>
            {[
              "Question → local intent rules",
              "Aggregate-only keyword check",
              "Published Gold calculation",
              "Answer, table & lineage",
            ].map((step) => (
              <div className="checkrow" key={step}>
                {step}
              </div>
            ))}
            <p className="muted composerhint">
              This is a frontend simulation, not a production policy engine or
              clinical analytics service.
            </p>
          </section>
        </div>
      </div>
    </>
  );
}
