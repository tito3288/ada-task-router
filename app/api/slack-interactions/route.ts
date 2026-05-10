// POST /api/slack-interactions
// Receives Slack Block Kit interaction payloads (checkbox toggles).
// Verifies HMAC signature, persists state changes to Supabase, and updates the
// Slack message in place. Returns 200 immediately and does the heavy work in
// after() so we comfortably beat Slack's 3-second response SLA.

import { after } from "next/server";
import crypto from "node:crypto";
import {
  getSlackMessage,
  getTasksForMessage,
  toggleTaskCompletion,
} from "@/lib/supabase";
import { updateTaskMessage } from "@/lib/slack";

const SIGNATURE_TOLERANCE_SECONDS = 60 * 5;
const TOGGLE_TASK_ACTION_ID = "toggle_task";

interface SlackSelectedOption {
  value: string;
}

interface SlackAction {
  action_id: string;
  block_id?: string;
  type: string;
  selected_options?: SlackSelectedOption[];
}

interface SlackInteractionPayload {
  type: string;
  user?: { id?: string; name?: string };
  channel?: { id?: string };
  message?: { ts?: string };
  actions?: SlackAction[];
}

function verifySlackSignature(
  secret: string,
  timestamp: string,
  rawBody: string,
  signature: string,
): boolean {
  const ts = Number(timestamp);
  if (!Number.isFinite(ts)) return false;
  if (Math.abs(Date.now() / 1000 - ts) > SIGNATURE_TOLERANCE_SECONDS) {
    return false;
  }

  const base = `v0:${timestamp}:${rawBody}`;
  const expected =
    "v0=" + crypto.createHmac("sha256", secret).update(base).digest("hex");

  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(signature, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

async function processToggle(
  channelId: string,
  messageTs: string,
  selectedIndices: Set<number>,
): Promise<void> {
  const messageRecord = await getSlackMessage(channelId, messageTs);
  if (!messageRecord) {
    console.warn("[slack-interactions] no slack_messages row for", {
      channelId,
      messageTs,
    });
    return;
  }

  const currentTasks = await getTasksForMessage(channelId, messageTs);
  const toToggle = currentTasks.filter(
    (t) => selectedIndices.has(t.task_index) !== t.is_completed,
  );

  console.log(
    "[slack-interactions] toggling indices:",
    toToggle.map((t) => t.task_index),
  );

  for (const t of toToggle) {
    await toggleTaskCompletion(channelId, messageTs, t.task_index);
  }

  const fresh = await getTasksForMessage(channelId, messageTs);
  await updateTaskMessage(channelId, messageTs, messageRecord, fresh);
}

export async function POST(request: Request): Promise<Response> {
  const signingSecret = process.env.SLACK_SIGNING_SECRET;
  if (!signingSecret) {
    console.error("[slack-interactions] SLACK_SIGNING_SECRET not set");
    return new Response("server misconfigured", { status: 500 });
  }

  const rawBody = await request.text();
  const timestamp = request.headers.get("x-slack-request-timestamp") ?? "";
  const signature = request.headers.get("x-slack-signature") ?? "";

  if (!verifySlackSignature(signingSecret, timestamp, rawBody, signature)) {
    console.warn("[slack-interactions] signature verification failed");
    return new Response("unauthorized", { status: 401 });
  }

  const params = new URLSearchParams(rawBody);
  const payloadStr = params.get("payload");
  if (!payloadStr) {
    return new Response("missing payload", { status: 400 });
  }

  let payload: SlackInteractionPayload;
  try {
    payload = JSON.parse(payloadStr) as SlackInteractionPayload;
  } catch {
    return new Response("bad payload json", { status: 400 });
  }

  if (payload.type !== "block_actions") {
    console.log("[slack-interactions] ignoring payload type:", payload.type);
    return Response.json({});
  }

  const action = payload.actions?.[0];
  if (!action || action.action_id !== TOGGLE_TASK_ACTION_ID) {
    console.log(
      "[slack-interactions] ignoring action_id:",
      action?.action_id,
    );
    return Response.json({});
  }

  const channelId = payload.channel?.id;
  const messageTs = payload.message?.ts;
  if (!channelId || !messageTs) {
    console.warn("[slack-interactions] missing channel or message ts");
    return Response.json({});
  }

  const selectedIndices = new Set(
    (action.selected_options ?? [])
      .map((o) => Number(o.value))
      .filter((n) => Number.isInteger(n)),
  );

  console.log("[slack-interactions]", {
    type: payload.type,
    action_id: action.action_id,
    user: payload.user?.id,
    channel: channelId,
    message_ts: messageTs,
    selected: [...selectedIndices],
  });

  after(async () => {
    try {
      await processToggle(channelId, messageTs, selectedIndices);
    } catch (err) {
      console.error("[slack-interactions] async processing error:", err);
    }
  });

  return Response.json({});
}
