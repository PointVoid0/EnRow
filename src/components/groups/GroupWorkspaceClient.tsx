"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  ArrowLeft,
  Calendar,
  Check,
  Copy,
  ImagePlus,
  RefreshCw,
  Shield,
  Trash2,
  UserPlus,
  Users,
  X,
} from "lucide-react";

export type GroupRoleType = "OWNER" | "ADMIN" | "STAFF" | "MEMBER";

export interface WorkspaceGroup {
  id: string;
  name: string;
  slug: string;
  description: string;
  avatarUrl: string | null;
  maxMembers: number | null;
  joinMode: "INSTANT" | "APPROVAL_REQUIRED";
  joinCode: string | null;
  archivedAt: string | null;
  myRole: GroupRoleType;
}

export interface WorkspaceMember {
  userId: string;
  role: GroupRoleType;
  joinedAt: string;
  username: string;
  fullName: string;
  avatarUrl: string | null;
}

export interface WorkspaceEvent {
  id: string;
  slug: string;
  title: string;
  status: string;
  visibility: string;
  startsAt: string;
  venueName: string;
}

export interface WorkspaceInvite {
  id: string;
  targetEmail: string | null;
  targetUsername: string | null;
  targetFullName: string | null;
  invitedRole: string;
  isMemberReferral: boolean;
  adminApprovedAt: string | null;
  inviterUsername: string | null;
  expiresAt: string;
}

export interface WorkspaceJoinRequest {
  id: string;
  userId: string;
  username: string;
  fullName: string;
  avatarUrl: string | null;
  createdAt: string;
}

type WorkspaceTab = "members" | "invites" | "events" | "settings";

