import { redirect } from "next/navigation";
import {
  DashboardTabsClient,
  type DashboardEventItem,
} from "@/components/dashboard/DashboardTabsClient";
import { getUserWalletTickets } from "@/lib/server/tickets/wallet";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function DashboardHomePage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const { tab } = await searchParams;
  const initialTab = tab === "wallet" ? "wallet" : "events";

  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const { data: managedMemberships } = await supabase
    .from("group_members")
    .select("group_id, role")
    .eq("user_id", user.id);

  const managedGroupIds = (managedMemberships ?? [])
    .filter((m) => m.role === "OWNER" || m.role === "ADMIN")
    .map((m) => m.group_id);

  let eventsQuery = supabase
    .from("events")
    .select(
      "id, slug, title, status, visibility, group_id, starts_at, ends_at, timezone, venue_name, max_capacity, groups(name)",
    )
    .order("starts_at", { ascending: false });

  eventsQuery =
    managedGroupIds.length > 0
      ? eventsQuery.or(
          `and(host_id.eq.${user.id},group_id.is.null),group_id.in.(${managedGroupIds.join(",")})`,
        )
      : eventsQuery.eq("host_id", user.id).is("group_id", null);

  const [{ data: eventsRaw }, walletTickets] = await Promise.all([
    eventsQuery,
    getUserWalletTickets(user.id),
  ]);

  const events: DashboardEventItem[] = (eventsRaw ?? []).map((ev) => ({
    id: ev.id,
    slug: ev.slug,
    title: ev.title,
    status: ev.status,
    visibility: ev.visibility,
    groupName: (ev as { groups?: { name: string } | null }).groups?.name ?? null,
    startsAt: ev.starts_at,
    endsAt: ev.ends_at,
    timezone: ev.timezone,
    venueName: ev.venue_name,
  }));

  return (
    <DashboardTabsClient
      key={initialTab}
      initialTab={initialTab}
      events={events}
      upcomingTickets={walletTickets.upcoming}
      pastTickets={walletTickets.past}
    />
  );
}
