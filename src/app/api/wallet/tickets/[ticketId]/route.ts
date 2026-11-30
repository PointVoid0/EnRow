import { NextResponse } from "next/server";
import { z } from "zod";
import { getUserWalletTicketById } from "@/lib/server/tickets/wallet";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const uuidSchema = z.string().uuid();

export async function GET(
  _request: Request,
  context: { params: Promise<{ ticketId: string }> },
) {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  const { ticketId } = await context.params;
  const parsedId = uuidSchema.safeParse(ticketId);
  if (!parsedId.success) {
    return NextResponse.json({ error: "Ticket not found" }, { status: 404 });
  }

  const ticket = await getUserWalletTicketById(user.id, parsedId.data);
  if (!ticket) {
    return NextResponse.json({ error: "Ticket not found" }, { status: 404 });
  }

  return NextResponse.json({ ticket }, { status: 200 });
}
