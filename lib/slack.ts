import { WebClient, type KnownBlock } from "@slack/web-api";
import type {
  ClaudeExtraction,
  Confidence,
  IncomingEmail,
  SlackMessageRecord,
  Task,
} from "@/lib/types";

// Bot token scopes required: chat:write, chat:write.public, channels:read.
export const slack = new WebClient(process.env.SLACK_BOT_TOKEN);

const HEADER_LIMIT = 150;
const FOOTER_TIMEZONE = "America/New_York";
const TASKS_BLOCK_ID = "tasks_block";
const TOGGLE_TASK_ACTION_ID = "toggle_task";

interface TaskMessageView {
  email_subject: string;
  from_name: string;
  from_email: string;
  summary: string;
  confidence: Confidence;
}

interface CheckboxItem {
  task_index: number;
  task_text: string;
  is_completed: boolean;
}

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

function buildCheckboxOptions(items: CheckboxItem[]) {
  return items.map((item) => ({
    text: {
      type: "mrkdwn" as const,
      text: item.is_completed ? `~${item.task_text}~` : item.task_text,
    },
    value: String(item.task_index),
  }));
}

function buildTaskMessageBlocks(
  view: TaskMessageView,
  items: CheckboxItem[],
) {
  // Slack's block typings are noisy; use a permissive array and let the SDK accept it.
  const blocks: Array<Record<string, unknown>> = [
    {
      type: "header",
      text: { type: "plain_text", text: truncate(view.email_subject, HEADER_LIMIT) },
    },
    {
      type: "context",
      elements: [
        {
          type: "mrkdwn",
          text: `From: ${view.from_name} <${view.from_email}>`,
        },
      ],
    },
    {
      type: "section",
      text: { type: "mrkdwn", text: `_${view.summary}_` },
    },
    { type: "divider" },
    {
      type: "section",
      text: { type: "mrkdwn", text: "*Tasks:*" },
    },
  ];

  if (items.length > 0) {
    const allOptions = buildCheckboxOptions(items);
    const initialOptions = allOptions.filter((_, i) => items[i].is_completed);

    const checkboxesElement: Record<string, unknown> = {
      type: "checkboxes",
      action_id: TOGGLE_TASK_ACTION_ID,
      options: allOptions,
    };
    // Slack rejects an empty `initial_options` array; only include when populated.
    if (initialOptions.length > 0) {
      checkboxesElement.initial_options = initialOptions;
    }

    blocks.push({
      type: "actions",
      block_id: TASKS_BLOCK_ID,
      elements: [checkboxesElement],
    });
  } else {
    blocks.push({
      type: "section",
      text: { type: "mrkdwn", text: "_(no tasks)_" },
    });
  }

  blocks.push({
    type: "context",
    elements: [
      {
        type: "mrkdwn",
        text: `Confidence: ${view.confidence} • Posted by ADA Task Router • ${formatFooterTimestamp(new Date())}`,
      },
    ],
  });

  return blocks;
}

function viewFromMessageRecord(record: SlackMessageRecord): TaskMessageView {
  return {
    email_subject: record.email_subject,
    from_name: record.from_name,
    from_email: record.from_email,
    summary: record.summary,
    confidence: record.confidence,
  };
}

export async function postTaskListToSlack(
  channelId: string,
  email: IncomingEmail,
  extraction: ClaudeExtraction,
): Promise<{ ts: string; taskTexts: string[] }> {
  const view: TaskMessageView = {
    email_subject: email.subject,
    from_name: email.from_name,
    from_email: email.from_email,
    summary: extraction.summary,
    confidence: extraction.confidence,
  };

  const items: CheckboxItem[] = extraction.tasks.map((task_text, task_index) => ({
    task_index,
    task_text,
    is_completed: false,
  }));

  const blocks = buildTaskMessageBlocks(view, items);
  const fallbackText = `New tasks for: ${email.subject}`;

  const response = await slack.chat.postMessage({
    channel: channelId,
    blocks: blocks as unknown as KnownBlock[],
    text: fallbackText,
  });

  if (!response.ok || !response.ts) {
    throw new Error(
      `Slack postMessage failed: ${response.error ?? "unknown error"}`,
    );
  }

  return { ts: response.ts, taskTexts: extraction.tasks };
}

export async function updateTaskMessage(
  channelId: string,
  messageTs: string,
  messageMeta: SlackMessageRecord,
  tasks: Task[],
): Promise<void> {
  const view = viewFromMessageRecord(messageMeta);
  const items: CheckboxItem[] = tasks.map((t) => ({
    task_index: t.task_index,
    task_text: t.task_text,
    is_completed: t.is_completed,
  }));

  const blocks = buildTaskMessageBlocks(view, items);
  const fallbackText = `Tasks for: ${messageMeta.email_subject}`;

  const response = await slack.chat.update({
    channel: channelId,
    ts: messageTs,
    blocks: blocks as unknown as KnownBlock[],
    text: fallbackText,
  });

  if (!response.ok) {
    throw new Error(
      `Slack chat.update failed: ${response.error ?? "unknown error"}`,
    );
  }
}
