import "server-only";
import { getPublicEnv } from "@/lib/env";

export type PublicMediaFolder = "avatars" | "group-avatars" | "event-banners";

export function isOwnedPublicMediaUrl(
  rawUrl: string,
  folder: PublicMediaFolder,
  userId: string,
): boolean {
  try {
    const expectedOrigin = new URL(getPublicEnv().NEXT_PUBLIC_SUPABASE_URL).origin;
    const parsedUrl = new URL(rawUrl);
    if (parsedUrl.origin !== expectedOrigin) {
      return false;
    }
    if (parsedUrl.pathname.includes("..")) {
      return false;
    }
    return parsedUrl.pathname.startsWith(
      `/storage/v1/object/public/public-media/${folder}/${userId}/`,
    );
  } catch {
    return false;
  }
}
