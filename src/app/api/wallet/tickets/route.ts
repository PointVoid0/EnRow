import { NextResponse } from "next/server";
import { getUserWalletTickets } from "@/lib/server/tickets/wallet";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export async function GET() {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  const wallet = await getUserWalletTickets(user.id);
  return NextResponse.json(wallet, { status: 200 });
}
