"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowLeft, ImagePlus } from "lucide-react";

function slugifyHandle(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

export function CreateGroupForm() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [description, setDescription] = useState("");
  const [avatarUrl, setAvatarUrl] = useState<string>("");
  const [maxMembers, setMaxMembers] = useState<string>("");
  const [joinMode, setJoinMode] = useState<"APPROVAL_REQUIRED" | "INSTANT">("APPROVAL_REQUIRED");
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleAvatarUpload(file: File | undefined) {
    if (!file) return;
    setError(null);
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append("kind", "group_avatar");
      formData.append("file", file);
      const response = await fetch("/api/uploads/image", {
        method: "POST",
        body: formData,
      });
      const payload = (await response.json().catch(() => ({}))) as {
        publicUrl?: string;
        error?: string;
      };
      if (!response.ok || !payload.publicUrl) {
        setError(payload.error ?? "Unable to upload group avatar.");
        return;
      }
      setAvatarUrl(payload.publicUrl);
    } catch {
      setError("Network error while uploading image.");
    } finally {
      setUploading(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const response = await fetch("/api/groups", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          slug: slug.trim().toLowerCase(),
          description: description.trim(),
          avatarUrl: avatarUrl || null,
          maxMembers: maxMembers.trim() ? Number(maxMembers) : null,
          joinMode,
        }),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        groupId?: string;
        slug?: string;
        error?: string;
      };
      if (!response.ok || !payload.groupId) {
        setError(payload.error ?? "Unable to create group.");
        return;
      }
      router.push(`/dashboard/groups/${payload.slug ?? payload.groupId}`);
      router.refresh();
    } catch {
      setError("Network error while creating group.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <Link
        href="/dashboard/groups"
        className="inline-flex items-center gap-1.5 text-sm font-medium text-muted hover:text-ink"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Back to Groups
      </Link>

      <div className="enrow-frost-card rounded-2xl p-6 sm:p-8">
        <h1 className="text-2xl font-bold tracking-tight text-ink">Create Group Workspace</h1>
        <p className="mt-1 text-sm text-muted">
          Set up a team workspace to co-host events, delegate check-in scanners, and share a public showcase.
        </p>

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-6 space-y-5">
          <div>
            <label htmlFor="group-name" className="block text-sm font-medium text-ink">
              Group Name
            </label>
            <input
              id="group-name"
              type="text"
              required
              minLength={2}
              maxLength={120}
              value={name}
              onChange={(e) => {
                const next = e.target.value;
                setName(next);
                if (!slugTouched) {
                  setSlug(slugifyHandle(next));
                }
              }}
              placeholder="Sample CS Student Council"
              className="mt-1.5 min-h-[44px] w-full rounded-lg border border-border bg-canvas px-3.5 py-2.5 text-sm text-ink outline-none focus:border-accent focus:ring-2 focus:ring-blue-500/20"
            />
          </div>

          <div>
            <label htmlFor="group-slug" className="block text-sm font-medium text-ink">
              Group Handle (URL Slug)
            </label>
            <div className="mt-1.5 flex items-center rounded-lg border border-border bg-canvas px-3.5 focus-within:border-accent focus-within:ring-2 focus-within:ring-blue-500/20">
              <span className="font-mono text-xs text-muted">/groups/</span>
              <input
                id="group-slug"
                type="text"
                required
                minLength={3}
                maxLength={80}
                value={slug}
                onChange={(e) => {
                  setSlugTouched(true);
                  setSlug(e.target.value.toLowerCase());
                }}
                placeholder="sample-cs-council"
                className="min-h-[44px] w-full bg-transparent py-2.5 pl-1 font-mono text-sm text-ink outline-none"
              />
            </div>
          </div>

          <div>
            <label htmlFor="group-description" className="block text-sm font-medium text-ink">
              Description
            </label>
            <textarea
              id="group-description"
              rows={3}
              maxLength={2000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Who this group serves and what events you host."
              className="mt-1.5 w-full rounded-lg border border-border bg-canvas px-3.5 py-2.5 text-sm text-ink outline-none focus:border-accent focus:ring-2 focus:ring-blue-500/20"
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="group-join-mode" className="block text-sm font-medium text-ink">
                Join Policy
              </label>
              <select
                id="group-join-mode"
                value={joinMode}
                onChange={(e) => setJoinMode(e.target.value as "APPROVAL_REQUIRED" | "INSTANT")}
                className="mt-1.5 min-h-[44px] w-full rounded-lg border border-border bg-canvas px-3.5 py-2.5 text-sm text-ink outline-none focus:border-accent focus:ring-2 focus:ring-blue-500/20"
              >
                <option value="APPROVAL_REQUIRED">Approval Required (Owner/Admin reviews)</option>
                <option value="INSTANT">Instant Join via Code</option>
              </select>
            </div>

            <div>
              <label htmlFor="group-max-members" className="block text-sm font-medium text-ink">
                Member Limit <span className="text-muted">(optional)</span>
              </label>
              <input
                id="group-max-members"
                type="number"
                min={1}
                max={10000}
                value={maxMembers}
                onChange={(e) => setMaxMembers(e.target.value)}
                placeholder="Unlimited"
                className="mt-1.5 min-h-[44px] w-full rounded-lg border border-border bg-canvas px-3.5 py-2.5 text-sm tabular-nums text-ink outline-none focus:border-accent focus:ring-2 focus:ring-blue-500/20"
              />
            </div>
          </div>

          <div>
            <label htmlFor="group-avatar-upload" className="block text-sm font-medium text-ink">
              Group Logo / Avatar <span className="text-muted">(optional, PNG/JPEG/WEBP)</span>
            </label>
            <div className="mt-1.5 flex items-center gap-3">
              <label
                htmlFor="group-avatar-upload"
                className="enrow-pressable inline-flex min-h-[42px] cursor-pointer items-center gap-2 rounded-lg border border-border bg-surface px-3.5 py-2 text-xs font-semibold text-ink hover:bg-subtle"
              >
                <ImagePlus className="h-4 w-4 text-accent" aria-hidden="true" />
                {uploading ? "Uploading..." : "Upload Logo"}
              </label>
              <input
                id="group-avatar-upload"
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="sr-only"
                onChange={(e) => void handleAvatarUpload(e.target.files?.[0])}
              />
              {avatarUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={avatarUrl}
                  alt="Uploaded group logo preview"
                  className="h-11 w-11 rounded-xl border border-border object-cover"
                />
              )}
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting || uploading}
            className="enrow-pressable enrow-hover-lift inline-flex min-h-[46px] w-full items-center justify-center rounded-lg bg-accent px-5 py-2.5 text-sm font-semibold text-white hover:bg-accent-hover disabled:opacity-60"
          >
            {submitting ? "Creating Group..." : "Create Group"}
          </button>
        </form>
      </div>
    </div>
  );
}
