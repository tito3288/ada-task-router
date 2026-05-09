@AGENTS.md

# ADA Task Router — Project Context

## What This Project Does

Processes incoming client emails for Alpha Dog Agency (ADA) and converts them into actionable Slack to-do lists, organized by client.

## The Flow

1. Bryan (or a teammate) receives a client email in Gmail (Google Workspace)
2. Bryan applies a Gmail label called "Process" to emails that should be turned into tasks
3. Zapier detects the label and POSTs the email content to this Next.js app at /api/email-processor
4. The endpoint:
   a. Validates the request (using ZAPIER_WEBHOOK_SECRET)
   b. Sends the email content to Claude (Anthropic API)
   c. Claude returns structured JSON: client identification, task summary, and a checklist of to-dos
   d. The endpoint queries Supabase (client_routing table) to find the matching Slack channel ID using fuzzy alias matching
   e. The endpoint posts the formatted task list to the correct Slack channel using the Slack Web API
   f. Promotional/non-actionable emails are filtered out and never reach Slack

## Tech Stack

- Next.js 14 (App Router)
- TypeScript
- Tailwind CSS
- Anthropic SDK (Claude Haiku for cost-effective parsing, Sonnet if needed for complex emails)
- Supabase (PostgreSQL database for client-to-channel routing)
- Slack Web API (chat:write, chat:write.public, channels:read scopes)
- Deployed to Railway

## Database Schema (Supabase project: ada-task-router)

Project URL: https://igudqtszhalibsabwxkd.supabase.co
Region: East US (North Virginia)

Table: client_routing
- id: uuid (primary key, auto)
- client_name: text (unique, e.g. "Drive & Shine")
- aliases: text[] (e.g. ["D&S", "driveandshine.com", "drive and shine"])
- slack_channel_id: text (e.g. "C0B2NDD8F4M")
- slack_channel_name: text (e.g. "tasks-drive-and-shine")
- is_active: boolean (default true)
- created_at: timestamp
- updated_at: timestamp (auto-updates via trigger)

Indexes: GIN index on aliases, btree on is_active.
Trigger: update_client_routing_updated_at auto-updates updated_at on row changes.

## Slack Configuration

- Workspace: Alpha Dog Agency
- Slack App Name: ADA Task Router
- Bot Token: stored in SLACK_BOT_TOKEN env var (xoxb-...)
- First channel set up: #tasks-drive-and-shine (ID: C0B2NDD8F4M)
- Channel naming convention: #tasks-{client-slug}

## Claude Prompt Strategy

The endpoint sends Claude:
- The email subject
- The email sender (name + address)
- The email body (cleaned of signatures/quoted replies if possible)
- A list of known active clients and their aliases (pulled from Supabase) so Claude can match accurately

Claude returns JSON with this shape:

{
  "is_actionable": boolean,
  "matched_client": string | null,    // must match a client_name from the active clients list
  "confidence": "high" | "medium" | "low",
  "summary": string,                  // 1–2 sentence summary
  "tasks": string[],                  // array of actionable items
  "reasoning": string                 // why this client was matched, or why it's not actionable
}

If is_actionable is false, the email is logged but not posted to Slack.
If confidence is low or matched_client is null, post to a fallback channel (TBD) for manual review.

## Slack Message Format

Each posted message should include:
- Email subject (as the message header)
- Sender name + email
- Short summary from Claude
- Checklist of tasks (using Slack checkbox formatting or plain bullet points with [ ] prefix)
- Footer with timestamp and original email link if available

## Roadmap

- Phase 1 (in progress): Get the basic flow working — email in, Claude parse, Slack post
- Phase 2: Add interactive Slack buttons (mark task complete, add comment, escalate)
- Phase 3: Track task history in Supabase (new table: tasks) so we can build analytics
- Phase 4: Maybe expose a simple dashboard for the team to see all open tasks across clients

## Bryan's Workflow

- Build prompts with Claude in chat (architect)
- Hand off to Claude Code (engineer) for implementation
- Bryan reviews, tests, deploys, and supervises

## Existing Clients to Eventually Add (after Drive & Shine)

- 816 Aesthetic Med Spa
- Rise'n Roll
- Kristine Newkirk
- Devon / Great Lakes Solar Power
- Plus other ADA clients as they come up
