// Shared types for the email -> Claude -> Slack pipeline.

export interface IncomingEmail {
  subject: string;
  fromName: string;
  fromAddress: string;
  body: string;
  receivedAt?: string;
  messageUrl?: string;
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
