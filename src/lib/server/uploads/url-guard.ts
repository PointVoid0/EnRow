import { getPublicEnv } from "@/lib/env";

export type OwnedMediaFolder = "avatars" | "group-avatars" | "event-banners" | "payout-qrs";

/**
 * Verifies that a supplied public-media URL belongs to this project's `public-media`
 * bucket under the authenticated user's own `<folder>/<userId>/...` prefix, rejecting
 * query/hash strings or percent-encoded path traversal.
 */
export function isOwnedPublicMediaUrl(
  rawUrl: string,
  folder: OwnedMediaFolder,
  userId: string,
): boolean {
  try {
    const expectedOrigin = new URL(getPublicEnv().NEXT_PUBLIC_SUPABASE_URL).origin;
    const parsed = new URL(rawUrl);
    if (parsed.origin !== expectedOrigin || parsed.search || parsed.hash) {
      return false;
    }

    const decodedPath = decodeURIComponent(parsed.pathname);
    if (decodedPath.includes("..") || decodedPath.includes("\\")) {
      return false;
    }

    const expectedPrefix = `/storage/v1/object/public/public-media/${folder}/${userId}/`;
    if (!parsed.pathname.startsWith(expectedPrefix) || !decodedPath.startsWith(expectedPrefix)) {
      return false;
    }

    const fileSegment = decodedPath.slice(expectedPrefix.length);
    return /^[a-zA-Z0-9._-]+$/.test(fileSegment);
  } catch {
    return false;
  }
}