export function GroupWorkspaceClient({
  currentUserId,
  initialGroup,
  initialMembers,
  initialEvents,
  initialInvites,
  initialJoinRequests,
}: {
  currentUserId: string;
  initialGroup: WorkspaceGroup;
  initialMembers: WorkspaceMember[];
  initialEvents: WorkspaceEvent[];
  initialInvites: WorkspaceInvite[];
  initialJoinRequests: WorkspaceJoinRequest[];
}) {
  const router = useRouter();
  const [group, setGroup] = useState<WorkspaceGroup>(initialGroup);
  const [members, setMembers] = useState<WorkspaceMember[]>(initialMembers);
  const [invites, setInvites] = useState<WorkspaceInvite[]>(initialInvites);
  const [joinRequests, setJoinRequests] = useState<WorkspaceJoinRequest[]>(initialJoinRequests);
  const [prevSync, setPrevSync] = useState({
    initialGroup,
    initialMembers,
    initialInvites,
    initialJoinRequests,
  });

  if (
    prevSync.initialGroup !== initialGroup ||
    prevSync.initialMembers !== initialMembers ||
    prevSync.initialInvites !== initialInvites ||
    prevSync.initialJoinRequests !== initialJoinRequests
  ) {
    setPrevSync({
      initialGroup,
      initialMembers,
      initialInvites,
      initialJoinRequests,
    });
    setGroup(initialGroup);
    setMembers(initialMembers);
    setInvites(initialInvites);
    setJoinRequests(initialJoinRequests);
  }

  const isOwner = group.myRole === "OWNER";
  const canManage = isOwner || group.myRole === "ADMIN";
  const canInviteOrRefer = group.myRole !== "STAFF";
  const [activeTab, setActiveTab] = useState<WorkspaceTab>("members");

  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  // Invite / Referral form state
  const [inviteMode, setInviteMode] = useState<"username" | "email">("username");
  const [inviteUsername, setInviteUsername] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<"ADMIN" | "STAFF" | "MEMBER">("MEMBER");

  // Settings form state (OWNER only)
  const [editName, setEditName] = useState(initialGroup.name);
  const [editDescription, setEditDescription] = useState(initialGroup.description);
  const [editJoinMode, setEditJoinMode] = useState<"INSTANT" | "APPROVAL_REQUIRED">(
    initialGroup.joinMode,
  );
  const [editMaxMembers, setEditMaxMembers] = useState(
    initialGroup.maxMembers !== null ? String(initialGroup.maxMembers) : "",
  );
  const [editAvatarUrl, setEditAvatarUrl] = useState(initialGroup.avatarUrl ?? "");
  const [uploadingAvatar, setUploadingAvatar] = useState(false);

  async function handleCopyCode() {
    if (!group.joinCode) return;
    try {
      await navigator.clipboard.writeText(group.joinCode);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  }

  async function handleCopyInviteLink() {
    if (!group.joinCode) return;
    try {
      const origin = typeof window !== "undefined" ? window.location.origin : "";
      await navigator.clipboard.writeText(`${origin}/groups/join/${group.joinCode}`);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  }

  async function handleRoleChange(targetUserId: string, nextRole: "ADMIN" | "STAFF" | "MEMBER") {
    setFeedback(null);
    setBusyKey(`role:${targetUserId}`);
    try {
      const res = await fetch(`/api/groups/${group.id}/members/${targetUserId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: nextRole }),
      });
      const payload = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setFeedback({ kind: "err", text: payload.error ?? "Unable to update role." });
        return;
      }
      setMembers((prev) =>
        prev.map((m) => (m.userId === targetUserId ? { ...m, role: nextRole } : m)),
      );
      setFeedback({ kind: "ok", text: "Member role updated." });
    } catch {
      setFeedback({ kind: "err", text: "Network error while updating role." });
    } finally {
      setBusyKey(null);
    }
  }

  async function handleRemoveOrLeave(targetUserId: string) {
    setFeedback(null);
    setBusyKey(`remove:${targetUserId}`);
    try {
      const res = await fetch(`/api/groups/${group.id}/members/${targetUserId}`, {
        method: "DELETE",
      });
      const payload = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setFeedback({ kind: "err", text: payload.error ?? "Unable to remove member." });
        return;
      }
      if (targetUserId === currentUserId) {
        router.push("/dashboard/groups");
        router.refresh();
        return;
      }
      setMembers((prev) => prev.filter((m) => m.userId !== targetUserId));
      setFeedback({ kind: "ok", text: "Member removed from group." });
    } catch {
      setFeedback({ kind: "err", text: "Network error while updating membership." });
    } finally {
      setBusyKey(null);
    }
  }

  async function handleTransferOwnership(newOwnerId: string, username: string) {
    setFeedback(null);
    setBusyKey(`transfer:${newOwnerId}`);
    try {
      const res = await fetch(`/api/groups/${group.id}/transfer-ownership`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ newOwnerId }),
      });
      const payload = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setFeedback({ kind: "err", text: payload.error ?? "Unable to transfer ownership." });
        return;
      }
      setGroup((prev) => ({ ...prev, myRole: "ADMIN" }));
      setMembers((prev) =>
        prev.map((m) => {
          if (m.userId === newOwnerId) return { ...m, role: "OWNER" };
          if (m.userId === currentUserId) return { ...m, role: "ADMIN" };
          return m;
        }),
      );
      setFeedback({ kind: "ok", text: `Ownership transferred to @${username}.` });
      router.refresh();
    } catch {
      setFeedback({ kind: "err", text: "Network error while transferring ownership." });
    } finally {
      setBusyKey(null);
    }
  }

  async function handleSendInvite(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    setBusyKey("send-invite");
    try {
      const roleToSend = canManage ? inviteRole : "MEMBER";
      const body =
        inviteMode === "username"
          ? { mode: "username", username: inviteUsername.trim(), invitedRole: roleToSend }
          : { mode: "email", email: inviteEmail.trim(), invitedRole: roleToSend };

      const res = await fetch(`/api/groups/${group.id}/invites`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        pendingAdminApproval?: boolean;
        message?: string;
        error?: string;
      };
      if (!res.ok || !payload.ok) {
        setFeedback({ kind: "err", text: payload.error ?? "Unable to send invite." });
        return;
      }

      setInviteUsername("");
      setInviteEmail("");
      setFeedback({
        kind: "ok",
        text:
          payload.message ??
          (payload.pendingAdminApproval
            ? "Referral submitted for Owner or Admin approval."
            : "Invitation recorded!"),
      });
      router.refresh();
    } catch {
      setFeedback({ kind: "err", text: "Network error while sending invite." });
    } finally {
      setBusyKey(null);
    }
  }

  async function handleInviteReview(inviteId: string, action: "approve" | "reject") {
    setFeedback(null);
    setBusyKey(`inv:${inviteId}`);
    try {
      const res = await fetch(`/api/groups/${group.id}/invites/${inviteId}/${action}`, {
        method: "POST",
      });
      const payload = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setFeedback({ kind: "err", text: payload.error ?? `Failed to ${action} referral.` });
        return;
      }
      setInvites((prev) =>
        action === "reject"
          ? prev.filter((item) => item.id !== inviteId)
          : prev.map((item) =>
              item.id === inviteId ? { ...item, adminApprovedAt: new Date().toISOString() } : item,
            ),
      );
      setFeedback({
        kind: "ok",
        text: action === "approve" ? "Referral approved and invitation activated." : "Referral rejected.",
      });
    } catch {
      setFeedback({ kind: "err", text: `Network error while trying to ${action} referral.` });
    } finally {
      setBusyKey(null);
    }
  }

  async function handleJoinRequestReview(requestId: string, action: "approve" | "reject") {
    setFeedback(null);
    setBusyKey(`req:${requestId}`);
    try {
      const res = await fetch(`/api/groups/${group.id}/requests/${requestId}/${action}`, {
        method: "POST",
      });
      const payload = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setFeedback({ kind: "err", text: payload.error ?? `Failed to ${action} request.` });
        return;
      }
      setJoinRequests((prev) => prev.filter((req) => req.id !== requestId));
      setFeedback({
        kind: "ok",
        text: action === "approve" ? "Join request approved." : "Join request declined.",
      });
      router.refresh();
    } catch {
      setFeedback({ kind: "err", text: `Network error while reviewing join request.` });
    } finally {
      setBusyKey(null);
    }
  }

  async function handleAvatarUpload(file: File | undefined) {
    if (!file) return;
    setFeedback(null);
    setUploadingAvatar(true);
    try {
      const formData = new FormData();
      formData.append("kind", "group_avatar");
      formData.append("file", file);
      const res = await fetch("/api/uploads/image", { method: "POST", body: formData });
      const payload = (await res.json().catch(() => ({}))) as {
        publicUrl?: string;
        error?: string;
      };
      if (!res.ok || !payload.publicUrl) {
        setFeedback({ kind: "err", text: payload.error ?? "Failed to upload group logo." });
        return;
      }
      setEditAvatarUrl(payload.publicUrl);
    } catch {
      setFeedback({ kind: "err", text: "Network error while uploading image." });
    } finally {
      setUploadingAvatar(false);
    }
  }

  async function handleSaveSettings(rotateJoinCode = false) {
    setFeedback(null);
    setBusyKey(rotateJoinCode ? "rotate-code" : "save-settings");
    try {
      const res = await fetch(`/api/groups/${group.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: editName.trim(),
          description: editDescription.trim(),
          avatarUrl: editAvatarUrl || null,
          maxMembers: editMaxMembers.trim() ? Number(editMaxMembers) : null,
          joinMode: editJoinMode,
          ...(rotateJoinCode ? { rotateJoinCode: true } : {}),
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        group?: Partial<WorkspaceGroup>;
        error?: string;
      };
      if (!res.ok || !payload.ok || !payload.group) {
        setFeedback({ kind: "err", text: payload.error ?? "Unable to save settings." });
        return;
      }
      setGroup((prev) => ({ ...prev, ...payload.group }));
      setFeedback({
        kind: "ok",
        text: rotateJoinCode ? "Join code rotated." : "Group settings updated.",
      });
      router.refresh();
    } catch {
      setFeedback({ kind: "err", text: "Network error while saving group settings." });
    } finally {
      setBusyKey(null);
    }
  }

  async function handleArchiveGroup() {
    setFeedback(null);
    setBusyKey("archive-group");
    try {
      const res = await fetch(`/api/groups/${group.id}`, { method: "DELETE" });
      const payload = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        mode?: "ARCHIVED" | "DELETED";
        error?: string;
      };
      if (!res.ok || !payload.ok) {
        setFeedback({ kind: "err", text: payload.error ?? "Unable to archive group." });
        return;
      }
      if (payload.mode === "DELETED") {
        router.push("/dashboard/groups");
        router.refresh();
        return;
      }
      setGroup((prev) => ({ ...prev, archivedAt: new Date().toISOString() }));
      setFeedback({
        kind: "ok",
        text: "Group archived because it has hosted events. Existing records remain preserved.",
      });
      router.refresh();
    } catch {
      setFeedback({ kind: "err", text: "Network error while archiving group." });
    } finally {
      setBusyKey(null);
    }
  }

  const tabs: Array<{ id: WorkspaceTab; label: string; visible: boolean }> = [
    { id: "members", label: `Members (${members.length})`, visible: true },
    {
      id: "invites",
      label: canManage
        ? `Invites & Requests (${invites.length + joinRequests.length})`
        : "Refer a Peer",
      visible: canInviteOrRefer,
    },
    { id: "events", label: `Events (${initialEvents.length})`, visible: true },
    { id: "settings", label: "Settings", visible: isOwner },
  ];

  return (
    <div className="space-y-6">
      <Link
        href="/dashboard/groups"
        className="inline-flex items-center gap-1.5 text-sm font-medium text-muted hover:text-ink"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Back to Groups
      </Link>

      {/* Group Header */}
      <section className="enrow-frost-card rounded-2xl p-5 sm:p-6">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
          <div className="flex items-start gap-4">
            {group.avatarUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={group.avatarUrl}
                alt={group.name}
                className="h-14 w-14 rounded-2xl border border-border object-cover"
              />
            ) : (
              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-subtle text-lg font-bold text-ink">
                {group.name.slice(0, 2).toUpperCase()}
              </div>
            )}
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-2xl font-bold tracking-tight text-ink">{group.name}</h1>
                <span className="inline-flex items-center gap-1 rounded-full bg-subtle px-2.5 py-0.5 text-xs font-semibold text-ink">
                  <Shield className="h-3 w-3 text-accent" aria-hidden="true" />
                  {group.myRole}
                </span>
                {group.archivedAt && (
                  <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-900">
                    Archived
                  </span>
                )}
              </div>
              <p className="mt-1 text-sm text-muted">{group.description || "No description yet."}</p>
              <div className="mt-2 flex flex-wrap items-center gap-3 text-xs">
                <Link
                  href={`/groups/${group.slug}`}
                  className="font-mono font-medium text-accent hover:underline"
                >
                  /groups/{group.slug}
                </Link>
                {canManage && group.joinCode && (
                  <>
                    <span className="inline-flex items-center gap-1.5 rounded-md border border-border bg-canvas px-2.5 py-1 font-mono font-semibold text-ink">
                      {group.joinCode}
                      <button
                        type="button"
                        onClick={handleCopyCode}
                        aria-label="Copy join code"
                        className="text-muted hover:text-ink"
                      >
                        {copiedCode ? (
                          <Check className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                      </button>
                    </span>
                    <button
                      type="button"
                      onClick={handleCopyInviteLink}
                      className="inline-flex items-center gap-1 rounded-md border border-border bg-surface px-2.5 py-1 font-medium text-ink hover:bg-subtle"
                    >
                      {copiedLink ? (
                        <Check className="h-3 w-3 text-emerald-700" aria-hidden="true" />
                      ) : (
                        <Copy className="h-3 w-3 text-accent" aria-hidden="true" />
                      )}
                      {copiedLink ? "Link copied" : "Copy invite link"}
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canManage && (
              <Link
                href={`/dashboard/groups/${group.slug}/payouts`}
                className="enrow-pressable inline-flex min-h-[42px] items-center justify-center rounded-lg border border-border bg-surface px-3.5 py-2 text-xs font-semibold text-ink hover:bg-subtle"
              >
                Payouts
              </Link>
            )}
            {canManage && !group.archivedAt && (
              <Link
                href={`/dashboard/events/new?groupId=${group.id}`}
                className="enrow-pressable enrow-hover-lift inline-flex min-h-[42px] items-center justify-center rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-white hover:bg-accent-hover"
              >
                Create Group Event
              </Link>
            )}
            {!isOwner && (
              <button
                type="button"
                disabled={busyKey === `remove:${currentUserId}`}
                onClick={() => void handleRemoveOrLeave(currentUserId)}
                className="enrow-pressable inline-flex min-h-[42px] items-center justify-center rounded-lg border border-border bg-surface px-3.5 py-2 text-xs font-semibold text-ink hover:bg-subtle"
              >
                Leave Group
              </button>
            )}
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="mt-6 flex flex-wrap gap-1.5 border-t border-border pt-4">
          {tabs
            .filter((t) => t.visible)
            .map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`enrow-pressable rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
                  activeTab === tab.id
                    ? "bg-ink text-white"
                    : "bg-subtle text-muted hover:text-ink"
                }`}
              >
                {tab.label}
              </button>
            ))}
        </div>
      </section>

      {feedback && (
        <div
          role={feedback.kind === "err" ? "alert" : "status"}
          className={`rounded-xl border px-4 py-3 text-sm ${
            feedback.kind === "err"
              ? "border-red-200 bg-red-50 text-red-900"
              : "border-emerald-200 bg-emerald-50 text-emerald-950"
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Members Tab */}
      {activeTab === "members" && (
        <section className="rounded-2xl border border-border bg-surface p-5 shadow-xs sm:p-6">
          <h2 className="flex items-center gap-2 text-base font-semibold text-ink">
            <Users className="h-4 w-4 text-accent" aria-hidden="true" />
            Roster &amp; Roles
          </h2>
          <div className="mt-4 divide-y divide-border">
            {members.map((member) => {
              const canEditThisMember =
                member.role !== "OWNER" &&
                member.userId !== currentUserId &&
                (isOwner ||
                  (group.myRole === "ADMIN" &&
                    (member.role === "STAFF" || member.role === "MEMBER")));

              return (
                <div
                  key={member.userId}
                  className="flex flex-col justify-between gap-3 py-3.5 sm:flex-row sm:items-center"
                >
                  <div>
                    <Link
                      href={`/u/${member.username}`}
                      className="font-semibold text-ink hover:text-accent hover:underline"
                    >
                      {member.fullName}
                    </Link>
                    <p className="font-mono text-xs text-muted">@{member.username}</p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {canEditThisMember ? (
                      <select
                        aria-label={`Role for ${member.username}`}
                        value={member.role}
                        disabled={busyKey === `role:${member.userId}`}
                        onChange={(e) =>
                          void handleRoleChange(
                            member.userId,
                            e.target.value as "ADMIN" | "STAFF" | "MEMBER",
                          )
                        }
                        className="min-h-[38px] rounded-lg border border-border bg-canvas px-2.5 py-1.5 text-xs font-semibold text-ink"
                      >
                        {isOwner && <option value="ADMIN">Admin</option>}
                        <option value="STAFF">Staff</option>
                        <option value="MEMBER">Member</option>
                      </select>
                    ) : (
                      <span className="rounded-full bg-subtle px-2.5 py-1 text-xs font-semibold text-ink">
                        {member.role}
                      </span>
                    )}

                    {isOwner && member.userId !== currentUserId && (
                      <button
                        type="button"
                        disabled={busyKey === `transfer:${member.userId}`}
                        onClick={() => void handleTransferOwnership(member.userId, member.username)}
                        className="enrow-pressable min-h-[38px] rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs font-semibold text-ink hover:bg-subtle"
                      >
                        Make Owner
                      </button>
                    )}

                    {canEditThisMember && (
                      <button
                        type="button"
                        disabled={busyKey === `remove:${member.userId}`}
                        onClick={() => void handleRemoveOrLeave(member.userId)}
                        className="enrow-pressable min-h-[38px] rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs font-semibold text-red-800 hover:bg-red-100"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Invites & Join Requests Tab */}
      {activeTab === "invites" && canInviteOrRefer && (
        <div className="space-y-6">
          {!group.archivedAt && (
            <section className="rounded-2xl border border-border bg-surface p-5 shadow-xs sm:p-6">
              <h2 className="flex items-center gap-2 text-base font-semibold text-ink">
                <UserPlus className="h-4 w-4 text-accent" aria-hidden="true" />
                {canManage ? "Invite by @username or Email" : "Refer a Peer (Member Only)"}
              </h2>
              <p className="mt-1 text-sm text-muted">
                {canManage
                  ? "Recipients always choose to accept or decline before joining the roster."
                  : "Member referrals go to your group Owner or Admin for review before an invite is sent."}
              </p>

              <form onSubmit={handleSendInvite} className="mt-4 space-y-4">
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setInviteMode("username")}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                      inviteMode === "username"
                        ? "bg-ink text-white"
                        : "bg-subtle text-muted hover:text-ink"
                    }`}
                  >
                    @username
                  </button>
                  <button
                    type="button"
                    onClick={() => setInviteMode("email")}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                      inviteMode === "email"
                        ? "bg-ink text-white"
                        : "bg-subtle text-muted hover:text-ink"
                    }`}
                  >
                    Email Address
                  </button>
                </div>

                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="sm:col-span-2">
                    {inviteMode === "username" ? (
                      <>
                        <label htmlFor="invite-username" className="block text-xs font-medium text-ink">
                          EnRow Username
                        </label>
                        <input
                          id="invite-username"
                          type="text"
                          required
                          value={inviteUsername}
                          onChange={(e) => setInviteUsername(e.target.value)}
                          placeholder="@jamie_cruz"
                          className="mt-1 min-h-[42px] w-full rounded-lg border border-border bg-canvas px-3 py-2 text-sm text-ink outline-none focus:border-accent"
                        />
                      </>
                    ) : (
                      <>
                        <label htmlFor="invite-email" className="block text-xs font-medium text-ink">
                          Email Address
                        </label>
                        <input
                          id="invite-email"
                          type="email"
                          required
                          value={inviteEmail}
                          onChange={(e) => setInviteEmail(e.target.value)}
                          placeholder="peer@example.com"
                          className="mt-1 min-h-[42px] w-full rounded-lg border border-border bg-canvas px-3 py-2 text-sm text-ink outline-none focus:border-accent"
                        />
                      </>
                    )}
                  </div>

                  {canManage && (
                    <div>
                      <label htmlFor="invite-role" className="block text-xs font-medium text-ink">
                        Proposed Role
                      </label>
                      <select
                        id="invite-role"
                        value={inviteRole}
                        onChange={(e) =>
                          setInviteRole(e.target.value as "ADMIN" | "STAFF" | "MEMBER")
                        }
                        className="mt-1 min-h-[42px] w-full rounded-lg border border-border bg-canvas px-3 py-2 text-sm text-ink"
                      >
                        {isOwner && <option value="ADMIN">Admin</option>}
                        <option value="STAFF">Staff</option>
                        <option value="MEMBER">Member</option>
                      </select>
                    </div>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={busyKey === "send-invite"}
                  className="enrow-pressable inline-flex min-h-[42px] items-center justify-center rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-white hover:bg-accent-hover disabled:opacity-60"
                >
                  {busyKey === "send-invite"
                    ? "Sending..."
                    : canManage
                      ? "Send Invite"
                      : "Submit Referral"}
                </button>
              </form>
            </section>
          )}

          {canManage && (
            <section className="rounded-2xl border border-border bg-surface p-5 shadow-xs sm:p-6">
              <h3 className="text-base font-semibold text-ink">
                Pending Join Requests ({joinRequests.length})
              </h3>
              {joinRequests.length === 0 ? (
                <p className="mt-2 text-sm text-muted">No pending join requests.</p>
              ) : (
                <div className="mt-3 divide-y divide-border">
                  {joinRequests.map((req) => (
                    <div
                      key={req.id}
                      className="flex flex-col justify-between gap-3 py-3 sm:flex-row sm:items-center"
                    >
                      <div>
                        <p className="font-semibold text-ink">{req.fullName}</p>
                        <p className="font-mono text-xs text-muted">@{req.username}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={busyKey === `req:${req.id}`}
                          onClick={() => void handleJoinRequestReview(req.id, "approve")}
                          className="enrow-pressable inline-flex min-h-[38px] items-center gap-1 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-white hover:bg-accent-hover"
                        >
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          Approve Request
                        </button>
                        <button
                          type="button"
                          disabled={busyKey === `req:${req.id}`}
                          onClick={() => void handleJoinRequestReview(req.id, "reject")}
                          className="enrow-pressable inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-border bg-surface px-3 py-1.5 text-xs font-semibold text-ink hover:bg-subtle"
                        >
                          <X className="h-3.5 w-3.5" aria-hidden="true" />
                          Reject Request
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <h3 className="mt-6 text-base font-semibold text-ink">
                Pending Invites &amp; Member Referrals ({invites.length})
              </h3>
              {invites.length === 0 ? (
                <p className="mt-2 text-sm text-muted">No pending invites or referrals.</p>
              ) : (
                <div className="mt-3 divide-y divide-border">
                  {invites.map((inv) => {
                    const needsApproval = inv.isMemberReferral && !inv.adminApprovedAt;
                    const label = inv.targetUsername
                      ? `@${inv.targetUsername}`
                      : inv.targetEmail ?? "Recipient";

                    return (
                      <div
                        key={inv.id}
                        className="flex flex-col justify-between gap-3 py-3 sm:flex-row sm:items-center"
                      >
                        <div>
                          <p className="font-semibold text-ink">{label}</p>
                          <p className="text-xs text-muted">
                            Role: <span className="font-medium text-ink">{inv.invitedRole}</span>
                            {inv.inviterUsername ? ` · Referred by @${inv.inviterUsername}` : ""}
                            {needsApproval ? " · Waiting for Owner/Admin approval" : " · Active invite"}
                          </p>
                        </div>

                        {needsApproval && (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={busyKey === `inv:${inv.id}`}
                              onClick={() => void handleInviteReview(inv.id, "approve")}
                              className="enrow-pressable inline-flex min-h-[38px] items-center gap-1 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-white hover:bg-accent-hover"
                            >
                              <Check className="h-3.5 w-3.5" aria-hidden="true" />
                              Approve Referral
                            </button>
                            <button
                              type="button"
                              disabled={busyKey === `inv:${inv.id}`}
                              onClick={() => void handleInviteReview(inv.id, "reject")}
                              className="enrow-pressable inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-border bg-surface px-3 py-1.5 text-xs font-semibold text-ink hover:bg-subtle"
                            >
                              <X className="h-3.5 w-3.5" aria-hidden="true" />
                              Reject Referral
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          )}
        </div>
      )}

      {/* Events Tab */}
      {activeTab === "events" && (
        <section className="rounded-2xl border border-border bg-surface p-5 shadow-xs sm:p-6">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-base font-semibold text-ink">
              <Calendar className="h-4 w-4 text-accent" aria-hidden="true" />
              Group Events
            </h2>
            {canManage && !group.archivedAt && (
              <Link
                href={`/dashboard/events/new?groupId=${group.id}`}
                className="text-xs font-semibold text-accent hover:underline"
              >
                + New Group Event
              </Link>
            )}
          </div>

          {initialEvents.length === 0 ? (
            <p className="mt-4 text-sm text-muted">No events hosted by this group yet.</p>
          ) : (
            <div className="mt-4 divide-y divide-border">
              {initialEvents.map((ev) => (
                <div
                  key={ev.id}
                  className="flex flex-col justify-between gap-3 py-3.5 sm:flex-row sm:items-center"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-ink">{ev.title}</span>
                      <span className="rounded-md bg-subtle px-2 py-0.5 text-[11px] font-semibold text-ink">
                        {ev.visibility === "GROUP_ONLY" ? "Group Only" : ev.visibility}
                      </span>
                      <span className="rounded-md bg-subtle px-2 py-0.5 text-[11px] font-medium text-muted">
                        {ev.status}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-muted">{ev.venueName}</p>
                  </div>
                  <div className="flex items-center gap-3 text-xs font-semibold">
                    <Link href={`/e/${ev.slug}`} className="text-muted hover:text-ink hover:underline">
                      Event Page
                    </Link>
                    {canManage && (
                      <Link
                        href={`/dashboard/events/${ev.id}`}
                        className="text-accent hover:underline"
                      >
                        Manage
                      </Link>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Settings Tab (OWNER only) */}
      {activeTab === "settings" && isOwner && (
        <div className="space-y-6">
          <section className="rounded-2xl border border-border bg-surface p-5 shadow-xs sm:p-6">
            <h2 className="text-base font-semibold text-ink">Group Settings</h2>
            <div className="mt-4 space-y-4">
              <div>
                <label htmlFor="edit-group-name" className="block text-sm font-medium text-ink">
                  Group Name
                </label>
                <input
                  id="edit-group-name"
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="mt-1.5 min-h-[44px] w-full rounded-lg border border-border bg-canvas px-3.5 py-2 text-sm text-ink outline-none focus:border-accent"
                />
              </div>

              <div>
                <label htmlFor="edit-group-desc" className="block text-sm font-medium text-ink">
                  Description
                </label>
                <textarea
                  id="edit-group-desc"
                  rows={3}
                  value={editDescription}
                  onChange={(e) => setEditDescription(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-border bg-canvas px-3.5 py-2 text-sm text-ink outline-none focus:border-accent"
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="edit-join-mode" className="block text-sm font-medium text-ink">
                    Join Policy
                  </label>
                  <select
                    id="edit-join-mode"
                    value={editJoinMode}
                    onChange={(e) =>
                      setEditJoinMode(e.target.value as "INSTANT" | "APPROVAL_REQUIRED")
                    }
                    className="mt-1.5 min-h-[44px] w-full rounded-lg border border-border bg-canvas px-3.5 py-2 text-sm text-ink"
                  >
                    <option value="APPROVAL_REQUIRED">Approval Required</option>
                    <option value="INSTANT">Instant Join via Code</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="edit-max-members" className="block text-sm font-medium text-ink">
                    Member Limit
                  </label>
                  <input
                    id="edit-max-members"
                    type="number"
                    min={1}
                    max={10000}
                    value={editMaxMembers}
                    onChange={(e) => setEditMaxMembers(e.target.value)}
                    placeholder="Unlimited"
                    className="mt-1.5 min-h-[44px] w-full rounded-lg border border-border bg-canvas px-3.5 py-2 text-sm tabular-nums text-ink outline-none focus:border-accent"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="edit-group-avatar" className="block text-sm font-medium text-ink">
                  Group Logo / Avatar
                </label>
                <div className="mt-1.5 flex items-center gap-3">
                  <label
                    htmlFor="edit-group-avatar"
                    className="enrow-pressable inline-flex min-h-[42px] cursor-pointer items-center gap-2 rounded-lg border border-border bg-surface px-3.5 py-2 text-xs font-semibold text-ink hover:bg-subtle"
                  >
                    <ImagePlus className="h-4 w-4 text-accent" aria-hidden="true" />
                    {uploadingAvatar ? "Uploading..." : "Replace Logo"}
                  </label>
                  <input
                    id="edit-group-avatar"
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="sr-only"
                    onChange={(e) => void handleAvatarUpload(e.target.files?.[0])}
                  />
                  {editAvatarUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={editAvatarUrl}
                      alt="Group avatar preview"
                      className="h-11 w-11 rounded-xl border border-border object-cover"
                    />
                  )}
                </div>
              </div>

              <div className="flex flex-wrap gap-3 pt-2">
                <button
                  type="button"
                  disabled={busyKey !== null || Boolean(group.archivedAt)}
                  onClick={() => void handleSaveSettings(false)}
                  className="enrow-pressable inline-flex min-h-[44px] items-center justify-center rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white hover:bg-accent-hover disabled:opacity-60"
                >
                  {busyKey === "save-settings" ? "Saving..." : "Save Changes"}
                </button>

                <button
                  type="button"
                  disabled={busyKey !== null || Boolean(group.archivedAt)}
                  onClick={() => void handleSaveSettings(true)}
                  className="enrow-pressable inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-border bg-surface px-4 py-2 text-sm font-semibold text-ink hover:bg-subtle disabled:opacity-60"
                >
                  <RefreshCw className="h-4 w-4" aria-hidden="true" />
                  {busyKey === "rotate-code" ? "Rotating..." : "Rotate Join Code"}
                </button>
              </div>
            </div>
          </section>

          <section className="rounded-2xl border border-red-200 bg-red-50/60 p-5 sm:p-6">
            <h3 className="text-base font-semibold text-red-950">Close or Archive Group</h3>
            <p className="mt-1 text-sm text-red-900">
              Groups with existing events are archived so attendee tickets stay intact; groups with zero events are permanently deleted.
            </p>
            <button
              type="button"
              disabled={busyKey !== null || Boolean(group.archivedAt)}
              onClick={() => void handleArchiveGroup()}
              className="enrow-pressable mt-4 inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-red-700 px-4 py-2 text-xs font-semibold text-white hover:bg-red-800 disabled:opacity-60"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              {busyKey === "archive-group" ? "Archiving..." : "Archive Group"}
            </button>
          </section>
        </div>
      )}
    </div>
  );
}
