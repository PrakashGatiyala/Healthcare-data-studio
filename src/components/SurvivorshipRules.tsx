import { ArrowRight, CheckCircle2, Clock3, ShieldCheck } from "lucide-react";
export default function SurvivorshipRules() {
  return (
    <section
      className="survivorship-policy"
      aria-label="Patient detail survivorship rules"
    >
      <div className="eyebrow">
        Survivorship · choose each patient detail independently
      </div>
      <h3>Why does this value appear in the golden record?</h3>
      <div className="survivorship-sequence">
        <div>
          <CheckCircle2 size={18} />
          <b>1. Valid values</b>
          <span>
            Missing or invalid values cannot replace valid patient details.
          </span>
        </div>
        <ArrowRight className="sequence-arrow" size={18} />
        <div>
          <Clock3 size={18} />
          <b>2. Comparable field updates</b>
          <span>
            Use the newest value only when every competing valid value has a
            reliable field update time.
          </span>
        </div>
        <ArrowRight className="sequence-arrow" size={18} />
        <div>
          <ShieldCheck size={18} />
          <b>3. Source preference</b>
          <span>
            For tied or unavailable times, use the priority below; stable record
            order resolves remaining ties.
          </span>
        </div>
      </div>
      <div
        className="source-priority"
        aria-label="Source preference from highest to lowest"
      >
        {["EHR", "Claims", "Member", "Pharmacy"].map((source, i) => (
          <span key={source}>
            <b>{i + 1}</b>
            {source}
            {i < 3 && <ArrowRight size={14} />}
          </span>
        ))}
      </div>
      <p className="muted">
        Field updates come from the source’s explicit attribute history.
        Connection times, file arrival times and dates of care are never
        substitutes. Each claim and medication event stays associated with the
        patient.
      </p>
    </section>
  );
}
