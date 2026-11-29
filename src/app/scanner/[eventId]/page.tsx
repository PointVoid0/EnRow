import { redirect } from "next/navigation";
import { GateScannerClient } from "@/components/scanner/GateScannerClient";
import { authorizeScannerForEvent } from "@/lib/server/auth/scanner-auth";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export default async function ScannerEventPage({
  params,
}: {
  params: Promise<{ eventId: string }>;
}) {
  const { eventId } = await params;
  const auth = await authorizeScannerForEvent(eventId);
  if (!auth.ok) {
    redirect("/login");
  }

  const admin = createAdminSupabaseClient();
  const { data: eventRow } = await admin
    .from("events")
    .select("id, title")
    .eq("id", eventId)
    .maybeSingle();

  if (!eventRow) {
    redirect("/dashboard");
  }

  const [{ count: checkedInCount }, { count: totalValidCount }] = await Promise.all([
    admin
      .from("tickets")
      .select("id", { count: "exact", head: true })
      .eq("event_id", eventId)
      .eq("status", "CHECKED_IN"),
    admin
      .from("tickets")
      .select("id", { count: "exact", head: true })
      .eq("event_id", eventId)
      .in("status", ["ISSUED", "CHECKED_IN"]),
  ]);

  return (
    <GateScannerClient
      eventId={eventRow.id}
      eventTitle={eventRow.title}
      initialCheckedIn={checkedInCount ?? 0}
      totalIssued={totalValidCount ?? 0}
      actorLabel={auth.actorLabel}
    />
  );
}
