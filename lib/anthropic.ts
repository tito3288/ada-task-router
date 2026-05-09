import Anthropic from "@anthropic-ai/sdk";

// Stub: shared Anthropic client. Real prompt logic lives in the route handler.
export const anthropic = new Anthropic({
  apiKey: process.env.ANTHROPIC_API_KEY,
});
