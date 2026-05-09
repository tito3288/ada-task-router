import { createClient } from "@supabase/supabase-js";
import type { ClientRouting } from "@/lib/types";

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
