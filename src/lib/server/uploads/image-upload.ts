import "server-only";
import crypto from "node:crypto";
import sharp, { type Metadata } from "sharp";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export type PublicImageKind = "avatar" | "group_avatar" | "event_banner" | "payout_qr";
export type AllowedImageMime = "image/jpeg" | "image/png" | "image/webp";

export class ImageUploadError extends Error {
  readonly status: 400 | 413 | 500;

  constructor(message: string, status: 400 | 413 | 500 = 400) {
    super(message);
    this.name = "ImageUploadError";
    this.status = status;
  }
}

const PUBLIC_KIND_CONFIG: Record<
  PublicImageKind,
  { folder: string; maxBytes: number; maxWidth: number; maxHeight: number; fit: "cover" | "inside" }
> = {
  avatar: {
    folder: "avatars",
    maxBytes: 2 * 1024 * 1024,
    maxWidth: 512,
    maxHeight: 512,
    fit: "cover",
  },
  group_avatar: {
    folder: "group-avatars",
    maxBytes: 2 * 1024 * 1024,
    maxWidth: 512,
    maxHeight: 512,
    fit: "cover",
  },
  event_banner: {
    folder: "event-banners",
    maxBytes: 5 * 1024 * 1024,
    maxWidth: 1600,
    maxHeight: 900,
    fit: "inside",
  },
  payout_qr: {
    folder: "payout-qrs",
    maxBytes: 5 * 1024 * 1024,
    maxWidth: 1000,
    maxHeight: 1000,
    fit: "inside",
  },
};

function looksLikeSvgOrXml(buffer: Buffer): boolean {
  const head = buffer
    .subarray(0, 512)
    .toString("utf8")
    .replace(/^\uFEFF/, "")
    .trimStart()
    .toLowerCase();
  return head.startsWith("<svg") || head.startsWith("<?xml") || head.startsWith("<!doctype svg");
}

export async function validateAndSanitizeImage(
  buffer: Buffer,
  options: {
    maxBytes: number;
    maxWidth: number;
    maxHeight: number;
    fit: "cover" | "inside";
  },
): Promise<{
  buffer: Buffer;
  mimeType: AllowedImageMime;
  extension: "jpg" | "png" | "webp";
  width: number;
  height: number;
}> {
  if (buffer.byteLength === 0) {
    throw new ImageUploadError("Image file is empty.", 400);
  }
  if (buffer.byteLength > options.maxBytes) {
    const maxMb = (options.maxBytes / (1024 * 1024)).toFixed(0);
    throw new ImageUploadError(`Image exceeds maximum allowed size (${maxMb} MB).`, 413);
  }
  if (looksLikeSvgOrXml(buffer)) {
    throw new ImageUploadError("SVG and XML files are strictly blocked.", 400);
  }

  let metadata: Metadata;
  try {
    metadata = await sharp(buffer, { limitInputPixels: 25_000_000 }).metadata();
  } catch {
    throw new ImageUploadError("Invalid or corrupted image file.", 400);
  }

  const fmt = metadata.format;
  if (fmt !== "jpeg" && fmt !== "png" && fmt !== "webp") {
    throw new ImageUploadError(
      "Only JPEG, PNG, and WEBP images are allowed (SVG is blocked).",
      400,
    );
  }

  let cleanBuffer: Buffer;
  let mimeType: AllowedImageMime;
  let extension: "jpg" | "png" | "webp";
  let outWidth = 0;
  let outHeight = 0;

  try {
    // Re-encode without .withMetadata() to strip all EXIF, GPS, and embedded comments
    const pipeline = sharp(buffer, { limitInputPixels: 25_000_000 })
      .rotate()
      .resize(options.maxWidth, options.maxHeight, {
        fit: options.fit,
        withoutEnlargement: true,
      });

    if (fmt === "jpeg") {
      cleanBuffer = await pipeline.jpeg({ quality: 86, mozjpeg: true }).toBuffer();
      mimeType = "image/jpeg";
      extension = "jpg";
    } else if (fmt === "png") {
      cleanBuffer = await pipeline.png({ compressionLevel: 9 }).toBuffer();
      mimeType = "image/png";
      extension = "png";
    } else {
      cleanBuffer = await pipeline.webp({ quality: 86 }).toBuffer();
      mimeType = "image/webp";
      extension = "webp";
    }

    const outMeta = await sharp(cleanBuffer).metadata();
    outWidth = outMeta.width ?? 0;
    outHeight = outMeta.height ?? 0;
  } catch {
    throw new ImageUploadError("Invalid or corrupted image file.", 400);
  }

  return {
    buffer: cleanBuffer,
    mimeType,
    extension,
    width: outWidth,
    height: outHeight,
  };
}

export async function uploadPublicMediaImage(params: {
  kind: PublicImageKind;
  ownerId: string;
  rawBuffer: Buffer;
}): Promise<{ path: string; publicUrl: string }> {
  const cfg = PUBLIC_KIND_CONFIG[params.kind];
  const sanitized = await validateAndSanitizeImage(params.rawBuffer, {
    maxBytes: cfg.maxBytes,
    maxWidth: cfg.maxWidth,
    maxHeight: cfg.maxHeight,
    fit: cfg.fit,
  });

  const path = `${cfg.folder}/${params.ownerId}/${crypto.randomUUID()}.${sanitized.extension}`;
  const admin = createAdminSupabaseClient();
  const { error } = await admin.storage.from("public-media").upload(path, sanitized.buffer, {
    contentType: sanitized.mimeType,
    upsert: false,
  });

  if (error) {
    throw new ImageUploadError(`Storage upload failed: ${error.message}`, 500);
  }

  const { data } = admin.storage.from("public-media").getPublicUrl(path);
  return { path, publicUrl: data.publicUrl };
}

export async function uploadPrivatePaymentProof(params: {
  eventId: string;
  ticketId: string;
  rawBuffer: Buffer;
}): Promise<{ path: string }> {
  const sanitized = await validateAndSanitizeImage(params.rawBuffer, {
    maxBytes: 5 * 1024 * 1024,
    maxWidth: 1600,
    maxHeight: 1600,
    fit: "inside",
  });

  const path = `${params.eventId}/${params.ticketId}/${crypto.randomUUID()}.${sanitized.extension}`;
  const admin = createAdminSupabaseClient();
  const { error } = await admin.storage.from("payment-proofs").upload(path, sanitized.buffer, {
    contentType: sanitized.mimeType,
    upsert: false,
  });

  if (error) {
    throw new ImageUploadError(`Private proof upload failed: ${error.message}`, 500);
  }

  return { path };
}
