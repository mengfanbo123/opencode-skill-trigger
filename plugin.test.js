import test from "node:test";
import assert from "node:assert/strict";

import { buildInjection, matchSkills } from "./plugin.js";

test("buildInjection keeps whisper active when skills config is malformed", () => {
  const injection = buildInjection("please review this", {
    skills: { skill: "code-review", keywords: ["review"] },
    whisper: { prompt: "check memory first", testFlag: "[whisper]" },
  });

  assert.equal(injection, "check memory first [whisper]");
});

test("matchSkills skips malformed entries and keeps valid matches", () => {
  const hits = matchSkills("please review this code", [
    { skill: "bad-string-keywords", keywords: "review" },
    null,
    { skill: "code-review", keywords: ["review"] },
  ]);

  assert.deepEqual(
    hits.map((hit) => hit.skill),
    ["code-review"],
  );
});

test("buildInjection does not emit unnamed skill hints", () => {
  const injection = buildInjection("please review this code", {
    skills: [{ keywords: ["review"] }],
    skillHint: { testFlag: "[skill]" },
    whisper: { prompt: "check memory first" },
  });

  assert.equal(injection, "check memory first");
});
