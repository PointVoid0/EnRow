import { NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const query = (url.searchParams.get("q") ?? "").trim().slice(0, 80);

  if (query.length < 2) {
    return NextResponse.json({ events: [], organizers: [], groups: [] }, { status: 200 });
  }

  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.rpc("search_public_directory", {
    p_query: query,
    p_limit: 12,
  });

  if (error || !data || typeof data !== "object" || Array.isArray(data)) {
    return NextResponse.json({ error: "Search failed" }, { status: 500 });
  }

  const record = data as Record<string, unknown>;
  return NextResponse.json(
    {
      events: Array.isArray(record.events) ? record.events : [],
      organizers: Array.isArray(record.organizers) ? record.organizers : [],
      groups: Array.isArray(record.groups) ? record.groups : [],
    },
    { status: 200 },
  );
}
