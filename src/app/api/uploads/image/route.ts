import { NextResponse } from "next/server";
import { z } from "zod";
import {
  ImageUploadError,
  uploadPublicMediaImage,
} from "@/lib/server/uploads/image-upload";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const uploadKindSchema = z.enum(["avatar", "group_avatar", "event_banner", "payout_qr"]);

export async function POST(request: Request) {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json({ error: "Invalid multipart form data" }, { status: 400 });
  }

  const parsedKind = uploadKindSchema.safeParse(formData.get("kind"));
  if (!parsedKind.success) {
    return NextResponse.json({ error: "Invalid upload kind" }, { status: 400 });
  }

  const fileEntry = formData.get("file");
  if (
    !fileEntry ||
    typeof fileEntry === "string" ||
    typeof (fileEntry as { arrayBuffer?: unknown }).arrayBuffer !== "function"
  ) {
    return NextResponse.json({ error: "Image file is required" }, { status: 400 });
  }

  const rawBuffer = Buffer.from(
    await (fileEntry as { arrayBuffer: () => Promise<ArrayBuffer> }).arrayBuffer(),
  );

  try {
    const uploaded = await uploadPublicMediaImage({
      kind: parsedKind.data,
      ownerId: user.id,
      rawBuffer,
    });
    return NextResponse.json(uploaded, { status: 200 });
  } catch (err) {
    if (err instanceof ImageUploadError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to process uploaded image" }, { status: 500 });
  }
}
