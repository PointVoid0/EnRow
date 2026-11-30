import { NextResponse } from "next/server";
import { z } from "zod";
import {
  recordPayoutAudit,
  requirePayoutOwnerScope,
} from "@/lib/server/payouts/channels";
import { isOwnedPublicMediaUrl } from "@/lib/server/uploads/url-guard";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createPayoutChannelSchema } from "@/lib/validation/schemas";

const groupIdQuerySchema = z.string().uuid().optional();

export async function GET(request: Request) {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const rawGroupId = searchParams.get("groupId")?.trim() || undefined;
  const parsedGroupId = groupIdQuerySchema.safeParse(rawGroupId);
  if (!parsedGroupId.success) {
    return NextResponse.json({ error: "Invalid group ID" }, { status: 400 });
  }
  const groupId = parsedGroupId.data ?? null;

  const admin = createAdminSupabaseClient();
  let role: "OWNER" | "ADMIN" = "OWNER";

  if (groupId) {
    const { data: membership } = await admin
      .from("group_members")
      .select("role")
      .eq("group_id", groupId)
      .eq("user_id", user.id)
      .maybeSingle();

    if (!membership || (membership.role !== "OWNER" && membership.role !== "ADMIN")) {
      return NextResponse.json(
        { error: "Only Group Owners or Admins can view group payout channels" },
        { status: 403 },
      );
    }
    role = membership.role;
  }

  let channelsQuery = admin
    .from("payout_channels")
    .select(
      "id, owner_user_id, group_id, provider, label, account_name, account_number, qr_image_url, is_active, created_at, updated_at",
    )
    .order("is_active", { ascending: false })
    .order("created_at", { ascending: false });

  if (groupId) {
    channelsQuery = channelsQuery.eq("group_id", groupId);
  } else {
    channelsQuery = channelsQuery.eq("owner_user_id", user.id).is("group_id", null);
  }

  const { data: channels, error: channelsErr } = await channelsQuery;
  if (channelsErr) {
    return NextResponse.json({ error: channelsErr.message }, { status: 500 });
  }

  let auditLogs: Array<{
    id: string;
    payout_channel_id: string | null;
    actor_user_id: string;
    action: string;
    previous_snapshot: unknown;
    new_snapshot: unknown;
    created_at: string;
  }> = [];

  if (role === "OWNER") {
    let logsQuery = admin
      .from("payout_audit_logs")
      .select(
        "id, payout_channel_id, actor_user_id, action, previous_snapshot, new_snapshot, created_at",
      )
      .order("created_at", { ascending: false })
      .limit(50);

    if (groupId) {
      logsQuery = logsQuery.eq("group_id", groupId);
    } else {
      logsQuery = logsQuery.eq("owner_user_id", user.id).is("group_id", null);
    }

    const { data: logs } = await logsQuery;
    auditLogs = logs ?? [];
  }

  return NextResponse.json({
    role,
    canManage: role === "OWNER",
    channels: channels ?? [],
    auditLogs,
  });
}

export async function POST(request: Request) {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = createPayoutChannelSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: z.flattenError(parsed.error) },
      { status: 400 },
    );
  }

  const input = parsed.data;
  const admin = createAdminSupabaseClient();
  const scopeCheck = await requirePayoutOwnerScope(user.id, input.groupId ?? null, admin);
  if (!scopeCheck.ok) {
    return NextResponse.json({ error: scopeCheck.error }, { status: scopeCheck.status });
  }

  if (!isOwnedPublicMediaUrl(input.qrImageUrl, "payout-qrs", user.id)) {
    return NextResponse.json(
      { error: "Payout QR URL must point to a QR image uploaded by your account" },
      { status: 400 },
    );
  }

  const { data: created, error: insertErr } = await admin
    .from("payout_channels")
    .insert({
      owner_user_id: scopeCheck.ownerUserId,
      group_id: scopeCheck.groupId,
      provider: input.provider,
      label: input.label,
      account_name: input.accountName,
      account_number: input.accountNumber,
      qr_image_url: input.qrImageUrl,
      is_active: true,
      created_by: user.id,
    })
    .select(
      "id, owner_user_id, group_id, provider, label, account_name, account_number, qr_image_url, is_active, created_at, updated_at",
    )
    .single();

  if (insertErr || !created) {
    return NextResponse.json(
      { error: insertErr?.message ?? "Failed to create payout channel" },
      { status: 400 },
    );
  }

  await recordPayoutAudit(
    {
      payoutChannelId: created.id,
      ownerUserId: scopeCheck.ownerUserId,
      groupId: scopeCheck.groupId,
      actorUserId: user.id,
      action: "CREATED",
      newSnapshot: {
        provider: created.provider,
        label: created.label,
        account_name: created.account_name,
        account_number: created.account_number,
        qr_image_url: created.qr_image_url,
        is_active: created.is_active,
      },
    },
    admin,
  );

  return NextResponse.json({ channel: created }, { status: 201 });
}
