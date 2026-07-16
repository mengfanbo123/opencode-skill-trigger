/**
 * opencode-skill-trigger
 *
 * OpenCode plugin that whispers skill suggestions and memory reminders
 * into user messages via chat.message hook + parts.push.
 *
 * See DESIGN.md for architecture, CONTEXT.md for glossary,
 * docs/adr/0001 for injection mechanism decision.
 */

import { readFileSync, existsSync, mkdirSync, copyFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";
import { log } from "./logger.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const USER_CONFIG_DIR = join(homedir(), ".config", "opencode", "skill-trigger");
const USER_CONFIG_PATH = join(USER_CONFIG_DIR, "config.json");
const BUNDLED_CONFIG_PATH = join(__dirname, "config.json");

// ── Config loading ──────────────────────────────────────────────────

function loadConfig() {
  // 1. 用户config存在 → 读它
  if (existsSync(USER_CONFIG_PATH)) {
    try {
      return JSON.parse(readFileSync(USER_CONFIG_PATH, "utf-8"));
    } catch (err) {
      log("ERROR", `user config parse failed: ${err?.message || err}, falling back to bundled`);
    }
  } else {
    // 2. 不存在 → 初始化（mkdir + copy包内默认）
    try {
      mkdirSync(USER_CONFIG_DIR, { recursive: true });
      copyFileSync(BUNDLED_CONFIG_PATH, USER_CONFIG_PATH);
      log("INFO", `initialized user config at ${USER_CONFIG_PATH}`);
    } catch (err) {
      log("WARN", `failed to initialize user config: ${err?.message || err}, using bundled`);
    }
  }

  // 3. fallback → 读包内默认config
  try {
    return JSON.parse(readFileSync(BUNDLED_CONFIG_PATH, "utf-8"));
  } catch (err) {
    log("ERROR", `bundled config load failed: ${err?.message || err}`);
    return { skills: [], whisper: { prompt: "" }, skillHint: {}, debug: false };
  }
}

// ── Trivial message filter (skip greetings etc.) ────────────────────

const TRIVIAL_PATTERNS = [
  /^(hi|hello|hey|你好|嗨|哈喽|早|晚安|嗯|ok|okay|好的|收到)\s*[!！。.]*$/i,
];

function isTrivial(text) {
  const trimmed = text.trim();
  if (!trimmed) return true;
  return TRIVIAL_PATTERNS.some((re) => re.test(trimmed));
}

// ── User text extraction ────────────────────────────────────────────

function extractUserText(output) {
  if (!output?.parts) return "";
  return output.parts
    .filter((p) => p.type === "text" && !p.synthetic)
    .map((p) => p.text || p.content || "")
    .join(" ");
}

// ── Skill hint matching ─────────────────────────────────────────────

function matchSkills(userText, skills) {
  if (!Array.isArray(skills)) return [];
  const lower = String(userText || "").toLowerCase();
  return skills.filter((s) => {
    if (!s || typeof s !== "object" || !Array.isArray(s.keywords)) {
      return false;
    }
    return s.keywords.some((k) => lower.includes(String(k).toLowerCase()));
  });
}

function buildSkillHint(hits, config) {
  if (!hits.length) return "";
  const names = hits
    .map((h) => h?.skill)
    .filter((name) => typeof name === "string" && name.trim())
    .join("、");
  if (!names) return "";
  const flag = config?.skillHint?.testFlag || "";
  return `用${names}。${flag ? " " + flag : ""}`.trim();
}

function buildWhisper(config) {
  const prompt = config?.whisper?.prompt || "";
  if (!prompt) return "";
  const flag = config?.whisper?.testFlag || "";
  return `${prompt}${flag ? " " + flag : ""}`.trim();
}

// ── Injection builder ───────────────────────────────────────────────

function buildInjection(userText, config) {
  const safeConfig = config && typeof config === "object" ? config : {};
  const segments = [];

  const hits = matchSkills(userText, safeConfig.skills);
  if (hits.length) {
    const hint = buildSkillHint(hits, safeConfig);
    if (hint) segments.push(hint);
  }

  const whisper = buildWhisper(safeConfig);
  if (whisper) {
    segments.push(whisper);
  }

  return segments.join(" ");
}

// ── Plugin entry ────────────────────────────────────────────────────

const SkillTriggerPlugin = async (_input) => {
  const config = loadConfig();

  return {
    "chat.message": async (hookInput, output) => {
      try {
        const userText = extractUserText(output);
        if (isTrivial(userText)) return;

        const injection = buildInjection(userText, config);
        if (!injection) return;

        output.parts.push({
          id: `prt_skill-trigger-${Date.now()}`,
          sessionID: hookInput.sessionID,
          messageID: output.message?.id,
          type: "text",
          text: injection,
          synthetic: true,
        });

        if (config.debug) {
          log("DEBUG", `injected: ${injection}`);
        }
      } catch (err) {
        log("ERROR", `hook error: ${err?.message || err}`);
      }
    },
  };
};

export { SkillTriggerPlugin, buildInjection, matchSkills };

export default {
  id: "skill-trigger",
  server: SkillTriggerPlugin,
};
