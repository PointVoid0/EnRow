"use client";

import { ImagePlus, Plus, Trash2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { VenueMap } from "@/components/maps/VenueMap";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Toast } from "@/components/ui/Toast";
import { getAllowedEventTransitions, type EventStatus } from "@/lib/domain/event-lifecycle";

export interface EditableTier {
  id?: string;
  name: string;
  description: string;
  maxCapacity: string;
  priceCentavos?: number;
}

export interface ManagedGroupOption {
  id: string;
  name: string;
  slug: string;
}

export interface EditableEvent {
  id: string;
  title: string;
  slug: string;
  description: string;
  status: EventStatus;
  visibility: "PUBLIC" | "UNLISTED" | "GROUP_ONLY";
  groupId?: string | null;
  bannerUrl?: string | null;
  requiresApproval: boolean;
  maxCapacity: string;
  seatHoldMinutes?: number;
  venueName: string;
  venueAddress: string;
  venueLat: number | null;
  venueLng: number | null;
  startsAt: string;
  endsAt: string;
  tiers: EditableTier[];
}

function toDatetimeLocalValue(iso: string): string {
  const dt = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
}

export function EventEditorForm({
  initialEvent,
  managedGroups = [],
  defaultGroupId = null,
}: {
  initialEvent?: EditableEvent;
  managedGroups?: ManagedGroupOption[];
  defaultGroupId?: string | null;
}) {
  const router = useRouter();
  const isEdit = Boolean(initialEvent);

  const [title, setTitle] = useState(initialEvent?.title ?? "");
  const [slug, setSlug] = useState(initialEvent?.slug ?? "");
  const [slugTouched, setSlugTouched] = useState(Boolean(initialEvent?.slug));
  const [description, setDescription] = useState(initialEvent?.description ?? "");
  const [groupId, setGroupId] = useState<string>(initialEvent?.groupId ?? defaultGroupId ?? "");
  const [bannerUrl, setBannerUrl] = useState<string>(initialEvent?.bannerUrl ?? "");
  const [uploadingBanner, setUploadingBanner] = useState(false);
  const [visibility, setVisibility] = useState<"PUBLIC" | "UNLISTED" | "GROUP_ONLY">(
    initialEvent?.visibility ?? "PUBLIC",
  );
  const [requiresApproval, setRequiresApproval] = useState(
    initialEvent?.requiresApproval ?? false,
  );
  const [maxCapacity, setMaxCapacity] = useState(initialEvent?.maxCapacity ?? "");
  const [seatHoldInput, setSeatHoldInput] = useState(
    String(initialEvent?.seatHoldMinutes ?? 20),
  );
  const [venueName, setVenueName] = useState(initialEvent?.venueName ?? "");
  const [venueAddress, setVenueAddress] = useState(initialEvent?.venueAddress ?? "");
  const [venueLat, setVenueLat] = useState<number | null>(initialEvent?.venueLat ?? null);
  const [venueLng, setVenueLng] = useState<number | null>(initialEvent?.venueLng ?? null);
  const [startsAt, setStartsAt] = useState(() =>
    toDatetimeLocalValue(
      initialEvent?.startsAt ?? new Date(Date.now() + 7 * 86_400_000).toISOString(),
    ),
  );
  const [endsAt, setEndsAt] = useState(() =>
    toDatetimeLocalValue(
      initialEvent?.endsAt ?? new Date(Date.now() + 7 * 86_400_000 + 3 * 3_600_000).toISOString(),
    ),
  );
  const [tiers, setTiers] = useState<Array<EditableTier & { pricePesos: string }>>(() =>
    (initialEvent?.tiers ?? [{ name: "General Admission", description: "", maxCapacity: "", priceCentavos: 0 }]).map(
      (t) => ({
        ...t,
        pricePesos: ((t.priceCentavos ?? 0) / 100).toString(),
      }),
    ),
  );

  const [saving, setSaving] = useState(false);
  const [transitioning, setTransitioning] = useState(false);
  const [toast, setToast] = useState<{ msg: string; tone: "success" | "error" } | null>(null);

  async function handleBannerUpload(file: File | undefined) {
    if (!file) return;
    setUploadingBanner(true);
    try {
      const formData = new FormData();
      formData.append("kind", "event_banner");
      formData.append("file", file);
      const res = await fetch("/api/uploads/image", { method: "POST", body: formData });
      const json = (await res.json().catch(() => ({}))) as {
        publicUrl?: string;
        error?: string;
      };
      if (!res.ok || !json.publicUrl) {
        setToast({ msg: json.error ?? "Failed to upload banner image.", tone: "error" });
        return;
      }
      setBannerUrl(json.publicUrl);
      setToast({ msg: "Event banner uploaded.", tone: "success" });
    } catch {
      setToast({ msg: "Network error while uploading banner.", tone: "error" });
    } finally {
      setUploadingBanner(false);
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        title,
        ...(isEdit ? {} : { slug, groupId: groupId || null }),
        description,
        visibility,
        bannerUrl: bannerUrl || null,
        requiresApproval,
        maxCapacity: maxCapacity.trim() ? Number(maxCapacity) : null,
        seatHoldMinutes: seatHoldInput.trim() ? Number(seatHoldInput) : 20,
        venueName,
        venueAddress,
        venueLat,
        venueLng,
        timezone: "Asia/Manila",
        startsAt: new Date(startsAt).toISOString(),
        endsAt: new Date(endsAt).toISOString(),
        tiers: tiers.map((t) => {
          const parsedPesos = Number(t.pricePesos);
          const centavos =
            t.pricePesos.trim().length > 0 && Number.isFinite(parsedPesos)
              ? Math.max(0, Math.round(parsedPesos * 100))
              : 0;
          return {
            ...(t.id ? { id: t.id } : {}),
            name: t.name,
            description: t.description,
            maxCapacity: t.maxCapacity.trim() ? Number(t.maxCapacity) : null,
            priceCentavos: centavos,
          };
        }),
      };

      const res = await fetch(
        isEdit ? `/api/events/${initialEvent!.id}` : "/api/events",
        {
          method: isEdit ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
      );

      const json = (await res.json()) as {
        event?: { id: string };
        tiers?: Array<{
          id: string;
          name: string;
          description: string | null;
          max_capacity: number | null;
          price_centavos?: number;
        }>;
        error?: string;
      };
      if (!res.ok || !json.event) {
        setToast({ msg: json.error ?? "Unable to save event", tone: "error" });
        return;
      }

      if (!isEdit) {
        router.push(`/dashboard/events/${json.event.id}`);
        router.refresh();
      } else {
        if (json.tiers) {
          setTiers(
            json.tiers.map((t) => ({
              id: t.id,
              name: t.name,
              description: t.description ?? "",
              maxCapacity: t.max_capacity === null ? "" : String(t.max_capacity),
              priceCentavos: t.price_centavos ?? 0,
              pricePesos: ((t.price_centavos ?? 0) / 100).toString(),
            })),
          );
        }
        setToast({ msg: "Event saved.", tone: "success" });
        router.refresh();
      }
    } catch {
      setToast({ msg: "Network error while saving event. Please try again.", tone: "error" });
    } finally {
      setSaving(false);
    }
  }

  async function handleTransition(toStatus: EventStatus) {
    if (!initialEvent || transitioning) return;
    setTransitioning(true);
    try {
      const res = await fetch(`/api/events/${initialEvent.id}/transition`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ toStatus }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setToast({ msg: json.error ?? "Status update failed", tone: "error" });
        return;
      }
      setToast({ msg: `Event moved to ${toStatus.replace("_", " ")}.`, tone: "success" });
      router.refresh();
    } catch {
      setToast({ msg: "Network error updating event status.", tone: "error" });
    } finally {
      setTransitioning(false);
    }
  }

  const allowedTransitions = initialEvent
    ? getAllowedEventTransitions(initialEvent.status)
    : [];

  return (
    <div className="space-y-6">
      {initialEvent && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-surface p-5">
          <div className="flex items-center gap-3">
            <span className="text-sm font-semibold text-muted">Lifecycle state:</span>
            <Badge
              tone={
                initialEvent.status === "PUBLISHED"
                  ? "green"
                  : initialEvent.status === "CANCELLED"
                    ? "red"
                    : "amber"
              }
            >
              {initialEvent.status.replace("_", " ")}
            </Badge>
          </div>
          <div className="flex flex-wrap gap-2">
            {allowedTransitions.map((nextStatus) => (
              <Button
                key={nextStatus}
                size="sm"
                variant={nextStatus === "CANCELLED" ? "danger" : "secondary"}
                disabled={transitioning}
                onClick={() => void handleTransition(nextStatus)}
              >
                {nextStatus === "PUBLISHED"
                  ? "Publish event"
                  : nextStatus === "REGISTRATION_CLOSED"
                    ? "Close registration"
                    : nextStatus === "COMPLETED"
                      ? "Mark completed"
                      : "Cancel event"}
              </Button>
            ))}
          </div>
        </div>
      )}

      <form
        onSubmit={handleSave}
        className="space-y-6 rounded-2xl border border-border bg-surface p-6 shadow-xs"
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="ev-host" className="block text-sm font-medium text-ink">
              Host account
            </label>
            <select
              id="ev-host"
              disabled={isEdit}
              value={groupId}
              onChange={(e) => {
                const nextGroup = e.target.value;
                setGroupId(nextGroup);
                if (!nextGroup && visibility === "GROUP_ONLY") {
                  setVisibility("PUBLIC");
                }
              }}
              className="mt-1.5 w-full rounded-lg border border-border bg-surface px-3.5 py-2 text-sm text-ink disabled:bg-subtle outline-none focus:border-accent"
            >
              <option value="">Personal account</option>
              {managedGroups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="ev-banner-upload" className="block text-sm font-medium text-ink">
              Event banner <span className="text-muted">(optional)</span>
            </label>
            <div className="mt-1.5 flex flex-wrap items-center gap-2.5">
              <label
                htmlFor="ev-banner-upload"
                className="enrow-pressable inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-2 text-xs font-semibold text-ink hover:bg-subtle"
              >
                <ImagePlus className="h-4 w-4 text-accent" aria-hidden="true" />
                {uploadingBanner ? "Uploading..." : bannerUrl ? "Replace banner" : "Upload banner"}
              </label>
              <input
                id="ev-banner-upload"
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="sr-only"
                onChange={(e) => void handleBannerUpload(e.target.files?.[0])}
              />
              {bannerUrl && (
                <>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={bannerUrl}
                    alt="Event banner preview"
                    className="h-9 w-16 rounded-md border border-border object-cover"
                  />
                  <button
                    type="button"
                    aria-label="Remove banner"
                    onClick={() => setBannerUrl("")}
                    className="rounded-md border border-border p-1.5 text-muted hover:text-ink"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="ev-title" className="block text-sm font-medium text-ink">
              Event title
            </label>
            <input
              id="ev-title"
              type="text"
              required
              minLength={3}
              value={title}
              onChange={(e) => {
                const v = e.target.value;
                setTitle(v);
                if (!isEdit && !slugTouched) {
                  setSlug(
                    v
                      .toLowerCase()
                      .replace(/[^a-z0-9]+/g, "-")
                      .replace(/^-|-$/g, "")
                      .slice(0, 60),
                  );
                }
              }}
              placeholder="CS Week Tech Summit 2026"
              className="mt-1.5 w-full rounded-lg border border-border bg-surface px-3.5 py-2 text-sm text-ink outline-none focus:border-accent"
            />
          </div>

          <div>
            <label htmlFor="ev-slug" className="block text-sm font-medium text-ink">
              Public URL slug
            </label>
            <input
              id="ev-slug"
              type="text"
              required
              disabled={isEdit}
              value={slug}
              onChange={(e) => {
                setSlugTouched(e.target.value.length > 0);
                setSlug(e.target.value);
              }}
              placeholder="cs-week-tech-summit-2026"
              className="mt-1.5 w-full rounded-lg border border-border bg-surface px-3.5 py-2 font-mono text-sm text-ink disabled:bg-subtle outline-none focus:border-accent"
            />
          </div>
        </div>

        <div>
          <label htmlFor="ev-desc" className="block text-sm font-medium text-ink">
            Description
          </label>
          <textarea
            id="ev-desc"
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="mt-1.5 w-full rounded-lg border border-border bg-surface px-3.5 py-2 text-sm text-ink outline-none focus:border-accent"
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label htmlFor="ev-start" className="block text-sm font-medium text-ink">
              Starts (local browser / PHT)
            </label>
            <input
              id="ev-start"
              type="datetime-local"
              required
              value={startsAt}
              onChange={(e) => setStartsAt(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-accent"
            />
          </div>
          <div>
            <label htmlFor="ev-end" className="block text-sm font-medium text-ink">
              Ends
            </label>
            <input
              id="ev-end"
              type="datetime-local"
              required
              value={endsAt}
              onChange={(e) => setEndsAt(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-accent"
            />
          </div>
          <div>
            <label htmlFor="ev-cap" className="block text-sm font-medium text-ink">
              Total event capacity (blank = unlimited)
            </label>
            <input
              id="ev-cap"
              type="number"
              min={1}
              value={maxCapacity}
              onChange={(e) => setMaxCapacity(e.target.value)}
              placeholder="Unlimited"
              className="mt-1.5 w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-accent"
            />
          </div>
          <div>
            <label htmlFor="ev-hold-minutes" className="block text-sm font-medium text-ink">
              Seat hold window (minutes, 15–30)
            </label>
            <input
              id="ev-hold-minutes"
              type="number"
              min={15}
              max={30}
              value={seatHoldInput}
              onChange={(e) => setSeatHoldInput(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-border bg-surface px-3 py-2 font-mono text-sm text-ink outline-none focus:border-accent"
            />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="ev-vis" className="block text-sm font-medium text-ink">
              Visibility
            </label>
            <select
              id="ev-vis"
              value={visibility}
              onChange={(e) =>
                setVisibility(e.target.value as "PUBLIC" | "UNLISTED" | "GROUP_ONLY")
              }
              className="mt-1.5 w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-accent"
            >
              <option value="PUBLIC">Public (Listed)</option>
              <option value="UNLISTED">Unlisted (Link only)</option>
              {groupId && <option value="GROUP_ONLY">Group Members Only</option>}
            </select>
          </div>
          <label className="mt-6 flex items-center gap-2.5 text-sm font-medium text-ink">
            <input
              type="checkbox"
              checked={requiresApproval}
              onChange={(e) => setRequiresApproval(e.target.checked)}
              className="h-4 w-4 rounded border-border text-accent"
            />
            Require host approval before issuing QR tickets
          </label>
        </div>

        <div className="space-y-4 border-t border-border pt-6">
          <h2 className="text-base font-bold text-ink">Venue &amp; OpenStreetMap Pin</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="ev-venue" className="block text-sm font-medium text-ink">
                Venue name
              </label>
              <input
                id="ev-venue"
                type="text"
                required
                value={venueName}
                onChange={(e) => setVenueName(e.target.value)}
                placeholder="Bulwagang Rizal Hall"
                className="mt-1.5 w-full rounded-lg border border-border bg-surface px-3.5 py-2 text-sm text-ink outline-none focus:border-accent"
              />
            </div>
            <div>
              <label htmlFor="ev-addr" className="block text-sm font-medium text-ink">
                Street / building address
              </label>
              <input
                id="ev-addr"
                type="text"
                value={venueAddress}
                onChange={(e) => setVenueAddress(e.target.value)}
                placeholder="Quezon City, Metro Manila"
                className="mt-1.5 w-full rounded-lg border border-border bg-surface px-3.5 py-2 text-sm text-ink outline-none focus:border-accent"
              />
            </div>
          </div>

          <VenueMap
            lat={venueLat}
            lng={venueLng}
            readOnly={false}
            onChange={(coords) => {
              setVenueLat(coords.lat);
              setVenueLng(coords.lng);
            }}
          />
        </div>

        <div className="space-y-3 border-t border-border pt-6">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-ink">Ticket tiers (₱0 = Free)</h2>
            <Button
              size="sm"
              variant="secondary"
              onClick={() =>
                setTiers((prev) => [
                  ...prev,
                  { name: "", description: "", maxCapacity: "", priceCentavos: 0, pricePesos: "0" },
                ])
              }
            >
              <Plus className="h-3.5 w-3.5" />
              Add tier
            </Button>
          </div>

          {tiers.map((tier, idx) => (
            <div
              key={tier.id ?? idx}
              className="grid items-end gap-3 rounded-xl border border-border bg-subtle/40 p-3 sm:grid-cols-[1.1fr_1.3fr_0.7fr_0.7fr_auto]"
            >
              <div>
                <label className="block text-xs font-medium text-muted">Tier name</label>
                <input
                  type="text"
                  required
                  value={tier.name}
                  onChange={(e) =>
                    setTiers((prev) =>
                      prev.map((item, i) =>
                        i === idx ? { ...item, name: e.target.value } : item,
                      ),
                    )
                  }
                  className="mt-1 w-full rounded-lg border border-border bg-surface px-3 py-1.5 text-sm text-ink"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-muted">Description</label>
                <input
                  type="text"
                  value={tier.description}
                  onChange={(e) =>
                    setTiers((prev) =>
                      prev.map((item, i) =>
                        i === idx ? { ...item, description: e.target.value } : item,
                      ),
                    )
                  }
                  className="mt-1 w-full rounded-lg border border-border bg-surface px-3 py-1.5 text-sm text-ink"
                />
              </div>
              <div>
                <label
                  htmlFor={`tier-price-${idx}`}
                  className="block text-xs font-medium text-muted"
                >
                  Price (₱ PHP)
                </label>
                <input
                  id={`tier-price-${idx}`}
                  aria-label={`Tier ${idx + 1} price (PHP)`}
                  type="number"
                  min={0}
                  step="0.01"
                  value={tier.pricePesos}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    setTiers((prev) =>
                      prev.map((item, i) =>
                        i === idx ? { ...item, pricePesos: nextVal } : item,
                      ),
                    );
                  }}
                  className="mt-1 w-full rounded-lg border border-border bg-surface px-3 py-1.5 font-mono text-sm text-ink"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-muted">Tier cap</label>
                <input
                  type="number"
                  min={1}
                  value={tier.maxCapacity}
                  onChange={(e) =>
                    setTiers((prev) =>
                      prev.map((item, i) =>
                        i === idx ? { ...item, maxCapacity: e.target.value } : item,
                      ),
                    )
                  }
                  placeholder="Unlimited"
                  className="mt-1 w-full rounded-lg border border-border bg-surface px-3 py-1.5 text-sm text-ink"
                />
              </div>
              {tiers.length > 1 && !tier.id && (
                <button
                  type="button"
                  aria-label="Remove tier"
                  onClick={() =>
                    setTiers((prev) => prev.filter((_, i) => i !== idx))
                  }
                  className="rounded-lg p-2 text-red-700 hover:bg-red-50"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>
          ))}
        </div>

        <Button type="submit" size="lg" disabled={saving}>
          {saving ? "Saving..." : isEdit ? "Save changes" : "Create draft event"}
        </Button>
      </form>

      <Toast
        message={toast?.msg ?? null}
        tone={toast?.tone}
        onDismiss={() => setToast(null)}
      />
    </div>
  );
}
