# Ship log

RepoCrew maps any public GitHub repository with a crew of Fetch.ai agents. This log records where the code came from and what each Merry Shipmas ship contained, with its commit range. Ship v1 was built in three milestones; each later ship answers feedback from Merry Shipmas builders.

- Web app: https://repocrew.sin6626.me
- Chat on ASI:One: https://asi1.ai/ai/repocrew

## Starting point and reused code

Merry Shipmas rule M3 asks entrants to declare code they did not write during the event.

- **Starting point**: an empty repository. The first commit, `79b0cf2` (2026-12-13), holds only repository settings and workflow notes. Every other file was written in this repository after that commit.
- **Copied verbatim from the official starter**: `agents/repocrew/fetch_users_ping.py`.
  - Source: `nerdconf/shipmas-starter` at commit `0def142`, file `fetch-agent/fetch_users_ping.py`, the Merry Shipmas x Fetch.ai agent usage telemetry snippet.
  - Unmodified: the file is byte for byte the upstream file (git blob `5b5752754c2f7c1c7750f28627f6808fdbbc81ab`, compared again on 2026-12-15).
  - Use: `agents/repocrew/chat.py` calls `track_shipmas_user` for Merry Shipmas agent usage counts. It runs only for chat messages with text, and it is skipped when `MS_PROJECT_ID` or `MS_INGEST_KEY` is not set.
- **Official snippet, no code copied**: production builds add the Merry Shipmas visitor analytics tag (`https://app.merryshipmas.com/u.js` with `data-project`) in `web/vite.config.ts`, only when `VITE_MS_PROJECT_SLUG` is set.
- **Dependencies**: installed from package registries at pinned versions (`agents/requirements.txt`, `web/package.json` and `web/pnpm-lock.yaml`), not vendored into the repository.

## Ship v1 (2026-12-15)

Commits `79b0cf2`..`67e2386`, 2026-12-13 to 2026-12-15.

### Milestone 1: Architecture tour and the Fetch.ai crew

Commits `79b0cf2`..`452a10e`, 2026-12-13 to 2026-12-14.

- **Four Fetch.ai uAgents** with permanent addresses:
  - **Coordinator**: the entry point for the web app and the chat; it never calls an LLM.
  - **Scout**: reads the repository source from GitHub.
  - **Architect**: draws the system map and the guided tour.
  - **Auditor**: lists highlights and risks.
  - Architect and Auditor reason with ASI:One.
- **Zero-hallucination checks (V1 to V8)** on every model output, run by the specialist and again by the Coordinator:
  - A cited path must exactly match a file Scout listed for that commit.
  - A line range must fall inside a code excerpt Scout read; otherwise only the path stays.
  - URLs, links and code blocks are removed from model text.
- **Four languages** (en, zh, ja, ko) in both the interface and the analysis. A language switch keeps the same commit and the same layout.
- **Two drafting-table themes**: Paper (light) and Blueprint (dark).
- **Node drawer with a code preview** highlighted by Shiki in both themes. Shiki loads only when a drawer opens.
- **A 5-step guided camera tour** along the main data flow.
- **Cached presets from Cloudflare KV**, with Cloudflare Pages Functions forwarding live requests to the Coordinator.
- **ASI:One Chat Protocol** on the Coordinator. When a new analysis passes a 13-second soft line, the Coordinator first sends a card with the Scout summary and a link to the map, then the full card when the run ends.
- **Security fix** (Advisor review, B1): the Coordinator only accepts a commit it already knows. A visitor cannot point a preset's latest analysis at an old commit or a fork's commit.

### Milestone 2: Point & Ask, shareable links and badges, live drafting motion

Commits `b422f0f`..`27ad11b`, 2026-12-14.

- **Point & Ask**: streaming follow-up questions about one module or the whole repository.
  - Scout, Architect or Auditor answers, with the last 6 questions and answers as context.
  - Every citation in an answer is checked again.
  - For an answer, Scout may read up to 5 more files through the same GitHub client: GitHub hosts only, at most 2 same-host redirects, at most 512 KB per file.
- **Shareable links**: a link reopens the same commit in the same language. Its link preview (Open Graph tags, rewritten at the edge with HTMLRewriter) comes in the link's language, taken from `?lang=` or `Accept-Language`.
- **README badge** at `/badge/:owner/:repo.svg`: it only reads KV and never starts an analysis.
- **Architecture summary** of at most 2,000 characters, ready to paste.
- **Live drafting motion**: edges drawn stroke by stroke, flowing ink dots and revision clouds.
  - They play only while the visitor watches a live run; replays never animate.
  - `prefers-reduced-motion` turns them off.

### Milestone 3: Repo Duel and gate G-A on live ASI:One

