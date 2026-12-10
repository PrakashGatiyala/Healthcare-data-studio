import assert from "node:assert/strict";
import test from "node:test";
import { presentation, agent } from "./helpers/service.mjs";
const { replyDuration, replyPresentation, AGENT_STAGE_MS } = presentation;
test("playback completes ontology, RAG and LLM in order before any response text is revealed", () => {
  const text = "A meaningful answer with a financial amount of $520.00.",
    start = 10000;
  for (let index = 0; index < 3; index++) {
    const frame = replyPresentation(
      text,
      start,
      start + index * AGENT_STAGE_MS + 100,
    );
    assert.equal(frame.activeStage, index);
    assert.equal(frame.visibleCharacters, 0);
    assert.equal(frame.revealStarted, false);
    assert.equal(frame.complete, false);
  }
  const before = replyPresentation(text, start, start + 3 * AGENT_STAGE_MS - 1);
  assert.equal(before.activeStage, 2);
  assert.equal(before.revealStarted, false);
  const beginning = replyPresentation(text, start, start + 3 * AGENT_STAGE_MS);
  assert.equal(beginning.activeStage, 3);
  assert.equal(beginning.revealStarted, true);
  assert.equal(beginning.visibleCharacters, 0);
  const midpoint = replyPresentation(
    text,
    start,
    start + 3 * AGENT_STAGE_MS + 250,
  );
  assert.ok(
    midpoint.visibleCharacters > 0 &&
      midpoint.visibleCharacters < Array.from(text).length,
  );
  assert.equal(midpoint.complete, false);
  const end = replyPresentation(text, start, start + replyDuration(text));
  assert.equal(end.complete, true);
  assert.equal(end.visibleCharacters, Array.from(text).length);
});
test("reduced motion, skipped replies and elapsed history reveal immediately without replay", () => {
  const text = "Known paid amount: $520.00. 🩺",
    start = 1000;
  for (const frame of [
    replyPresentation(text, start, start, true),
    replyPresentation(text, undefined, start),
    replyPresentation(text, start, start + 10000),
  ]) {
    assert.equal(frame.activeStage, 3);
    assert.equal(frame.complete, true);
    assert.equal(frame.visibleCharacters, Array.from(text).length);
  }
  assert.equal(replyPresentation(text, start, start - 100).activeStage, 0);
  assert.equal(
    replyPresentation(text, start, start - 100).visibleCharacters,
    0,
  );
  assert.ok(replyDuration("x".repeat(10000)) <= 4600);
});
test("all answer types have one follow-up, and publication follow-ups explain the workflow instead of requesting publication again", async () => {
  for (const question of [
    "Explain the Silver golden record",
    "How much was paid?",
    "What is diabetes spend?",
    "Show Sarah PAT-1001",
    "volcano astronomy weather",
    "Why did the KPIs change?",
  ]) {
    const answer = await agent.answerQuestion(question, {
      products: null,
      impact: null,
    });
    assert.equal(typeof answer.followUpQuestion, "string");
    assert.equal((answer.followUpQuestion.match(/\?/g) || []).length, 1);
    assert.notEqual(
      answer.followUpQuestion.toLowerCase(),
      question.toLowerCase(),
    );
    assert.equal(
      /PAT-\d+|MEM-\d+|Sarah|Sara/.test(answer.followUpQuestion),
      false,
    );
  }
  const blocked = await agent.answerQuestion("How much was paid?", {
    products: null,
    impact: null,
  });
  const explanation = await agent.answerQuestion(blocked.followUpQuestion, {
    products: null,
    impact: null,
  });
  assert.equal(explanation.publicationRequired, undefined);
  assert.equal(explanation.intent, "workflow");
  assert.match(explanation.followUpQuestion, /\?$/);
});
