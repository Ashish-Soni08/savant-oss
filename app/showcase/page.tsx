import type { Metadata } from "next"
import { ShowcaseView } from "@/components/showcase-view"
import { loadShowcaseData } from "@/lib/savant-oss/showcase-data"

export const metadata: Metadata = {
  title: "Verified Live Run Replay — savant-oss",
  description:
    "Inspect three real Dec 18, 2026 SubQ Savant whole-repo versus same-model Top-K RAG benchmark runs with exact provider telemetry and upstream PR ground truth.",
}

export const dynamic = "force-static"

export default function ShowcasePage() {
  return <ShowcaseView data={loadShowcaseData()} />
}
