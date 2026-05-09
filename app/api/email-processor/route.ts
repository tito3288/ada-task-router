// POST /api/email-processor
// Receives forwarded email payloads from Zapier, parses them with Claude,
// matches the client via Supabase, and posts a task list to the right Slack channel.
// This is a stub — real logic lands in the next pass.

export async function POST(_request: Request) {
  return Response.json({ ok: true, status: "stub" }, { status: 200 });
}
