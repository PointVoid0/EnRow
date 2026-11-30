"use client";

import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/Button";

export interface ProfileSettingsData {
  id: string;
  fullName: string;
  email: string;
  username: string | null;
  avatarUrl: string | null;
  showEventsAttended: boolean;
  showGroupsJoined: boolean;
}

export function ProfileSettingsForm({
  initialProfile,
}: {
  initialProfile: ProfileSettingsData;
}) {
  const [fullName, setFullName] = useState(initialProfile.fullName);
  const [username, setUsername] = useState(initialProfile.username ?? "");
  const [avatarUrl, setAvatarUrl] = useState<string | null>(initialProfile.avatarUrl);
  const [showEventsAttended, setShowEventsAttended] = useState(
    initialProfile.showEventsAttended,
  );
  const [showGroupsJoined, setShowGroupsJoined] = useState(initialProfile.showGroupsJoined);
  const [savedUsername, setSavedUsername] = useState<string | null>(initialProfile.username);

  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const initials = (fullName.trim() || "ER")
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");

  async function handleAvatarChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    setError(null);
    setNotice(null);
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append("kind", "avatar");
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
        setError(payload.error ?? "Unable to upload avatar image.");
        return;
      }

      setAvatarUrl(payload.publicUrl);
      setNotice("Avatar uploaded. Click Save profile to keep this change.");
    } catch {
      setError("Network error while uploading avatar.");
    } finally {
      setUploading(false);
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setSaving(true);

    try {
      const normalizedUsername = username.trim().replace(/^@/, "").toLowerCase();
      const response = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: fullName.trim(),
          username: normalizedUsername,
          avatarUrl,
          showEventsAttended,
          showGroupsJoined,
        }),
      });
      const payload = (await response.json().catch(() => ({}))) as ProfileSettingsData & {
        error?: string;
      };
      if (!response.ok) {
        setError(payload.error ?? "Unable to save profile.");
        return;
      }

      setFullName(payload.fullName);
      setUsername(payload.username ?? normalizedUsername);
      setAvatarUrl(payload.avatarUrl);
      setShowEventsAttended(payload.showEventsAttended);
      setShowGroupsJoined(payload.showGroupsJoined);
      setSavedUsername(payload.username);
      setNotice("Profile settings updated.");
    } catch {
      setError("Network error while saving profile.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSave} className="space-y-6 rounded-xl border border-border bg-surface p-6 shadow-sm">
      {error && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          {error}
        </div>
      )}

      {notice && (
        <div
          role="status"
          className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
        >
          {notice}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-4 border-b border-border pb-6">
        <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-full border border-border bg-subtle text-lg font-bold text-ink">
          {avatarUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={avatarUrl}
              alt={`${fullName || "User"} avatar`}
              className="h-full w-full object-cover"
            />
          ) : (
            <span>{initials}</span>
          )}
        </div>
        <div className="min-w-0 flex-1 space-y-2">
          <label htmlFor="profileAvatar" className="block text-sm font-medium text-ink">
            Profile avatar
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <input
              id="profileAvatar"
              aria-label="Profile avatar"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={handleAvatarChange}
              disabled={uploading}
              className="block text-xs text-muted file:mr-3 file:rounded-lg file:border file:border-border file:bg-subtle file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-ink"
            />
            {avatarUrl && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setAvatarUrl(null)}
              >
                Remove avatar
              </Button>
            )}
          </div>
          <p className="text-xs text-muted">
            JPEG, PNG, or WebP up to 2 MB. EXIF metadata is stripped automatically.
          </p>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="profileFullName" className="block text-sm font-medium text-ink">
            Full name
          </label>
          <input
            id="profileFullName"
            type="text"
            required
            minLength={2}
            maxLength={120}
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            className="mt-1.5 w-full rounded-lg border border-border bg-surface px-3.5 py-2.5 text-sm text-ink outline-none focus:border-accent focus:ring-2 focus:ring-blue-500/20"
          />
        </div>

        <div>
          <label htmlFor="profileUsername" className="block text-sm font-medium text-ink">
            Username
          </label>
          <div className="mt-1.5 flex items-center rounded-lg border border-border bg-surface px-3.5 focus-within:border-accent focus-within:ring-2 focus-within:ring-blue-500/20">
            <span className="text-sm font-medium text-muted">@</span>
            <input
              id="profileUsername"
              type="text"
              required
              minLength={3}
              maxLength={30}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="w-full bg-transparent py-2.5 pl-1 text-sm text-ink outline-none"
              placeholder="maria_santos"
            />
          </div>
        </div>
      </div>

      <div>
        <p className="text-sm font-medium text-ink">Account email</p>
        <p className="mt-1 text-sm text-muted">{initialProfile.email}</p>
        <p className="mt-0.5 text-xs text-muted">
          Your email address is never shown on public `/u/@username` pages or in search results.
        </p>
      </div>

      <div className="space-y-3 rounded-lg border border-border bg-subtle/60 p-4">
        <div>
          <h2 className="text-sm font-semibold text-ink">Public Profile Privacy (RA 10173)</h2>
          <p className="text-xs text-muted">
            Private by default — opt-in only. Toggle what appears on your public page.
          </p>
        </div>

        <label className="flex items-start gap-3 text-sm text-ink">
          <input
            type="checkbox"
            checked={showEventsAttended}
            onChange={(e) => setShowEventsAttended(e.target.checked)}
            className="mt-0.5 h-4 w-4 rounded border-border text-accent focus:ring-accent"
          />
          <span>
            <span className="font-medium">Show public events attended</span>
            <span className="block text-xs text-muted">
              Lists public events where you hold an issued or checked-in ticket.
            </span>
          </span>
        </label>

        <label className="flex items-start gap-3 text-sm text-ink">
          <input
            type="checkbox"
            checked={showGroupsJoined}
            onChange={(e) => setShowGroupsJoined(e.target.checked)}
            className="mt-0.5 h-4 w-4 rounded border-border text-accent focus:ring-accent"
          />
          <span>
            <span className="font-medium">Show organizer groups joined</span>
            <span className="block text-xs text-muted">
              Displays public organizer teams you belong to once Organizer Groups roll out.
            </span>
          </span>
        </label>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        {savedUsername ? (
          <Link
            href={`/u/${savedUsername}`}
            className="text-sm font-semibold text-accent hover:underline"
          >
            View public profile (/u/{savedUsername})
          </Link>
        ) : (
          <span className="text-xs text-muted">Save a username to activate your public page.</span>
        )}

        <Button type="submit" disabled={saving || uploading}>
          {saving ? "Saving..." : "Save profile"}
        </Button>
      </div>
    </form>
  );
}
