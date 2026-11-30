import { Calendar, CheckCircle2, Clock, MapPin, Users } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { GuestCheckoutForm, type PublicTierOption } from "@/components/events/GuestCheckoutForm";
import { TicketRecoveryModal } from "@/components/events/TicketRecoveryModal";
import { VenueMap } from "@/components/maps/VenueMap";
import { Badge } from "@/components/ui/Badge";
import { buildOsmMapUrl, formatEventTimeRange, isTimestampInPast } from "@/lib/domain/formatters";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function PublicEventPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const supabase = await createServerSupabaseClient();
  const admin = createAdminSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { data: eventRow } = await supabase
    .from("events")
    .select("*")
    .eq("slug", slug)
    .in("status", ["PUBLISHED", "REGISTRATION_CLOSED", "COMPLETED", "CANCELLED"])
    .in("visibility", ["PUBLIC", "UNLISTED", "GROUP_ONLY"])
    .maybeSingle();

  if (!eventRow) {
    notFound();
  }

  const hostingGroup = eventRow.group_id
    ? (
        await admin
          .from("groups")
          .select("name, slug")
          .eq("id", eventRow.group_id)
          .maybeSingle()
      ).data
    : null;

  if (user) {
    try {
      await supabase.rpc("link_verified_guest_tickets");
    } catch {
      // Non-blocking best-effort ticket linking before checking existing ticket
    }
  }

  const [{ data: existingTicket }, { data: profileRow }] = await Promise.all([
    user
      ? supabase
          .from("tickets")
          .select("id, ticket_code, status, ticket_tiers ( name )")
          .eq("event_id", eventRow.id)
          .eq("user_id", user.id)
          .in("status", [
            "ISSUED",
            "CHECKED_IN",
            "PENDING_PAYMENT",
            "PENDING_VERIFICATION",
            "PENDING_APPROVAL",
          ])
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    user
      ? supabase.from("profiles").select("full_name").eq("id", user.id).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  const metaFullName =
    typeof user?.user_metadata?.full_name === "string" ? user.user_metadata.full_name : "";
  const prefillFullName = profileRow?.full_name?.trim() || metaFullName.trim() || null;
  const prefillEmail = user?.email ?? null;

  const existingTierName = existingTicket
    ? Array.isArray(existingTicket.ticket_tiers)
      ? existingTicket.ticket_tiers[0]?.name
      : (existingTicket.ticket_tiers as { name?: string } | null)?.name
    : null;

  const [{ data: availabilityRaw }, { data: tierPriceRows }] = await Promise.all([
    supabase.rpc("get_event_availability", {
      p_event_id: eventRow.id,
    }),
    supabase
      .from("ticket_tiers")
      .select("id, price_centavos")
      .eq("event_id", eventRow.id)
      .eq("is_active", true),
  ]);

  const priceByTierId = new Map(
    (tierPriceRows ?? []).map((row) => [row.id, row.price_centavos ?? 0]),
  );

  const availability = availabilityRaw as {
    remaining_seats: number | null;
    is_sold_out: boolean;
    tiers: PublicTierOption[];
  } | null;

  const tiers = (availability?.tiers ?? []).map((t) => ({
    ...t,
    price_centavos: priceByTierId.get(t.tier_id) ?? t.price_centavos ?? 0,
  }));
  const allTiersFull =
    tiers.length > 0 &&
    tiers.every((t) => t.remaining_seats !== null && t.remaining_seats <= 0);
  const isSoldOut = (availability?.is_sold_out ?? false) || allTiersFull;
  const schedule = formatEventTimeRange(
    eventRow.starts_at,
    eventRow.ends_at,
    eventRow.timezone,
  );
  const osmUrl =
    eventRow.venue_lat !== null && eventRow.venue_lng !== null
      ? buildOsmMapUrl(eventRow.venue_lat, eventRow.venue_lng)
      : null;

  const isEnded = isTimestampInPast(eventRow.ends_at);
  const canRegister =
    eventRow.status === "PUBLISHED" && !isSoldOut && !isEnded && tiers.length > 0;

  return (
    <div className="min-h-screen text-ink">
      <header className="enrow-frost-header sticky top-0 z-30">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
          <Link href={user ? "/dashboard" : "/"} className="text-sm font-bold text-accent">
            EnRow — Verified Event Ticketing &amp; Fast Check-In
          </Link>
          <nav className="flex flex-wrap items-center gap-3 text-sm font-medium">
            <Link href="/events" className="text-ink hover:text-accent">
              Events
            </Link>
            <Link href="/search" className="text-ink hover:text-accent">
              Search
            </Link>
            {user ? (
              <>
                <Link href="/dashboard?tab=wallet" className="text-ink hover:text-accent">
                  Ticket Wallet
                </Link>
                <Link
                  href="/dashboard"
                  className="enrow-pressable rounded-lg border border-border bg-surface px-3 py-1.5 text-xs font-semibold text-ink hover:bg-subtle"
                >
                  Dashboard
                </Link>
              </>
            ) : (
              <Link
                href={`/login?next=${encodeURIComponent(`/e/${eventRow.slug}`)}`}
                className="enrow-pressable rounded-lg border border-accent bg-accent px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-accent-hover"
              >
                Sign in
              </Link>
            )}
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-4 py-8 sm:px-6 sm:py-12">
        {eventRow.status === "CANCELLED" && (
          <div
            role="alert"
            className="mb-6 rounded-xl border border-red-200 bg-red-50 p-5 text-red-900"
          >
            <p className="text-base font-bold">This event has been cancelled</p>
            <p className="mt-1 text-sm">
              Registration is closed and existing tickets are no longer valid for gate check-in.
            </p>
          </div>
        )}

        <div className="grid gap-8 lg:grid-cols-[1fr_1.05fr]">
          <section className="space-y-6">
            <div>
              {eventRow.banner_url && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={eventRow.banner_url}
                  alt={eventRow.title}
                  className="mb-5 h-52 w-full rounded-2xl border border-border object-cover sm:h-64"
                />
              )}
              <div className="flex flex-wrap items-center gap-2">
                {eventRow.visibility === "GROUP_ONLY" && (
                  <Badge tone="blue">Group Members Only</Badge>
                )}
                {hostingGroup && (
                  <Link
                    href={`/groups/${hostingGroup.slug}`}
                    className="inline-flex items-center rounded-full border border-border bg-surface px-2.5 py-0.5 text-xs font-semibold text-ink hover:border-accent hover:text-accent"
                  >
                    Hosted by {hostingGroup.name}
                  </Link>
                )}
                <Badge
                  tone={
                    eventRow.status === "PUBLISHED"
                      ? "green"
                      : eventRow.status === "CANCELLED"
                        ? "red"
                        : "amber"
                  }
                >
                  {eventRow.status.replace("_", " ")}
                </Badge>
                {isSoldOut ? (
                  <Badge tone="amber" className="font-mono tabular-nums">
                    <Users className="h-3 w-3" />
                    Sold out
                  </Badge>
                ) : (
                  availability?.remaining_seats !== null &&
                  availability?.remaining_seats !== undefined && (
                    <Badge tone="blue" className="font-mono tabular-nums">
                      <Users className="h-3 w-3" />
                      {availability.remaining_seats} seats left
                    </Badge>
                  )
                )}
              </div>

              <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-ink">
                {eventRow.title}
              </h1>

              {eventRow.description && (
                <p className="mt-3 max-w-prose whitespace-pre-line text-sm leading-relaxed text-muted">
                  {eventRow.description}
                </p>
              )}
            </div>

            <div className="enrow-frost-card space-y-3 rounded-2xl p-5 text-sm">
              <div className="flex items-start gap-2.5">
                <Calendar className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
                <div>
                  <p className="font-semibold text-ink">Schedule</p>
                  <p className="font-mono text-xs text-muted tabular-nums">{schedule}</p>
                </div>
              </div>

              <div className="flex items-start gap-2.5">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
                <div>
                  <p className="font-semibold text-ink">{eventRow.venue_name}</p>
                  {eventRow.venue_address && (
                    <p className="text-xs text-muted">{eventRow.venue_address}</p>
                  )}
                  {osmUrl && (
                    <a
                      href={osmUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="mt-1 inline-block text-xs font-semibold text-accent hover:underline"
                    >
                      Open in OpenStreetMap
                    </a>
                  )}
                </div>
              </div>
            </div>

            {eventRow.venue_lat !== null && eventRow.venue_lng !== null && (
              <VenueMap lat={eventRow.venue_lat} lng={eventRow.venue_lng} readOnly />
            )}
          </section>

          <section className="space-y-4">
            {existingTicket ? (
              <div className="rounded-2xl border border-border bg-surface p-6 shadow-sm">
                <div className="flex items-start gap-3">
                  {existingTicket.status === "ISSUED" ||
                  existingTicket.status === "CHECKED_IN" ? (
                    <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" />
                  ) : (
                    <Clock className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h2 className="text-lg font-bold text-ink">
                        {existingTicket.status === "CHECKED_IN"
                          ? "You're checked in for this event"
                          : existingTicket.status === "ISSUED"
                            ? "You're registered for this event"
                            : existingTicket.status === "PENDING_PAYMENT"
                              ? "You have a pending ticket hold"
                              : "Your registration is under review"}
                      </h2>
                      <Badge
                        tone={
                          existingTicket.status === "ISSUED"
                            ? "green"
                            : existingTicket.status === "CHECKED_IN"
                              ? "blue"
                              : "amber"
                        }
                      >
                        {existingTicket.status.replace(/_/g, " ")}
                      </Badge>
                    </div>
                    <p className="mt-1 text-sm text-muted">
                      {existingTierName
                        ? `Tier: ${existingTierName}`
                        : "Your ticket is saved in your Home Ticket Wallet."}
                    </p>
                    <p className="mt-3 inline-block rounded-lg bg-subtle px-3 py-1.5 font-mono text-xs font-semibold text-ink tabular-nums">
                      {existingTicket.ticket_code}
                    </p>
                  </div>
                </div>

                <div className="mt-5 flex flex-wrap items-center gap-3">
                  <Link
                    href={`/wallet/tickets/${existingTicket.id}`}
                    className="enrow-pressable rounded-lg bg-accent px-4 py-2.5 text-sm font-semibold text-white hover:bg-accent-hover"
                  >
                    View your pass
                  </Link>
                  <Link
                    href="/dashboard?tab=wallet"
                    className="enrow-pressable rounded-lg border border-border bg-surface px-4 py-2.5 text-sm font-semibold text-ink hover:bg-subtle"
                  >
                    Open Ticket Wallet
                  </Link>
                </div>
              </div>
            ) : (
              <div className="enrow-frost-card rounded-2xl p-6">
                <h2 className="text-lg font-bold text-ink">
                  {eventRow.visibility === "GROUP_ONLY"
                    ? "Register as group member"
                    : user
                      ? "Register for this event"
                      : "Register as guest"}
                </h2>
                <p className="mt-1 text-xs text-muted">
                  {eventRow.visibility === "GROUP_ONLY"
                    ? "Group-only registration uses your verified signed-in account email."
                    : user
                      ? "Your name and email are pre-filled from your account. Ticket passes appear in your Home Ticket Wallet."
                      : "No account required. Your ticket confirmation will be emailed directly."}
                </p>

                <div className="mt-5">
                  {canRegister ? (
                    <GuestCheckoutForm
                      eventId={eventRow.id}
                      tiers={tiers}
                      requiresApproval={eventRow.requires_approval}
                      seatHoldMinutes={eventRow.seat_hold_minutes ?? 20}
                      lockedEmail={
                        eventRow.visibility === "GROUP_ONLY" ? (user?.email ?? null) : null
                      }
                      initialFullName={prefillFullName}
                      initialEmail={prefillEmail}
                      isSignedIn={Boolean(user)}
                    />
                  ) : (
                    <div className="rounded-xl border border-border bg-subtle p-5 text-sm text-muted">
                      {eventRow.status === "CANCELLED"
                        ? "This event has been cancelled."
                        : isSoldOut
                          ? "All available seats are currently reserved or sold out."
                          : "Registration is currently closed for this event."}
                    </div>
                  )}
                </div>
              </div>
            )}

            {(eventRow.status === "PUBLISHED" ||
              eventRow.status === "REGISTRATION_CLOSED") && (
              <div className="flex justify-center pt-1">
                <TicketRecoveryModal eventId={eventRow.id} />
              </div>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}
