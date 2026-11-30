import { NextResponse } from "next/server";
import { z } from "zod";
import {
  hasLivePaidEventsOrHolds,
  recordPayoutAudit,
  requirePayoutOwnerScope,
} from "@/lib/server/payouts/channels";
import { isOwnedPublicMediaUrl } from "@/lib/server/uploads/url-guard";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { updatePayoutChannelSchema } from "@/lib/validation/schemas";

const channelIdParamSchema = z.string().uuid();

type ChannelRow = {
  id: string;
  owner_user_id: string | null;
  group_id: string | null;
  provider: "GCASH" | "MAYA" | "MARIBANK" | "GOTYME" | "OTHER_EWALLET";
  label: string;
  account_name: string;
  account_number: string;
  qr_image_url: string;
  is_active: boolean;
};

async function loadOwnedChannelOrError(
  channelId: string,
  userId: string,
  admin: ReturnType<typeof createAdminSupabaseClient>,
): Promise<
  | { ok: true; channel: ChannelRow }
  | { ok: false; status: number; error: string }
> {
  const { data: existing, error } = await admin
    .from("payout_channels")
    .select(
      "id, owner_user_id, group_id, provider, label, account_name, account_number, qr_image_url, is_active",
    )
    .eq("id", channelId)
    .maybeSingle();

  if (error || !existing) {
    return { ok: false, status: 404, error: "Payout channel not found" };
  }

  if (existing.group_id) {
    const scopeCheck = await requirePayoutOwnerScope(userId, existing.group_id, admin);
    if (!scopeCheck.ok) {
      return scopeCheck;
    }
  } else if (existing.owner_user_id !== userId) {
    return {
      ok: false,
      status: 403,
      error: "Only the payout channel owner can update this channel",
    };
  }

  return { ok: true, channel: existing as ChannelRow };
}

