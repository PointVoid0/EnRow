import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import {
  PayoutChannelsManager,
  type PayoutAuditItem,
  type PayoutChannelItem,
} from "@/components/payouts/PayoutChannelsManager";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { groupSlugSchema } from "@/lib/validation/schemas";

export const dynamic = "force-dynamic";

export default async function GroupPayoutsPage({
  params,
}: {
  params: Promise<{ groupSlug: string }>;
}) {
  const { groupSlug: rawKey } = await params;
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect(`/login?next=${encodeURIComponent(`/dashboard/groups/${rawKey}/payouts`)}`);
  }

  const slugParsed = groupSlugSchema.safeParse(rawKey.toLowerCase());
  if (!slugParsed.success) {
    notFound();
  }

  const admin = createAdminSupabaseClient();
  const { data: group } = await admin
    .from("groups")
    .select("id, name, slug")
    .eq("slug", slugParsed.data)
    .maybeSingle();

  if (!group) {
    notFound();
  }

  const { data: membership } = await admin
    .from("group_members")
    .select("role")
    .eq("group_id", group.id)
    .eq("user_id", user.id)
    .maybeSingle();

  if (!membership || (membership.role !== "OWNER" && membership.role !== "ADMIN")) {
    redirect(`/dashboard/groups/${group.slug}`);
  }

  const isOwner = membership.role === "OWNER";

  const [{ data: channels }, { data: auditLogs }] = await Promise.all([
    admin
      .from("payout_channels")
      .select(
        "id, provider, label, account_name, account_number, qr_image_url, is_active, created_at",
      )
      .eq("group_id", group.id)
      .order("is_active", { ascending: false })
      .order("created_at", { ascending: false }),
    isOwner
      ? admin
          .from("payout_audit_logs")
          .select(
            "id, payout_channel_id, actor_user_id, action, previous_snapshot, new_snapshot, created_at",
          )
          .eq("group_id", group.id)
          .order("created_at", { ascending: false })
          .limit(50)
      : Promise.resolve({ data: [] }),
  ]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-ink">
            {group.name} — Payout Channels
          </h1>
          <p className="mt-1 text-sm text-muted">
            Group Owner-managed PH e-wallet receiving accounts attached automatically to paid group events.
          </p>
        </div>
        <Link
          href={`/dashboard/groups/${group.slug}`}
          className="text-sm font-semibold text-accent hover:underline"
        >
          Back to group
        </Link>
      </div>

      <PayoutChannelsManager
        groupId={group.id}
        canManage={isOwner}
        initialChannels={(channels ?? []) as PayoutChannelItem[]}
        initialAuditLogs={(auditLogs ?? []) as PayoutAuditItem[]}
      />
    </div>
  );
}
