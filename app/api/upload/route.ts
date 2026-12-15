import type { NextRequest } from "next/server";
import { saveAndInspectUpload } from "@/lib/file-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const formData = await request.formData();
    const file = formData.get("file");
    if (!(file instanceof File)) {
      return Response.json({ error: "Missing multipart 'file' field." }, { status: 400 });
    }
    if (file.size > 50 * 1024 * 1024) {
      return Response.json({ error: "File exceeds 50 MB limit." }, { status: 413 });
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const metadata = await saveAndInspectUpload(file.name, file.type, buffer);
    return Response.json({ ok: true, file: metadata });
  } catch (err) {
    return Response.json(
      { error: err instanceof Error ? err.message : "Upload failed." },
      { status: 500 },
    );
  }
}
