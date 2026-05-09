import Anthropic from "@anthropic-ai/sdk";
import type {
  ClaudeExtraction,
  ClientRouting,
  Confidence,
  IncomingEmail,
} from "@/lib/types";

export const anthropic = new Anthropic({
  apiKey: process.env.ANTHROPIC_API_KEY,
});

const MODEL = "claude-haiku-4-5-20251001";
const MAX_TOKENS = 1024;

const SYSTEM_PROMPT = `You are an email triage assistant for a digital marketing agency called Alpha Dog Agency (ADA). You analyze incoming emails and extract actionable tasks.

You return ONLY valid JSON — no markdown fences, no preamble, no commentary outside the JSON object. If you accidentally include markdown fences, your response will be rejected.

The JSON object must match this exact schema:
{
  "is_actionable": boolean,
  "matched_client": string | null,
  "confidence": "high" | "medium" | "low",
  "summary": string,
  "tasks": string[],
  "reasoning": string
}

Field semantics:
- is_actionable: TRUE if the email contains specific work requests, edits, fixes, new features, or tasks that need to be done. FALSE for promotional emails, newsletters, automated notifications, "thanks!" replies, or general updates that don't require action.
- matched_client: MUST be exactly one of the client_name values from the active clients list provided in the user message, OR null if no clear match.
- confidence: "high" if the email clearly identifies the client (sender domain matches a client domain, client name appears in subject/body); "medium" for a reasonable inference; "low" for a guess.
- summary: 1-2 sentences max.
- tasks: specific, concrete, actionable to-do items, each phrased so it can be acted on as written. Empty array if is_actionable is false.
- reasoning: one brief sentence explaining why this client was matched (or why the email is not actionable).

Tone:
- Write tasks in plain, casual language a coworker would use.
- Start each task with a simple verb like: Get, Build, Write, Set up, Update, Take, Send, Add, Fix, Make, Change, Move, Replace.
- Avoid corporate verbs: Implement, Establish, Compile, Develop, Facilitate, Leverage, Execute, Organize.
- Keep tasks short — under 12 words when possible. Split long tasks into shorter ones.
- Don't change how senders are referenced. Continue describing the email naturally as the existing prompt produces.`;

const SAFE_DEFAULT: ClaudeExtraction = {
  is_actionable: false,
  matched_client: null,
  confidence: "low",
  summary: "Failed to parse email content",
  tasks: [],
  reasoning: "JSON parsing error",
};

function buildUserPrompt(email: IncomingEmail, clients: ClientRouting[]): string {
  const clientLines = clients
    .map((c) => {
      const aliases = c.aliases?.length ? ` — aliases: ${c.aliases.join(", ")}` : "";
      return `- ${c.client_name}${aliases}`;
    })
    .join("\n");

  return `Active clients:
${clientLines || "(none)"}

Email to analyze:
From: ${email.from_name} <${email.from_email}>
Subject: ${email.subject}
Body:
${email.body}

Return the JSON object now.`;
}

function stripCodeFences(text: string): string {
  const trimmed = text.trim();
  const match = trimmed.match(/^```(?:json)?\s*\n?([\s\S]*?)\n?```\s*$/);
  return match ? match[1].trim() : trimmed;
}

function isValidConfidence(value: unknown): value is Confidence {
  return value === "high" || value === "medium" || value === "low";
}

function coerceExtraction(parsed: unknown): ClaudeExtraction {
  if (!parsed || typeof parsed !== "object") return SAFE_DEFAULT;
  const obj = parsed as Record<string, unknown>;

  const tasks = Array.isArray(obj.tasks)
    ? obj.tasks.filter((t): t is string => typeof t === "string")
    : [];

  return {
    is_actionable: typeof obj.is_actionable === "boolean" ? obj.is_actionable : false,
    matched_client:
      typeof obj.matched_client === "string" && obj.matched_client.length > 0
        ? obj.matched_client
        : null,
    confidence: isValidConfidence(obj.confidence) ? obj.confidence : "low",
    summary: typeof obj.summary === "string" ? obj.summary : "",
    tasks,
    reasoning: typeof obj.reasoning === "string" ? obj.reasoning : "",
  };
}

export async function extractTasksFromEmail(
  email: IncomingEmail,
  activeClients: ClientRouting[],
): Promise<ClaudeExtraction> {
  try {
    const response = await anthropic.messages.create({
      model: MODEL,
      max_tokens: MAX_TOKENS,
      system: SYSTEM_PROMPT,
      messages: [{ role: "user", content: buildUserPrompt(email, activeClients) }],
    });

    const textBlock = response.content.find((b) => b.type === "text");
    if (!textBlock || textBlock.type !== "text") {
      return SAFE_DEFAULT;
    }

    console.log("[extractTasksFromEmail] raw response:", textBlock.text);

    const cleaned = stripCodeFences(textBlock.text);
    const parsed: unknown = JSON.parse(cleaned);
    return coerceExtraction(parsed);
  } catch (err) {
    console.error("[extractTasksFromEmail] failed:", err);
    return SAFE_DEFAULT;
  }
}
