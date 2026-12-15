# openui-droid

**Burn The Chat — Application Track Entry**

`openui-droid` turns **Factory Droid** into a multimodal, generative-UI workspace built with **OpenUI Lang** (`@openuidev/react-lang`, `@openuidev/lang-core`, `@openuidev/intelligent-ui-library`), **shadcn/ui (`--base ui-sdk`)** backed by `@ui-sdk/react` primitives + `createAgent()`, and **`@factory/droid-sdk/node`**.

Instead of dumping walls of markdown into a narrow chat column, dropping a file or asking Droid streams the exact interactive studio for the job — and Droid can inspect and drive mounted UI controls directly through `@ui-sdk/react/agent`.

## Multimodal Studios

| Modality | Studio Component | Interactive Capabilities |
| --- | --- | --- |
| **PDF** (`.pdf`) | `PdfAnnotator` | Real `pdfjs-dist` canvas rendering, clickable AI highlights with page jumping, severity filtering, user-added highlights, JSON export |
| **Code & Git Diffs** | `DiffReviewStudio` + `SpecDecisionCard` | Side-by-side hunk diffs, severity/queue filters, one-click Apply Fix / Add Test / Dismiss, RFC architecture sign-off gates |
| **Images** (`.png`/`.jpg`/`.webp`) | `ImageInspector` | Pan/zoom inspector, clickable AI coordinate pins, click-to-pin, and `@ui-sdk/react/image-cropper` rotate/flip/crop viewport |
| **Data** (`.csv`/`.tsv`/`.json`/`.xlsx`) | `DataWorkbench` | Sortable/filterable table, interactive metric bar chart, column profiler (`min`/`max`/`mean`/`p95`), filtered CSV export |
| **Video** (`.mp4`/`.webm`) | `VideoStudio` | HTML5 `<video>`, clickable chapter timeline, range handles, real server-side `ffmpeg` MP4 clip extraction |
| **Audio** (`.wav`/`.mp3`) | `AudioWorkbench` | `wavesurfer.js` waveform (with canvas fallback), clickable synced transcript, playback rate, server-side `ffmpeg` clip export |

## Live Agent UI Control (`createAgent()`)

Every studio uses `shadcn/ui --base ui-sdk` controls (`Tabs`, `Select`, `Slider`, `Switch`, `Input`, `Button`, `ImageCropper`). The client mounts `createAgent()` from `@ui-sdk/react/agent` so Droid and the top **Agent UI Control** bar can call `agent.snapshot()` and `agent.act({ steps })` to drive filters, tabs, zoom sliders, and page navigation directly.

## Mid-Turn Droid Q&A & Spec Approval

When a live `@factory/droid-sdk/node` session asks clarifying questions (`askUserHandler`) or requests plan sign-off (`permissionHandler` for `ExitSpecMode`), the server parks the turn in `lib/droid-interactions.ts` and surfaces a blocking modal dialog (`components/droid-interaction-dialog.tsx`) via `/api/interactions` long-polling. Answers (including multi-select and custom "Other" notes) or spec decisions (`Approve & Proceed`, `Request Changes`, `Cancel`) resume the Droid session mid-turn.

In **Interactive Demo Mode**, use the **Simulate Q&A** and **Simulate Spec Gate** buttons in the left rail to test the exact same `/api/interactions` flow end-to-end without an API key.

## Quick Start

```bash
npm install --legacy-peer-deps
npm run generate   # compiles src/lib/openui-library.tsx -> src/generated/spec.json
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

### Pointing Droid at Any Local Repository

`npm run dev` and `npm run start` run through `scripts/launch.mjs` to set `DROID_WORKSPACE_CWD` for the session:

```bash
npm run dev -- /absolute/path/to/repo     # pass a target repo directly
DROID_CWD=/path/to/repo npm run dev       # environment override
npm run dev -- --prompt                   # prompt interactively for a workspace directory
```

- **Zero-Setup Interactive Demo Mode (default when `FACTORY_API_KEY` is unset):** Explore every studio immediately using bundled samples in `public/samples/` or by dropping your own files onto the workspace.
- **Live Local Factory Droid Mode:** Copy `.env.example` to `.env.local`, set `FACTORY_API_KEY`, and toggle off Interactive Demo Mode in the left rail to run real `@factory/droid-sdk/node` sessions with in-process SDK MCP tools (`inspect_pdf_file`, `profile_tabular_data`, `media_probe_and_clip`, `repo_git_diff`), mid-turn Q&A/Spec gates, and parser-guided OpenUI retry.

## Scripts

```bash
npm run generate   # Regenerate src/generated/spec.json from src/lib/openui-library.tsx
npm run typecheck  # TypeScript check
npm run lint       # ESLint
npm run test       # Vitest unit tests (modality router, OpenUI validator/retry, agent bridge, interaction broker, workspace launcher)
npm run build      # Production Next.js build
```
