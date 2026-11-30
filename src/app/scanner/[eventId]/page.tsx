import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { GateScannerClient } from "@/components/scanner/GateScannerClient";
import { authorizeScannerForEvent } from "@/lib/server/auth/scanner-auth";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const eventIdSchema = z.string().uuid();

export default async function ScannerEventPage({
  params,
}: {
  params: Promise<{ eventId: string }>;
}) {
  const { eventId: rawEventId } = await params;
  const parsedEventId = eventIdSchema.safeParse(rawEventId);
  if (!parsedEventId.success) {
    notFound();
  }
  const eventId = parsedEventId.data;

  const auth = await authorizeScannerForEvent(eventId);
  if (!auth.ok) {
    if (auth.status === 401) {
      redirect("/login");
    }
    return (
      <main className="flex min-h-screen items-center justify-center bg-gate-bg px-4 py-12 text-slate-100">
        <div className="w-full max-w-md rounded-2xl border border-gate-border bg-gate-surface p-8 text-center">
          <p className="font-mono text-xs font-semibold tracking-wide text-red-400 uppercase">
            Scanner access denied
          </p>
          <h1 className="mt-2 text-xl font-bold text-white">
            Gate session inactive or unauthorized
          </h1>
          <p className="mt-2 text-sm text-slate-300">{auth.reason}</p>
          <div className="mt-6 flex justify-center gap-3">
            <Link
              href="/dashboard"
              className="enrow-pressable rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-white hover:bg-accent-hover"
            >
              Dashboard
            </Link>
            <Link
              href="/"
              className="enrow-pressable rounded-xl border border-gate-border bg-gate-bg px-4 py-2.5 text-sm font-semibold text-slate-200 hover:bg-slate-800"
            >
              Home
            </Link>
          </div>
        </div>
      </main>
    );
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

  const backHref =
    auth.role === "HOST"
      ? `/dashboard/events/${eventRow.id}`
      : auth.role === "SCANNER"
        ? "/dashboard"
        : "/";

  return (
    <GateScannerClient
      eventId={eventRow.id}
      eventTitle={eventRow.title}
      initialCheckedIn={checkedInCount ?? 0}
      totalIssued={totalValidCount ?? 0}
      actorLabel={auth.actorLabel}
      backHref={backHref}
    />
  );
}
