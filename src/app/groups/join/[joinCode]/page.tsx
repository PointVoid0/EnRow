import Link from "next/link";

import { GroupJoinClient, type PublicGroupPreview } from "@/components/groups/GroupJoinClient";
import { createServerSupabaseClient } from "@/lib/supabase/server";

interface PreviewRpcResult {
  id: string;
  slug: string;
  name: string;
  description: string;
  avatar_url: string | null;
  join_mode: "INSTANT" | "APPROVAL_REQUIRED";
  member_count: number;
  max_members: number | null;
}

export default async function GroupJoinCodePage({
  params,
}: {
  params: Promise<{ joinCode: string }>;
}) {
  const { joinCode } = await params;
  const normalizedCode = decodeURIComponent(joinCode).trim().toUpperCase();

  const supabase = await createServerSupabaseClient();
  const [{ data: rpcData }, { data: authData }] = await Promise.all([
    supabase.rpc("preview_group_by_join_code", { p_join_code: normalizedCode }),
    supabase.auth.getUser(),
  ]);

  const raw =
    rpcData && typeof rpcData === "object" ? (rpcData as unknown as PreviewRpcResult) : null;
  const group: PublicGroupPreview | null = raw
    ? {
        id: raw.id,
        slug: raw.slug,
        name: raw.name,
        description: raw.description,
        avatarUrl: raw.avatar_url,
        joinMode: raw.join_mode,
        memberCount: raw.member_count,
        maxMembers: raw.max_members,
      }
    : null;

  const signedIn = Boolean(authData.user);

  return (
    <div className="min-h-screen bg-canvas text-ink">
      <header className="border-b border-border bg-surface/95 backdrop-blur-xs">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3.5 sm:px-6">
          <Link
            href={signedIn ? "/dashboard" : "/"}
            className="text-base font-bold tracking-tight text-accent"
          >
            EnRow
          </Link>
          <Link
            href={signedIn ? "/dashboard/groups" : "/search"}
            className="text-sm font-medium text-muted hover:text-ink"
          >
            {signedIn ? "Groups Workspace" : "Explore Events"}
          </Link>
        </div>
      </header>

      <main className="px-4 py-12 sm:px-6">
        <GroupJoinClient joinCode={normalizedCode} signedIn={signedIn} group={group} />
      </main>
    </div>
  );
}