async function hasOtherActiveChannel(
  existing: ChannelRow,
  admin: ReturnType<typeof createAdminSupabaseClient>,
): Promise<boolean> {
  const scopeCol = existing.group_id ? "group_id" : "owner_user_id";
  const scopeVal = existing.group_id ?? existing.owner_user_id;
  if (!scopeVal) {
    return false;
  }

  const { data } = await admin
    .from("payout_channels")
    .select("id")
    .eq(scopeCol, scopeVal)
    .neq("id", existing.id)
    .eq("is_active", true)
    .limit(1);

  return Boolean(data && data.length > 0);
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ channelId: string }> },
) {
  const { channelId: rawId } = await context.params;
  const idParsed = channelIdParamSchema.safeParse(rawId);
  if (!idParsed.success) {
    return NextResponse.json({ error: "Invalid payout channel ID" }, { status: 400 });
  }
  const channelId = idParsed.data;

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

  const parsed = updatePayoutChannelSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: z.flattenError(parsed.error) },
      { status: 400 },
    );
  }

  const admin = createAdminSupabaseClient();
  const owned = await loadOwnedChannelOrError(channelId, user.id, admin);
  if (!owned.ok) {
    return NextResponse.json({ error: owned.error }, { status: owned.status });
  }

  const existing = owned.channel;
  const input = parsed.data;

  if (
    input.qrImageUrl !== undefined &&
    input.qrImageUrl !== existing.qr_image_url &&
    !isOwnedPublicMediaUrl(input.qrImageUrl, "payout-qrs", user.id)
  ) {
    return NextResponse.json(
      { error: "Payout QR URL must point to a QR image uploaded by your account" },
      { status: 400 },
    );
  }

  if (input.isActive === false && existing.is_active) {
    const otherExists = await hasOtherActiveChannel(existing, admin);
    if (!otherExists) {
      const livePaid = await hasLivePaidEventsOrHolds(
        {
          hostId: existing.owner_user_id ?? user.id,
          groupId: existing.group_id,
        },
        admin,
      );
      if (livePaid) {
        return NextResponse.json(
          {
            error:
              "Cannot deactivate the last active payout channel while a published paid event or pending paid ticket exists",
          },
          { status: 409 },
        );
      }
    }
  }

  const { data: updated, error: updateErr } = await admin
    .from("payout_channels")
    .update({
      ...(input.provider !== undefined ? { provider: input.provider } : {}),
      ...(input.label !== undefined ? { label: input.label } : {}),
      ...(input.accountName !== undefined ? { account_name: input.accountName } : {}),
      ...(input.accountNumber !== undefined ? { account_number: input.accountNumber } : {}),
      ...(input.qrImageUrl !== undefined ? { qr_image_url: input.qrImageUrl } : {}),
      ...(input.isActive !== undefined ? { is_active: input.isActive } : {}),
      updated_at: new Date().toISOString(),
    })
    .eq("id", channelId)
    .select(
      "id, owner_user_id, group_id, provider, label, account_name, account_number, qr_image_url, is_active, created_at, updated_at",
    )
    .single();

  if (updateErr || !updated) {
    return NextResponse.json(
      { error: updateErr?.message ?? "Failed to update payout channel" },
      { status: 400 },
    );
  }

  let action: "UPDATED" | "DEACTIVATED" | "REACTIVATED" = "UPDATED";
  if (input.isActive === false && existing.is_active) {
    action = "DEACTIVATED";
  } else if (input.isActive === true && !existing.is_active) {
    action = "REACTIVATED";
  }

  await recordPayoutAudit(
    {
      payoutChannelId: channelId,
      ownerUserId: existing.owner_user_id,
      groupId: existing.group_id,
      actorUserId: user.id,
      action,
      previousSnapshot: {
        provider: existing.provider,
        label: existing.label,
        account_name: existing.account_name,
        account_number: existing.account_number,
        qr_image_url: existing.qr_image_url,
        is_active: existing.is_active,
      },
      newSnapshot: {
        provider: updated.provider,
        label: updated.label,
        account_name: updated.account_name,
        account_number: updated.account_number,
        qr_image_url: updated.qr_image_url,
        is_active: updated.is_active,
      },
    },
    admin,
  );

  return NextResponse.json({ channel: updated });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ channelId: string }> },
) {
  const { channelId: rawId } = await context.params;
  const idParsed = channelIdParamSchema.safeParse(rawId);
  if (!idParsed.success) {
    return NextResponse.json({ error: "Invalid payout channel ID" }, { status: 400 });
  }
  const channelId = idParsed.data;

  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  const admin = createAdminSupabaseClient();
  const owned = await loadOwnedChannelOrError(channelId, user.id, admin);
  if (!owned.ok) {
    return NextResponse.json({ error: owned.error }, { status: owned.status });
  }

  const existing = owned.channel;
  if (!existing.is_active) {
    return NextResponse.json({ channel: existing });
  }

  const otherExists = await hasOtherActiveChannel(existing, admin);
  if (!otherExists) {
    const livePaid = await hasLivePaidEventsOrHolds(
      {
        hostId: existing.owner_user_id ?? user.id,
        groupId: existing.group_id,
      },
      admin,
    );
    if (livePaid) {
      return NextResponse.json(
        {
          error:
            "Cannot deactivate the last active payout channel while a published paid event or pending paid ticket exists",
        },
        { status: 409 },
      );
    }
  }

  const { data: deactivated, error: updateErr } = await admin
    .from("payout_channels")
    .update({
      is_active: false,
      updated_at: new Date().toISOString(),
    })
    .eq("id", channelId)
    .select(
      "id, owner_user_id, group_id, provider, label, account_name, account_number, qr_image_url, is_active, created_at, updated_at",
    )
    .single();

  if (updateErr || !deactivated) {
    return NextResponse.json(
      { error: updateErr?.message ?? "Failed to deactivate payout channel" },
      { status: 400 },
    );
  }

  await recordPayoutAudit(
    {
      payoutChannelId: channelId,
      ownerUserId: existing.owner_user_id,
      groupId: existing.group_id,
      actorUserId: user.id,
      action: "DEACTIVATED",
      previousSnapshot: {
        provider: existing.provider,
        label: existing.label,
        is_active: existing.is_active,
      },
      newSnapshot: {
        provider: deactivated.provider,
        label: deactivated.label,
        is_active: deactivated.is_active,
      },
    },
    admin,
  );

  return NextResponse.json({ channel: deactivated });
}
