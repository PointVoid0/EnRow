// @vitest-environment node
import sharp from "sharp";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockGetUser, mockStorageUpload, mockGetPublicUrl } = vi.hoisted(() => ({
  mockGetUser: vi.fn(),
  mockStorageUpload: vi.fn(),
  mockGetPublicUrl: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: async () => ({
    auth: { getUser: mockGetUser },
  }),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminSupabaseClient: () => ({
    storage: {
      from: () => ({
        upload: mockStorageUpload,
        getPublicUrl: mockGetPublicUrl,
      }),
    },
  }),
}));

import { POST as uploadImagePost } from "@/app/api/uploads/image/route";
import {
  ImageUploadError,
  validateAndSanitizeImage,
} from "@/lib/server/uploads/image-upload";

describe("Hardened sharp Image Upload Pipeline & API", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockStorageUpload.mockResolvedValue({ error: null });
    mockGetPublicUrl.mockImplementation((path: string) => ({
      data: { publicUrl: `http://127.0.0.1:54321/storage/v1/object/public/public-media/${path}` },
    }));
  });

  it("rejects raw SVG and disguised SVG-as-PNG payloads", async () => {
    const rawSvg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    await expect(
      validateAndSanitizeImage(rawSvg, {
        maxBytes: 2 * 1024 * 1024,
        maxWidth: 512,
        maxHeight: 512,
        fit: "cover",
      }),
    ).rejects.toThrow(ImageUploadError);

    const xmlSvg = Buffer.from('<?xml version="1.0"?><svg onload="alert(1)"></svg>');
    await expect(
      validateAndSanitizeImage(xmlSvg, {
        maxBytes: 2 * 1024 * 1024,
        maxWidth: 512,
        maxHeight: 512,
        fit: "cover",
      }),
    ).rejects.toThrow(/SVG/i);
  });

  it("rejects oversized buffers and strips EXIF metadata while preserving PNG/JPEG/WEBP", async () => {
    const jpegWithExif = await sharp({
      create: { width: 800, height: 600, channels: 3, background: { r: 29, g: 78, b: 216 } },
    })
      .jpeg()
      .withMetadata({ exif: { IFD0: { Artist: "Private GPS Device" } } })
      .toBuffer();

    // Confirm input actually carries EXIF before sanitization
    const beforeMeta = await sharp(jpegWithExif).metadata();
    expect(beforeMeta.exif).toBeDefined();

    const sanitized = await validateAndSanitizeImage(jpegWithExif, {
      maxBytes: 5 * 1024 * 1024,
      maxWidth: 512,
      maxHeight: 512,
      fit: "cover",
    });
    expect(sanitized.mimeType).toBe("image/jpeg");
    expect(sanitized.extension).toBe("jpg");

    const afterMeta = await sharp(sanitized.buffer).metadata();
    expect(afterMeta.exif).toBeUndefined();
    expect(afterMeta.width).toBeLessThanOrEqual(512);

    const tinyCapError = await validateAndSanitizeImage(jpegWithExif, {
      maxBytes: 100,
      maxWidth: 512,
      maxHeight: 512,
      fit: "cover",
    }).catch((err: unknown) => err);
    expect(tinyCapError).toBeInstanceOf(ImageUploadError);
    expect((tinyCapError as ImageUploadError).status).toBe(413);
  });

  it("POST /api/uploads/image enforces authentication, blocks disguised SVGs with 400, and uploads sanitized PNGs", async () => {
    // 1. Unauthenticated -> 401
    mockGetUser.mockResolvedValueOnce({ data: { user: null } });
    const unauthReq = new Request("http://localhost:3000/api/uploads/image", {
      method: "POST",
      body: new FormData(),
    });
    const unauthRes = await uploadImagePost(unauthReq);
    expect(unauthRes.status).toBe(401);

    // 2. Authenticated disguised SVG -> 400
    mockGetUser.mockResolvedValueOnce({
      data: { user: { id: "11111111-1111-4111-8111-111111111111" } },
    });
    const svgForm = new FormData();
    svgForm.set("kind", "avatar");
    svgForm.set(
      "file",
      new File(['<svg onload="alert(1)"></svg>'], "avatar.png", { type: "image/png" }),
    );
    const svgRes = await uploadImagePost(
      new Request("http://localhost:3000/api/uploads/image", { method: "POST", body: svgForm }),
    );
    const svgJson = (await svgRes.json()) as { error?: string };
    expect(svgRes.status).toBe(400);
    expect(svgJson.error).toMatch(/SVG/i);
    expect(mockStorageUpload).not.toHaveBeenCalled();

    // 3. Valid PNG avatar -> 200 { path, publicUrl }
    mockGetUser.mockResolvedValueOnce({
      data: { user: { id: "11111111-1111-4111-8111-111111111111" } },
    });
    const pngBuf = await sharp({
      create: { width: 120, height: 120, channels: 4, background: { r: 16, g: 185, b: 129, alpha: 1 } },
    })
      .png()
      .toBuffer();
    const okForm = new FormData();
    okForm.set("kind", "avatar");
    okForm.set("file", new File([new Uint8Array(pngBuf)], "avatar.png", { type: "image/png" }));
    const okRes = await uploadImagePost(
      new Request("http://localhost:3000/api/uploads/image", { method: "POST", body: okForm }),
    );
    const json = (await okRes.json()) as { path: string; publicUrl: string; error?: string };
    expect(json.error).toBeUndefined();
    expect(okRes.status).toBe(200);
    expect(json.path).toMatch(/^avatars\/11111111-1111-4111-8111-111111111111\/.+\.png$/);
    expect(json.publicUrl).toContain("public-media");
    expect(mockStorageUpload).toHaveBeenCalledTimes(1);
  });
});
