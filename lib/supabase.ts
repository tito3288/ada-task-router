import { createClient } from "@supabase/supabase-js";
import type {
  ClientRouting,
  Confidence,
  SlackMessageRecord,
  Task,
} from "@/lib/types";

// Server-side Supabase client using the service role key.
// Never import this from a client component.
export const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
  process.env.SUPABASE_SERVICE_ROLE_KEY ?? "",
  { auth: { persistSession: false } },
);

export async function getActiveClients(): Promise<ClientRouting[]> {
  const { data, error } = await supabaseAdmin
    .from("client_routing")
    .select("*")
    .eq("is_active", true);

  if (error) {
    throw new Error(`Failed to fetch active clients: ${error.message}`);
  }

  return (data ?? []) as ClientRouting[];
}

export function findClientByName(
  matchedName: string,
  allClients: ClientRouting[],
): ClientRouting | null {
  const needle = matchedName.trim().toLowerCase();
  if (!needle) return null;

  for (const client of allClients) {
    if (client.client_name.trim().toLowerCase() === needle) {
      return client;
    }
    for (const alias of client.aliases ?? []) {
      if (alias.trim().toLowerCase() === needle) {
        return client;
      }
    }
  }

  return null;
}

function asConfidence(value: unknown): Confidence {
  return value === "high" || value === "medium" || value === "low"
    ? value
    : "low";
}

function rowToSlackMessage(row: Record<string, unknown>): SlackMessageRecord {
  return {
    id: String(row.id),
    slack_message_ts: String(row.slack_message_ts),
    slack_channel_id: String(row.slack_channel_id),
    client_id: row.client_id == null ? null : String(row.client_id),
    email_subject: String(row.email_subject),
    from_name: String(row.from_name),
    from_email: String(row.from_email),
    summary: String(row.summary),
    confidence: asConfidence(row.confidence),
    posted_at: String(row.posted_at),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

export async function insertSlackMessage(
  row: Omit<
    SlackMessageRecord,
    "id" | "posted_at" | "created_at" | "updated_at"
  >,
): Promise<SlackMessageRecord> {
  const { data, error } = await supabaseAdmin
    .from("slack_messages")
    .insert(row)
    .select()
    .single();

  if (error) {
    throw new Error(`Failed to insert slack_messages row: ${error.message}`);
  }

  return rowToSlackMessage(data as Record<string, unknown>);
}

export async function getSlackMessage(
  channelId: string,
  messageTs: string,
): Promise<SlackMessageRecord | null> {
  const { data, error } = await supabaseAdmin
    .from("slack_messages")
    .select("*")
    .eq("slack_channel_id", channelId)
    .eq("slack_message_ts", messageTs)
    .maybeSingle();

  if (error) {
    throw new Error(`Failed to fetch slack_messages row: ${error.message}`);
  }

  if (!data) return null;
  return rowToSlackMessage(data as Record<string, unknown>);
}

export async function insertTasks(
  rows: Omit<Task, "id" | "created_at" | "updated_at">[],
): Promise<Task[]> {
  if (rows.length === 0) return [];

  const { data, error } = await supabaseAdmin
    .from("tasks")
    .insert(rows)
    .select();

  if (error) {
    throw new Error(`Failed to insert tasks: ${error.message}`);
  }

  return (data ?? []) as Task[];
}

export async function getTasksForMessage(
  channelId: string,
  messageTs: string,
): Promise<Task[]> {
  const { data, error } = await supabaseAdmin
    .from("tasks")
    .select("*")
    .eq("slack_channel_id", channelId)
    .eq("slack_message_ts", messageTs)
    .order("task_index", { ascending: true });

  if (error) {
    throw new Error(`Failed to fetch tasks: ${error.message}`);
  }

  return (data ?? []) as Task[];
}

export async function toggleTaskCompletion(
  channelId: string,
  messageTs: string,
  taskIndex: number,
): Promise<Task> {
  const { data: current, error: readError } = await supabaseAdmin
    .from("tasks")
    .select("is_completed")
    .eq("slack_channel_id", channelId)
    .eq("slack_message_ts", messageTs)
    .eq("task_index", taskIndex)
    .single();

  if (readError) {
    throw new Error(`Failed to read task for toggle: ${readError.message}`);
  }

  const next = !(current as { is_completed: boolean }).is_completed;

  const { data, error } = await supabaseAdmin
    .from("tasks")
    .update({ is_completed: next })
    .eq("slack_channel_id", channelId)
    .eq("slack_message_ts", messageTs)
    .eq("task_index", taskIndex)
    .select()
    .single();

  if (error) {
    throw new Error(`Failed to toggle task: ${error.message}`);
  }

  return data as Task;
}
