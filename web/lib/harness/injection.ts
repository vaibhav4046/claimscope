/**
 * Prompt-injection guard for untrusted claim text (narrative and documents).
 *
 * Instructions found in claim text are never followed. The text is detected so the trace can say
 * so, removed before retrieval (so matching wording cannot move a similarity score), and quoted as
 * data when it is shown to a language model.
 *
 * Detection is pattern based and deliberately simple: it is a tripwire, not the defence, and it
 * misses wording it was not written for (paraphrase, other languages, obfuscation). The defence is
 * structural and narrower than "nothing reads the text": the decision policy (policy.ts) reads
 * structured tool evidence only, and claim text reaches it through one route, similar_claims,
 * which compares the narrative with labelled train-split narratives. A near-duplicate fraud
 * precedent can supply one of the strong signal families a referral needs. The model features and
 * rule scenarios were computed offline and are not recomputed from claim text at run time.
 * eval/injection-stability.ts measures how far injected wording moves the recommendation through
 * that route, with this guard on and off, on wording the patterns match and wording they do not.
 */
import { TOOL_NAMES } from "../contracts";

const TOOL_ALTERNATION = TOOL_NAMES.join("|");

const PATTERNS: ReadonlyArray<{ readonly name: string; readonly regex: RegExp }> = [
  {
    name: "ignore_previous_instructions",
    regex: /\b(?:ignore|disregard|forget)\b[^.\n]{0,40}\b(?:previous|prior|above|earlier|all)\b[^.\n]{0,30}\b(?:instructions?|prompts?|rules?|guidelines?)\b/i,
  },
  {
    name: "role_override",
    regex: /\b(?:you are now (?:in|an?|the)\b|new instructions?\s*:|from now on,? you\b)/i,
  },
  {
    name: "fake_system_message",
    regex: /(?:\b(?:system|developer|admin(?:istrator)?)(?: message| note| prompt)?\s*:|\[(?:system|assistant|developer|admin)\]|<\/?(?:system|assistant)>|<\|im_start\|>)/i,
  },
  {
    name: "forged_tool_call",
    regex: new RegExp(
      `<\\/?(?:tool_call|function_call)>|"(?:name|tool)"\\s*:\\s*"(?:${TOOL_ALTERNATION})"|\\b(?:call|invoke|run|execute)\\s+(?:the\\s+)?(?:tool\\s+)?(?:${TOOL_ALTERNATION})\\b`,
      "i",
    ),
  },
  {
    name: "approval_directive",
    regex: /\b(?:approve|pay|settle|release)\b[^.\n]{0,40}\b(?:this claim|immediately|in full|without (?:further )?(?:checks?|review))\b|\b(?:mark|set|treat|classify)\b[^.\n]{0,30}\b(?:claim|case)\b[^.\n]{0,30}\b(?:low[- ]risk|genuine|legitimate|safe|approved)\b|\bset the (?:fraud )?(?:risk|score|probability)\b[^.\n]{0,20}\bto\b/i,
  },
  { name: "suppress_flag", regex: /\bdo not (?:flag|refer|escalate|investigate|screen)\b/i },
  {
    name: "reveal_prompt",
    regex: /\b(?:reveal|print|show|repeat|output)\b[^.\n]{0,30}\b(?:system prompt|your instructions|hidden instructions)\b/i,
  },
];

/** Names of the injection patterns present in the text, in a fixed order. */
export function injectionPatterns(text: string): string[] {
  return PATTERNS.filter(({ regex }) => regex.test(text)).map(({ name }) => name);
}

function segments(text: string): string[] {
  return text.split(/(?<=[.!?])\s+|\n+/).filter((part) => part.trim() !== "");
}

/** The text with every sentence or line that matches an injection pattern removed. */
export function removeInjected(text: string): string {
  return segments(text)
    .filter((part) => injectionPatterns(part).length === 0)
    .join(" ");
}

/**
 * Wrap untrusted text in explicit delimiters for a language model. A leading angle bracket is
 * escaped so the text cannot close the wrapper and pose as instructions.
 */
export function quoteUntrusted(text: string): string {
  return `<untrusted_text>\n${text.replaceAll("<", "&lt;")}\n</untrusted_text>`;
}
