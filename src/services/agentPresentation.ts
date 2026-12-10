/** Presentation timing only: service results are already computed locally. */
export const AGENT_STAGE_MS = 800;
export function replyDuration(text: string) {
  return (
    AGENT_STAGE_MS * 3 +
    Math.min(2200, Math.max(500, Array.from(text).length * 6))
  );
}
export function replyPresentation(
  text: string,
  startedAt: number | undefined,
  now: number,
  reducedMotion = false,
) {
  const length = Array.from(text).length;
  if (reducedMotion || startedAt === undefined)
    return {
      activeStage: 3,
      visibleCharacters: length,
      revealStarted: true,
      complete: true,
    };
  const elapsed = Math.max(0, now - startedAt);
  const revealAt = AGENT_STAGE_MS * 3;
  const progress = Math.min(
    1,
    Math.max(0, (elapsed - revealAt) / (replyDuration(text) - revealAt)),
  );
  return {
    activeStage: Math.min(3, Math.floor(elapsed / AGENT_STAGE_MS)),
    visibleCharacters: Math.floor(length * progress),
    revealStarted: elapsed >= revealAt,
    complete: progress >= 1,
  };
}
