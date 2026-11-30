import { notFound } from "next/navigation";
import { GatePinUnlockForm } from "@/components/scanner/GatePinUnlockForm";
import { hashOpaqueToken } from "@/lib/server/crypto/gate-pass";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export default async function ScanPassUnlockPage({
  params,
}: {
  params: Promise<{ passToken: string }>;
}) {
  const { passToken } = await params;
  const passTokenHash = hashOpaqueToken(passToken);
  const admin = createAdminSupabaseClient();

  const { data: passRow } = await admin
    .from("gate_passes")
    .select("id, label, revoked_at, valid_until, events!inner ( title )")
    .eq("pass_token_hash", passTokenHash)
    .maybeSingle();

  if (!passRow) {
    notFound();
  }

  const evt = Array.isArray(passRow.events) ? passRow.events[0] : passRow.events;

  return (
    <main className="flex min-h-screen items-center justify-center bg-gate-bg px-4 py-12">
      <GatePinUnlockForm
        passToken={passToken}
        eventTitle={evt?.title ?? "EnRow Event"}
        gateLabel={passRow.label}
      />
    </main>
  );
}
