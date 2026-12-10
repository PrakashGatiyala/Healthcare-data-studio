import { ArrowRight, Compass, X } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useApp } from "../context/AppContext";
export default function GuidedWalkthrough() {
  const { state, setGuided, openAgent } = useApp();
  const navigate = useNavigate();
  if (!state.guided) return null;
  const pending = state.processing?.reviews.some((r) => !r.decision);
  const next = !state.bronze
    ? {
        step: 1,
        title: "Connect and inspect",
        text: "Connect the four sources. Inspect the extracted tables, then ingest valid data into Bronze.",
        path: "/",
      }
    : !state.processing
      ? {
          step: 2,
          title: "Standardize and model",
          text: "Run Silver processing. Inspect the entity model and actual transformation evidence.",
          path: "/silver",
        }
      : pending
        ? {
            step: 3,
            title: "Resolve the identity",
            text: "Compare Sarah and Sara, inspect the simulated feature contributions, then approve or reject the candidate.",
            path: "/silver",
          }
        : !state.silver
          ? {
              step: 4,
              title: "Publish the golden record",
              text: "Inspect survivorship and retained transactions. Publish the validated Silver foundation.",
              path: "/silver",
            }
          : !state.gold
            ? {
                step: 5,
                title: "Build domain products",
                text: "Build Member 360 and Claims 360, review each contract and publish the ready products.",
                path: "/gold",
              }
            : {
                step: 6,
                title: "Ask, explain and trace",
                text: "Ask about known paid amounts or diabetes members, inspect retrieved evidence, then preview a lineage change.",
                path: "/lineage",
              };
  return (
    <section className="walkthrough" aria-label="Guided walkthrough">
      <Compass size={22} />
      <div>
        <small>CLIENT WALKTHROUGH · {next.step} / 6</small>
        <b>{next.title}</b>
        <p>{next.text}</p>
      </div>
      <button
        className="btn secondary small"
        onClick={() => (next.step === 6 ? openAgent() : navigate(next.path))}
      >
        {next.step === 6 ? "Ask the agent" : "Go to step"}
        <ArrowRight size={14} />
      </button>
      <button
        className="iconbtn"
        aria-label="End walkthrough"
        onClick={() => setGuided(false)}
      >
        <X size={16} />
      </button>
    </section>
  );
}
