# Ship log

RepoCrew maps any public GitHub repository with a crew of Fetch.ai agents. This log records where the code came from and what each version shipped, with the commit range of each version.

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

## v1: Initial architecture tour and the Fetch.ai crew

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

## v2: Point & Ask specialists, shareable links and badges, live drafting motion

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

## v3: Repo Duel and live ASI:One calibration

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

## v4 and v5: feedback-driven iterations

Each change in these versions answers feedback from Merry Shipmas builders. Record every item with its source and the commit that addresses it.

### v4: <title>

Commits `<first>`..`<last>`, <date>.

| Feedback (from, date) | What changed | Commit |
| --- | --- | --- |
| <builder feedback, quoted or summarized> | <the change> | `<sha>` |

### v5: <title>

Commits `<first>`..`<last>`, <date>.

| Feedback (from, date) | What changed | Commit |
| --- | --- | --- |
| <builder feedback, quoted or summarized> | <the change> | `<sha>` |
