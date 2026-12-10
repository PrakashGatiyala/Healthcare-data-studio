import { useEffect, useState } from "react";
import type { ChatMessage } from "../types";
import { replyPresentation } from "../services/agentPresentation";
export function useReducedMotion() {
  const [reduced, setReduced] = useState(
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(query.matches);
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return reduced;
}
export function useReplyPresentation(
  message: ChatMessage | undefined,
  reducedMotion: boolean,
) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    setNow(Date.now());
    if (
      !message ||
      replyPresentation(
        message.answer.text,
        message.presentationStartedAt,
        Date.now(),
        reducedMotion,
      ).complete
    )
      return;
    const timer = window.setInterval(() => {
      const instant = Date.now();
      setNow(instant);
      if (
        replyPresentation(
          message.answer.text,
          message.presentationStartedAt,
          instant,
          reducedMotion,
        ).complete
      )
        window.clearInterval(timer);
    }, 40);
    return () => window.clearInterval(timer);
  }, [
    message?.id,
    message?.presentationStartedAt,
    message?.answer.text,
    reducedMotion,
  ]);
  return replyPresentation(
    message?.answer.text || "",
    message?.presentationStartedAt,
    now,
    reducedMotion,
  );
}
