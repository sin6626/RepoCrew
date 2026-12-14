# RepoCrew

**Hire a crew of Fetch.ai agents to map any public GitHub repository.** Give RepoCrew a repository. Three specialist agents read the real source, draw an interactive system map with a 5-step guided tour, and review the code. Every module, data flow and finding cites a real file at a pinned commit.

[![Explore with RepoCrew](https://repocrew.sin6626.me/badge/sin6626/RepoCrew.svg)](https://repocrew.sin6626.me/tour/sin6626/RepoCrew)

- **Web app**: https://repocrew.sin6626.me
- **Chat on ASI:One**: https://asi1.ai/ai/repocrew
- Built for **Merry Shipmas 2026** (Fetch.ai track).

## What you can do

### v1: Interactive system map and guided tour

- Paste `owner/repo` or a GitHub URL. **Scout** reads the source, **Architect** draws 3 to 10 modules and the data flows between them, and **Auditor** lists highlights and risks.
- A **5-step guided tour** follows the main data flow, starting at the entry point.
- Click a module to see its role in plain language, its files, and the Auditor findings about it. Every file opens on GitHub at the analyzed commit.
- **4 languages**: English, Chinese, Japanese and Korean (`en`, `zh`, `ja`, `ko`), picked from your browser. A language switch keeps the same commit and the same layout.
- **Two drafting-table themes**: light paper and night blueprint.

### v2: Point & Ask, and share

- **Point & Ask**: ask about one module or the whole repository. Pick the specialist: Scout for files and structure, Architect for design and data flow, Auditor for risks and fixes. Answers stream in, cite files at the pinned commit, and keep the last 6 questions and answers as context.
- **Shareable links**: a link opens the same commit in the same language. Its link preview (Open Graph) uses the analysis headline in that language.
- **Zero-trigger README badge**: `/badge/<owner>/<repo>.svg` shows module and finding counts from the cache. Viewing a README never starts an analysis.
- **Architecture summary**: Markdown of at most 2,000 characters, ready to paste into an issue or a pull request.

### v3: Repo Duel

- Compare two repositories side by side at `/duel/<owner>/<repo>/vs/<owner>/<repo>`, or pick a preset pair.
- **6 deterministic metrics**: code computes them from each map, not the model, and you can recount each one by hand. They are modules, connections, connections per module, highest fan-in, highest fan-out, and dependency cycles.
- **Auditor verdict**: a short comparison with at least one cited file from each repository.
- **Swap sides** moves both drawings, the metrics and the evidence, and updates the URL.

## Fetch.ai multi-agent architecture

```mermaid
flowchart LR
	browser["Browser"] -->|HTTPS| pages["Cloudflare Pages + Functions"]
	pages -->|read only| kv[("Cloudflare KV")]
	pages -->|"Cloudflare Tunnel, shared secret"| bridge
	chat["ASI:One chat"] -->|"Chat Protocol via Agentverse Mailbox"| coordinator
	subgraph host["Mac Mini: 4 uAgents"]
		bridge["Coordinator bridge"] --- coordinator["Coordinator"]
		coordinator -->|ScoutRequest| scout["Scout"]
		coordinator -->|"ArchitectRequest, LocalizeRequest"| architect["Architect"]
		coordinator -->|"AuditRequest, DuelRequest"| auditor["Auditor"]
	end
	coordinator -->|"resolve HEAD commit"| github["GitHub"]
	scout -->|"read files"| github
	architect -->|"strict JSON"| asi["ASI:One LLM"]
	auditor -->|"strict JSON"| asi
	scout -.->|"follow-up answers"| asi
	coordinator -->|"finished analyses"| kv
```

| Agent | Role | Calls an LLM | Address |
| --- | --- | --- | --- |
| Coordinator | Entry point for the web app and the ASI:One chat. Resolves the commit, runs the specialists with timeouts, validates every result, caches it, enforces rate limits. | Never | `agent1qv336wy809lh9zfll9ax6n233nzktcea3zuqhhl3r5th457ezzwy7mm98gp` |
| Scout | Reads the file tree, languages, manifests, README and entry points. Answers follow-up questions about files. | Only for follow-up answers | `agent1qtmj5n03utrvvndlvaxc94cq6nh49almwp648hvgxkldz3a6vedes3f0d45` |
| Architect | Draws the system map and the 5-step tour. Translates them into other languages. | ASI:One | `agent1qt6m55s6qpmrt2w76qh42p8dlylhkp2lz3dl793k4nlhr3m7fk7qxwhe9nf` |
| Auditor | Lists highlights and risks, and writes the Repo Duel verdict. | ASI:One | `agent1qfasnr4vk3wyu0kj7qzgm5h8978yyfw20k5umz0kqv540qc503y4gdnfjq3` |

- The four agents are separate uAgents processes with permanent seeds, so their addresses never change.
- The Coordinator speaks the ASI:One **Chat Protocol** through an Agentverse Mailbox. You can analyze a repository from the ASI:One chat. The reply card is built from the structured result, not written by an LLM.
- Specialists only talk to the Coordinator, over local uAgents messages. Scout runs first, then Architect and Auditor run in parallel.
- **ASI:One** does the reasoning (`asi1-mini` by default) with a strict JSON schema. If ASI:One fails, the specialist switches to a fallback model.
- The web app reaches the Coordinator through Cloudflare Pages Functions and a Cloudflare Tunnel. Finished analyses are copied to Cloudflare KV, so cached maps, badges and link previews load even when the agents are offline.

## Zero-hallucination and security guarantees

- **Commit-locked links**: every file reference points to the analyzed commit, `github.com/<owner>/<repo>/blob/<commit>/<path>#L<start>-L<end>`. The server builds every GitHub link; the model never writes a URL.
- **Validation (V1, V2, V7)**:
  - V1: every cited path must exactly match a file that Scout listed for that commit.
  - V2: a line range must fall inside a code excerpt that Scout read. If it does not, the reference keeps only the path.
  - V7: URLs, links and code blocks are removed from model text.
- **Checked twice**: each specialist validates its own output. The Coordinator validates it again with the same code before anything is cached or shown.
- **No cross-repository evidence in Repo Duel**: each side's evidence can only use files that its own map and review already cite. A path from the other repository is dropped like an invented one.
- **Prompt-injection delimiters**: repository content, visitor questions and each side of a duel sit between their own random-nonce markers. The system prompt states that nothing inside them can change the rules.
- **SSRF allowlist**: Scout fetches only from `api.github.com` and `raw.githubusercontent.com` over HTTPS. It follows at most 2 same-host redirects and reads at most 512 KB per file.
- **Read-only edge**: the badge and link-preview functions only read Cloudflare KV. They never start an analysis, never reach the Coordinator, and never call GitHub or an LLM.

## Run it locally

Requirements: macOS or Linux, Python 3.14, Node.js 24, and pnpm 12. This repository uses pnpm only.

```sh
# Install
python3.14 -m venv agents/.venv
agents/.venv/bin/python -m pip install -r agents/requirements.txt
pnpm -C web install

# Four dev seeds: any random strings, for example from `openssl rand -hex 32`.
# The file is git-ignored; never commit seeds or keys.
cp agents/.env.example agents/.env.dev   # then fill COORDINATOR_SEED, SCOUT_SEED, ARCHITECT_SEED, AUDITOR_SEED

# Start the local stack: fake LLM :8799, agents :8100-8103, bridge :8797, Pages Functions :8788
ops/dev-up.sh
bash ops/seed-local-kv.sh   # optional: load the sample analyses into the local KV
pnpm -C web dev             # open http://localhost:5173
ops/dev-down.sh             # stop everything
```

The local stack uses a fake OpenAI-compatible LLM that replays recorded answers, so it needs no API key. GitHub works anonymously; a read-only token raises the rate limit.

### Verify

`bash ops/check.sh` runs every check and exits with 0 only when all of them pass. At the time of writing that is 366 pytest cases and 167 vitest cases, plus:

- type checks of the app and the Pages Functions;
- a scan that keeps LLM and GitHub calls out of the Pages Functions;
- checks that components use design tokens, that `shared/contract.schema.json` and the generated TypeScript types match the Python models, and that all 4 languages have the same translation keys.

## Limits and safety

- **Public repositories only.** RepoCrew reads; it never runs repository code and never writes to GitHub.
- **Large repositories are trimmed**: up to 600 citable paths and 25 code excerpts of up to 150 lines each per analysis.
- **Rate limits** per visitor every 10 minutes (IPv6 visitors per /64 network):
  - 5 new analyses and 3 forced re-runs;
  - 20 follow-up questions;
  - 45 duels, of which 10 may need a new verdict.
- **Global limits**: 4 analyses at a time and 1,500 LLM calls a day. Cached results never count against a limit.
- **Single host**: the agents run on one Mac Mini. If it is offline, cached maps, badges and link previews still load from Cloudflare KV.

## Repository layout

| Path | Contents |
| --- | --- |
| `agents/` | The four uAgents (Python), validation, cache, rate limits, and tests |
| `web/` | React app (`src/`) and Cloudflare Pages Functions (`functions/`) |
| `shared/` | JSON schema of the agent messages and test fixtures used by both sides |
| `ops/` | Local stack, checks and deployment scripts |
| `PRD.md`, `TechStack.md`, `TASKS.md` | Internal product, architecture and task documents (in Chinese) |

## License

[MIT](LICENSE)
