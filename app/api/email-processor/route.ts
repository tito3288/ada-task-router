// POST /api/email-processor
// Receives forwarded email payloads from Zapier, parses them with Claude,
// matches the client via Supabase, and posts a task list to the right Slack channel.

import { extractTasksFromEmail } from "@/lib/anthropic";
import {
  findClientByName,
  getActiveClients,
  insertSlackMessage,
  insertTasks,
} from "@/lib/supabase";
import { postTaskListToSlack } from "@/lib/slack";
import type { IncomingEmail, ProcessingResult } from "@/lib/types";

const REQUIRED_FIELDS = ["from_name", "from_email", "subject", "body"] as const;

function unauthorized(): Response {
  return Response.json(
    { success: false, error: "Unauthorized" },
    { status: 401 },
  );
}

function checkSecret(request: Request): boolean {
  const expected = process.env.ZAPIER_WEBHOOK_SECRET;
  if (!expected) return false;

  const headerSecret = request.headers.get("x-zapier-secret");
  if (headerSecret && headerSecret === expected) return true;

  const url = new URL(request.url);
  const querySecret = url.searchParams.get("secret");
  return querySecret === expected;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

export async function POST(request: Request): Promise<Response> {
  try {
    if (!checkSecret(request)) {
      return unauthorized();
    }

    let payload: unknown;
    try {
      payload = await request.json();
    } catch {
      return Response.json(
        { success: false, error: "Invalid JSON body" },
        { status: 400 },
      );
    }

    const obj = (payload ?? {}) as Record<string, unknown>;
    const missing = REQUIRED_FIELDS.filter((field) => !isNonEmptyString(obj[field]));
    if (missing.length > 0) {
      return Response.json(
        { success: false, error: "Missing required fields", missing },
        { status: 400 },
      );
    }

    const email: IncomingEmail = {
      from_name: obj.from_name as string,
      from_email: obj.from_email as string,
      subject: obj.subject as string,
      body: obj.body as string,
      received_at: typeof obj.received_at === "string" ? obj.received_at : undefined,
      gmail_message_id:
        typeof obj.gmail_message_id === "string" ? obj.gmail_message_id : undefined,
    };

    console.log(
      `[email-processor] received: "${email.subject}" from ${email.from_name} <${email.from_email}>`,
    );

    const clients = await getActiveClients();
    console.log(`[email-processor] loaded ${clients.length} active clients`);

    const extraction = await extractTasksFromEmail(email, clients);
    console.log("[email-processor] extraction:", extraction);

    if (!extraction.is_actionable) {
      const result: ProcessingResult = {
        success: true,
        action_taken: "filtered_non_actionable",
        extraction,
      };
      return Response.json(result, { status: 200 });
    }

    if (extraction.matched_client === null) {
      const result: ProcessingResult = {
        success: true,
        action_taken: "no_client_match",
        extraction,
      };
      return Response.json(result, { status: 200 });
    }

    const client = findClientByName(extraction.matched_client, clients);
    if (!client) {
      console.warn(
        `[email-processor] Claude matched "${extraction.matched_client}" but no client found in DB`,
      );
      const result: ProcessingResult = {
        success: true,
        action_taken: "no_client_match",
        extraction,
        error: "Client matched by Claude but not found in database",
      };
      return Response.json(result, { status: 200 });
    }

    console.log(
      `[email-processor] matched client: ${client.client_name} → channel ${client.slack_channel_id}`,
    );

    const { ts, taskTexts } = await postTaskListToSlack(
      client.slack_channel_id,
      email,
      extraction,
    );
    console.log(`[email-processor] posted to Slack ts=${ts}`);

    try {
      await insertSlackMessage({
        slack_message_ts: ts,
        slack_channel_id: client.slack_channel_id,
        client_id: client.id,
        email_subject: email.subject,
        from_name: email.from_name,
        from_email: email.from_email,
        summary: extraction.summary,
        confidence: extraction.confidence,
      });
      if (taskTexts.length > 0) {
        await insertTasks(
          taskTexts.map((task_text, task_index) => ({
            slack_message_ts: ts,
            slack_channel_id: client.slack_channel_id,
            task_index,
            task_text,
            is_completed: false,
            client_id: client.id,
          })),
        );
      }
      console.log(
        `[email-processor] persisted message + ${taskTexts.length} task rows`,
      );
    } catch (persistErr) {
      console.error(
        "[email-processor] tasks insert failed, message will not have persistent state:",
        persistErr,
      );
    }

    const result: ProcessingResult = {
      success: true,
      action_taken: "posted_to_slack",
      client_matched: client.client_name,
      channel_id: client.slack_channel_id,
      slack_message_ts: ts,
      extraction,
    };
    return Response.json(result, { status: 200 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    console.error("[email-processor] error:", err);
    const result: ProcessingResult = {
      success: false,
      action_taken: "error",
      error: message,
    };
    return Response.json(result, { status: 500 });
  }
}
