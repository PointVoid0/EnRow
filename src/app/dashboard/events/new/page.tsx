import Link from "next/link";
import { redirect } from "next/navigation";

import {
  EventEditorForm,
  type ManagedGroupOption,
} from "@/components/events/EventEditorForm";
import { createServerSupabaseClient } from "@/lib/supabase/server";

interface ManagedMembershipRow {
  role: string;
  groups: {
    id: string;
    name: string;
    slug: string;
    archived_at: string | null;
  } | null;
}

export default async function NewEventPage({
  searchParams,
}: {
  searchParams: Promise<{ groupId?: string }>;
}) {
  const { groupId: requestedGroupId } = await searchParams;
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login?next=/dashboard/events/new");
  }

  const { data: membershipRows } = await supabase
    .from("group_members")
    .select("role, groups(id, name, slug, archived_at)")
    .eq("user_id", user.id);

  const managedGroups: ManagedGroupOption[] = (
    (membershipRows ?? []) as unknown as ManagedMembershipRow[]
  )
    .filter(
      (row) =>
        (row.role === "OWNER" || row.role === "ADMIN") &&
        row.groups !== null &&
        row.groups.archived_at === null,
    )
    .map((row) => ({
      id: row.groups!.id,
      name: row.groups!.name,
      slug: row.groups!.slug,
    }));

  const defaultGroupId =
    requestedGroupId && managedGroups.some((g) => g.id === requestedGroupId)
      ? requestedGroupId
      : null;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-ink">Create event</h1>
          <p className="mt-1 text-sm text-muted">
            Start as a draft, configure tiers and venue pin, then publish when ready.
          </p>
        </div>
        <Link href="/dashboard" className="text-sm font-semibold text-accent hover:underline">
          Back to dashboard
        </Link>
      </div>

      <EventEditorForm managedGroups={managedGroups} defaultGroupId={defaultGroupId} />
    </div>
  );
}