Commits `8a51cd2`..`fc15652`, 2026-12-14 to 2026-12-15.

- **Repo Duel** at `/duel/:owner1/:repo1/vs/:owner2/:repo2`: two system maps side by side, with 3 preset pairs. Swap sides moves the maps, the numbers and the evidence, and updates the URL.
- **Six metrics computed by code**, the same in Python and TypeScript and pinned to hand-counted test fixtures:
  - modules, connections, connections per module;
  - highest fan-in, highest fan-out;
  - dependency cycles (Johnson's algorithm, capped at 1000).
- **Auditor verdict** that cites at least one file from each repository. A file from the other repository is dropped like an invented path.
- **Hardening** after the Advisor review of v1 to v3:
  - a per-client window on duel requests, and a cap of 2000 retained runs;
  - `latest:` pointers only move to the newest commit;
  - IPv6 clients are rate-limited per /64 network;
  - the edge functions keep working when KV fails;
  - the bridge forwards only JSON request bodies.
- **Gate G-A on the real services**: `asi1-mini` on real repository snapshots of about 21k input tokens.
  - Measurements: 1.8 to 7.4 seconds to the first token, 9.5 to 17.2 seconds for a full map.
  - Calibrated from those runs: token caps, the first-token switch (10 seconds), stage timeouts and the list bounds in the output schemas.
- **Fallback**: Cloudflare Workers AI (Llama 3.3 70B), at no cost.
  - It answers structured calls without streaming, because its streamed JSON came back corrupted.
  - Its 24k-token context covers small and medium repositories.
- **Pre-warmed** with `agents/scripts/warm_presets.py`:
  - the 4 presets (`fetchai/uAgents`, `pallets/flask`, `honojs/hono`, `umami-software/umami`) and `sin6626/RepoCrew`, in all 4 languages;
  - the 3 duel pairs, in all 4 languages.
  - Every cached analysis and verdict came from ASI:One (`asi1-mini`), none from the fallback. Checked in the production cache on 2026-12-15.
- **Repository**: an English README and the MIT license. Commit messages are English Conventional Commits.
- **Checks at `fc15652`**: `bash ops/check.sh` passes, with 379 Python tests and 167 TypeScript tests.


## Ship v2 (2026-12-15): Single-file agent repositories and mobile Map/List view

Commits `3b34ed8`..`9f42aeb`, 2026-12-15. Each change below answers a real test by a Merry Shipmas builder.

### Feedback 1: single-file agent repositories

- **From**: @cahai4269, Merry Shipmas builder, 2026-12-15.
- **Feedback**: they tried to map their single-file Fetch.ai hackathon agent, `tiamojito/pride-prejudice-agent` (a `README.md` and an `agent.py`). On the first try the backend was not running. On the second, Scout refused the repository as `repo_no_code`, because it required at least 3 source files.
- **What changed**:
  - The production crew is live: the 4 agents run behind a Cloudflare Named Tunnel.
  - Scout accepts a repository with 1 source file (`3b34ed8`). A repository with no source file, only documentation, is still refused as `repo_no_code`.
  - Repositories with 1 or 2 source files get their own V4 tier (`3b34ed8`): 1 to 10 modules, at least 1 connection when there are 2 or more modules, and the same 5-step tour. Architect splits such a file by responsibility into 2 to 5 modules that cite different real line ranges. V1 still drops any path Scout did not list.
  - The PRD records the new tier and the narrower `repo_no_code` rule (`25eac8b`).
  - The error card (`9f42aeb`):
    - Retry and the other actions are 44px tall.
    - A rate limit counts down on a disabled Retry that turns on at 0.
    - A run without a drawing yet shows what each expert is doing, and a sent retry says that a new run is starting.
- **Result on the public site**: `tiamojito/pride-prejudice-agent` was mapped in 19.6 seconds end to end.
  - 4 modules, 5 connections, a 5-step tour and 5 findings.
  - Architect and Auditor both ran on ASI:One (`asi1-mini`).
  - Stage times: Scout 4.5 s, then Architect 8.4 s, with Auditor 7.0 s in parallel.

### Feedback 2: reading the map on a phone

- **From**: @apipkusmawan5, Merry Shipmas builder, 2026-12-15.
- **Feedback**: on a phone the diagram text is small, and the + and − zoom controls cover the cards on the left. They asked for bigger touch targets and a list view.
- **What changed** (`9f42aeb`, below 768px):
  - `/tour` has a Map | List switch with two 44px segments. Map stays the first view.
  - The list shows each module in drawing order with its role, layer, summary, file count, Auditor finding badges and its upstream and downstream connections.
    - A tap opens the same node drawer as the map.
    - The current tour step or the picked module is outlined and scrolled into view.
    - The Revisions table stays above the list.
  - The zoom controls on `/tour` and `/duel` are a row of 44×44px buttons at the bottom. Fitting the map leaves room for them: 0 overlaps measured at 320, 375 and 700px widths.
  - Card titles are 20px.
  - The new interface text is in all 4 languages: en, zh, ja and ko have 224 strings each.
  - From 768px up nothing changed; the 1440px desktop layout is the same as before.

### Checks at `9f42aeb`

`bash ops/check.sh` passes, with 387 Python tests and 176 TypeScript tests.

## Ship v3 (2026-12-15): Embedded demo CSP, ID-bound localization, multi-file modules, and desktop auto-fit

Commits `127be81`..`0006298`, 2026-12-15. Each change below answers a real test by a Merry Shipmas builder.

### Feedback 1: the embedded demo and shifted evidence

- **From**: @zhiying, Merry Shipmas builder, testing Ship v2.
- **Feedback**: the embedded demo refused to connect, so they opened the site in a new tab and ran the `pallets/flask` preset. Revision △3 "complex custom JSON tags" linked to `src/flask/testing.py:97-106` while the SansIO item linked to `json/tag.py`, so the evidence looked shifted, and the diagram rendered tiny in a large empty canvas. They asked to fix the evidence mapping and to fit the drawing larger.
- **What changed**:
  - Embedded preview (`127be81`): every page sent `X-Frame-Options: DENY`. It now sends `Content-Security-Policy: frame-ancestors 'self' https://app.merryshipmas.com`, so the embedded tester preview connects, and any other site is still refused. A vitest case pins the header set.
  - Evidence mapping (`d1ae9a4`): translated texts were keyed by list position, and ASI:One's strict mode writes JSON keys in alphabetical order, so in zh, ja and ko each flask finding's text landed on another finding's evidence and severity.
    - Texts now travel as `(id, text)` pairs keyed by the item's id: `nodes.<id>.label`, `findings.<id>.detail`, `tour.<index>.title`.
    - An item whose id is missing or repeated, or whose translation lost a code span of its source, keeps its source text whole. Citations, severities and node ids are never touched by translation.
    - Measured on ASI:One with the same flask review: 9 of 9 translations aligned, against 1 of 6 before.
  - Desktop fit (`0006298`): from 768px, the first fit and Fit view clear the four corner panels (notes, revisions, title block, zoom controls). `pallets/flask` at 1440×900 draws at a scale of 0.931 to 0.959 instead of 0.489, with 0 overlaps. Below 768px nothing changed.

### Feedback 2: one file per module, layer tags and unexplained risks

- **From**: @shengtao, Merry Shipmas builder, testing Ship v1.
- **Feedback**: in the `honojs/hono` tour every one of the 10 nodes said "1 file", and some layer tags looked off (HTTP client and JSX runtime as UI, DOM renderer as WORKER). Auditor's top item was a "high" cookie-signing risk in `src/utils/cookie.ts:38–77` with no explanation of the risk. They asked for one sentence of evidence per high-severity finding, and to click a node to see its files.
- **What changed**:
  - Architect and Auditor (`f1c4031`): the same alphabetical key order made Architect write a node's files before its id, and the edges before the nodes.
    - Architect now sees reading-order names, `relations` for edges and `sources` for a node's files, mapped back to the contract names when its answer is parsed.
    - Each module lists up to 6 files from Scout's paths. V1 still drops any path Scout did not list.
    - Each layer has a definition: HTTP clients are api, core runtime and library logic is service, DOM and JSX renderers are ui, and worker is only for background jobs, queues, schedulers and timers.
    - Auditor's `detail` must name the code pattern in the cited lines and the concrete failure it leads to, and high is kept for what the cited code itself shows.
  - Revisions and cards (`0006298`): the Revisions panel shows each finding's `detail` between its title and its evidence. A hovered or focused module card shows a drawer icon next to its file count, and the drawer lists all the module's files.
- **Result**, measured on ASI:One with the cached `honojs/hono` and `pallets/flask` snapshots: most modules list 2 to 4 files, and 0 edges point at a missing module, against 14 to 16 of 24 flask edges before.

### Checks at `0006298`

`bash ops/check.sh` passes, with 440 Python tests and 182 TypeScript tests.

## Ship v4 (2026-12-18): In-map Key Files Quick Peek and drawer/list file visibility

Commit `a47a737`, 2026-12-18. Answers a real test by a Merry Shipmas builder.

### Feedback 1: inspecting a module's key files without leaving the map

- **From**: @duc-34, Merry Shipmas builder, testing Ship v3 (`b00409db-c145-4f73-9e9c-4c7c9a758a61`).
- **Feedback**: the `pallets/flask` preset map loaded immediately with 8 layered modules, connections, a guided path and the Map/List toggle, but clicking a module opened the full Detail drawer over the canvas—especially in narrow/iframe viewports—while the `Files` section sat at the bottom of the drawer. They suggested showing a module's key files one level deeper without leaving the map.
- **What changed** (`a47a737`):
  - **In-map Key Files Quick Peek**: clicking a module node while the Detail drawer is closed now highlights the module and its neighborhood and anchors a compact Quick Peek card at the bottom of the canvas (module kind, layer badge, summary, all key file paths as interactive chips with pinned-commit GitHub external links, `Inspect & Ask`, and `Esc` / close / pane-click dismissal). On desktop (`>=1024px`) it sits between the zoom controls and title block with 0 overlaps; on narrow/iframe viewports (`<1024px`, verified at 720px and 390px) bottom chrome steps aside cleanly so the map remains visible. Clicking another node while the drawer is open updates the drawer directly, and Guided Tour suppresses Quick Peek so the tour bar never collides.
  - **Top Key Files strip in the Detail drawer**: added a compact `Key files` chip strip right below the module summary (before Upstream, Downstream and Auditor's notes). Clicking a file chip from Quick Peek, List view or the top strip opens/focuses that exact file and scrolls smoothly to its source preview in `Files`.
  - **Inline key file chips in List view**: narrow-viewport List cards now render up to 3 inline key file chips (plus a `+N` overflow button) with direct source inspection and pinned-commit GitHub links.
  - **Four-language parity**: all new UI strings added across `en`, `zh`, `ja` and `ko` (231 keys × 4 languages, 0 hardcoded hex colors).

### Checks at `a47a737`

`bash ops/check.sh` passes, with 440 Python tests and 193 TypeScript tests (27 Vitest files).

## Ship v5 (2026-12-19): High-risk node outlines and mobile-first List view

Commits `dfcf766`..`35b4ef0`, 2026-12-19. Each change below answers a real test by a Merry Shipmas builder.

### Feedback 1: making high-risk audit nodes stand out on the map

- **From**: @3756387841, Merry Shipmas builder, testing Ship v4.
- **Feedback**: the risk badges on map nodes were small and easy to miss, and a larger red outline on high-risk nodes would make critical findings easier to spot.
- **What changed** (`dfcf766`, `35b4ef0`):
  - **High-risk node emphasis across `/tour`, `/duel` and `ModuleList`**: added `nodeRiskSeverity()` in `web/src/components/revisions/numbering.ts` to derive each node's highest audit severity (`high > medium > low`). High-severity nodes now render with a thick red outline (`2.5px` on map cards, `2px` on mobile list cards), a subtle outer ring when unselected, a light risk tint, a weighted revision cloud, and a larger high-contrast filled badge with a warning icon so they remain unmistakable at `0.4x–0.9x` zoom.
  - **Theme tokens and clear selection state**: derived `--risk-high-ring`, `--risk-high-tint` and `--risk-high-badge-ink` via `color-mix()` in `web/src/theme/tokens.css` for both Paper (light) and Blueprint (dark) themes with 0 hardcoded hex colors. Medium/low-risk and clean nodes stay visually distinct, and selecting a high-risk node preserves its red border while exclusively showing the paper-and-ink selection ring without shadow-class conflict.

### Feedback 2: readable small-screen default view and Map/List toggle

- **From**: @liang, Merry Shipmas builder, testing Ship v4.
- **Feedback**: on mobile the architecture graph rendered very small with hard-to-read labels, and small screens needed an immediately readable list or clearer zoom/list access.
- **What changed** (`dfcf766`, `35b4ef0`, below 768px):
  - **Mobile-first List default**: `/tour` now opens in `List` view by default on viewports below `768px` (`resolveDrawingView()`), surfacing module roles, layers, summaries, inline key file chips and risk badges right away. Desktop (`>=768px`) behavior is unchanged.
  - **High-contrast `Map | List` toggle and camera preservation**: upgraded `ViewSwitch` to high-contrast `>=44px` touch segments with loading-state protection (`List` stays disabled while `graph` is still loading). When a drawing mounts hidden behind `List`, switching to `Map` runs one initial fit once map overlays are measured (`syncHiddenFit` / `completeHiddenFit` in `fit.ts`), and subsequent `List <-> Map` toggles preserve the user's pan and zoom.
  - **Four-language parity**: added `drawing.highRisk` across `en`, `zh`, `ja` and `ko` (232 keys × 4 languages).

### Checks at `35b4ef0`

`bash ops/check.sh` passes, with 440 Python tests and 202 TypeScript tests (28 Vitest files), 0 hardcoded hex colors and 232 × 4 aligned i18n keys.

## Next ships (v6+)

Each ship records the builder feedback it answers, with its source and the commits that address it.
