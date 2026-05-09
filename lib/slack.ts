import { WebClient } from "@slack/web-api";

// Stub: shared Slack Web API client. Bot token scopes:
// chat:write, chat:write.public, channels:read.
export const slack = new WebClient(process.env.SLACK_BOT_TOKEN);
