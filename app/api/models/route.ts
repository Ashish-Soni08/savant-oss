import { discoverDroidModels, hasDroidCredentials } from "@/lib/droid-runtime";
import { getDefaultWorkspaceCwd } from "@/lib/workspace-path";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const { models, source } = await discoverDroidModels();
  return Response.json({
    models,
    source,
    hasCredentials: hasDroidCredentials(),
    defaultWorkspace: getDefaultWorkspaceCwd(),
  });
}
