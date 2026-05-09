import { WebClient } from "@slack/web-api";
import type { ClaudeExtraction, IncomingEmail } from "@/lib/types";

// Bot token scopes required: chat:write, chat:write.public, channels:read.
export const slack = new WebClient(process.env.SLACK_BOT_TOKEN);

const HEADER_LIMIT = 150;
const FOOTER_TIMEZONE = "America/New_York";

function truncate(value: string, max: number): string {
  if (value.length <= max) return value;
  return value.slice(0, max - 1) + "…";
}

function formatFooterTimestamp(date: Date): string {
  const formatted = date.toLocaleString("en-US", {
    timeZone: FOOTER_TIMEZONE,
    dateStyle: "medium",
    timeStyle: "short",
  });
  return `${formatted} ET`;
}

export async function postTaskListToSlack(
  channelId: string,
  email: IncomingEmail,
  extraction: ClaudeExtraction,
): Promise<string> {
  const tasksMarkdown = extraction.tasks.length
    ? extraction.tasks.map((t) => `• [ ] ${t}`).join("\n")
    : "_(no tasks)_";

  const blocks = [
    {
      type: "header",
      text: { type: "plain_text", text: truncate(email.subject, HEADER_LIMIT) },
    },
    {
      type: "context",
      elements: [
        {
          type: "mrkdwn",
          text: `From: ${email.from_name} <${email.from_email}>`,
        },
      ],
    },
    {
      type: "section",
      text: { type: "mrkdwn", text: `_${extraction.summary}_` },
    },
    { type: "divider" },
    {
      type: "section",
      text: { type: "mrkdwn", text: `*Tasks:*\n${tasksMarkdown}` },
    },
    {
      type: "context",
      elements: [
        {
          type: "mrkdwn",
          text: `Confidence: ${extraction.confidence} • Posted by ADA Task Router • ${formatFooterTimestamp(new Date())}`,
        },
      ],
    },
  ];

  const fallbackText = `New tasks for: ${email.subject}`;

  const response = await slack.chat.postMessage({
    channel: channelId,
    blocks,
    text: fallbackText,
  });

  if (!response.ok || !response.ts) {
    throw new Error(
      `Slack postMessage failed: ${response.error ?? "unknown error"}`,
    );
  }

  return response.ts;
}
