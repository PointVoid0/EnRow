import Link from "next/link";
import { redirect } from "next/navigation";
import {
  PayoutChannelsManager,
  type PayoutAuditItem,
  type PayoutChannelItem,
} from "@/components/payouts/PayoutChannelsManager";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function SoloPayoutsPage() {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login?next=/dashboard/payouts");
  }

  const admin = createAdminSupabaseClient();
  const [{ data: channels }, { data: auditLogs }] = await Promise.all([
    admin
      .from("payout_channels")
      .select(
        "id, provider, label, account_name, account_number, qr_image_url, is_active, created_at",
      )
      .eq("owner_user_id", user.id)
      .is("group_id", null)
      .order("is_active", { ascending: false })
      .order("created_at", { ascending: false }),
    admin
      .from("payout_audit_logs")
      .select(
        "id, payout_channel_id, actor_user_id, action, previous_snapshot, new_snapshot, created_at",
      )
      .eq("owner_user_id", user.id)
      .is("group_id", null)
      .order("created_at", { ascending: false })
      .limit(50),
  ]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-ink">
            Personal E-Wallet Payout Channels
          </h1>
          <p className="mt-1 text-sm text-muted">
            Configure your GCash, Maya, MariBank, or GoTyme QR accounts for solo hosted paid events.
          </p>
        </div>
        <Link href="/dashboard" className="text-sm font-semibold text-accent hover:underline">
          Back to dashboard
        </Link>
      </div>

      <PayoutChannelsManager
        groupId={null}
        canManage={true}
        initialChannels={(channels ?? []) as PayoutChannelItem[]}
        initialAuditLogs={(auditLogs ?? []) as PayoutAuditItem[]}
      />
    </div>
  );
}
