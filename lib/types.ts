// Shared types for the email -> Claude -> Slack pipeline.

export interface IncomingEmail {
  from_name: string;
  from_email: string;
  subject: string;
  body: string;
  received_at?: string;
  gmail_message_id?: string;
}

export interface ClientRouting {
  id: string;
  client_name: string;
  aliases: string[];
  slack_channel_id: string;
  slack_channel_name: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export type Confidence = "high" | "medium" | "low";

export interface ClaudeExtraction {
  is_actionable: boolean;
  matched_client: string | null;
  confidence: Confidence;
  summary: string;
  tasks: string[];
  reasoning: string;
}

export type ProcessingAction =
  | "posted_to_slack"
  | "filtered_non_actionable"
  | "no_client_match"
  | "error";

export interface ProcessingResult {
  success: boolean;
  action_taken: ProcessingAction;
  client_matched?: string;
  channel_id?: string;
  slack_message_ts?: string;
  error?: string;
  extraction?: ClaudeExtraction;
}

export interface Task {
  id: string;
  slack_message_ts: string;
  slack_channel_id: string;
  task_index: number;
  task_text: string;
  is_completed: boolean;
  client_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface SlackMessageRecord {
  id: string;
  slack_message_ts: string;
  slack_channel_id: string;
  client_id: string | null;
  email_subject: string;
  from_name: string;
  from_email: string;
  summary: string;
  confidence: Confidence;
  posted_at: string;
  created_at: string;
  updated_at: string;
}
