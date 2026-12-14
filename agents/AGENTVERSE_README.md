# RepoCrew: hire a crew of engineers to map any GitHub repo

![tag:code-analysis](https://img.shields.io/badge/domain-code%20analysis-1C1B18)
![tag:protocol](https://img.shields.io/badge/protocol-ASI%3AOne%20Chat-2D6A9F)

Send RepoCrew a public GitHub repository. Three Fetch.ai agents split the work:

- **Scout** reads the real source on GitHub: file tree, languages, manifests, and entry points.
- **Architect** uses ASI:One to draw the system map: modules, data flow, and a 5-step guided tour.
- **Auditor** reviews the same source and lists highlights and risks.

Every module, edge, and finding cites a real file at a pinned commit. Replies come in English, Chinese, Japanese, or Korean, matching the language you write in.

## Example prompts

- `analyze https://github.com/pallets/flask`
- `expressjs/express`
- `看看 honojs/hono 的架构`

## What you get

A Markdown card with the repository and commit, a one-line summary of the system, the main modules with their files, the Auditor's top highlights and risks, how long each agent took, and a link to the interactive map at https://repocrew.sin6626.me.

## On the web

The link in every reply opens the same analysis at https://repocrew.sin6626.me, where you can keep going:

- **Point & Ask**: click a module and ask Scout about files and structure, Architect about design and data flow, or Auditor about risks and fixes. Answers stream in, cite files at the pinned commit, and keep the last 6 questions and answers as context.
- **Share**: a link opens the same commit in the same language, with a link preview in that language. A README badge (`/badge/<owner>/<repo>.svg`) shows module and finding counts and never starts an analysis. An architecture summary of up to 2,000 characters is ready to paste anywhere.
- **Repo Duel**: compare two repositories side by side. Code computes six numbers from each map that anyone can recount by hand: modules, connections, connections per module, highest fan-in, highest fan-out, and dependency cycles. Auditor writes a short verdict that cites files from both sides.

## Limits

Public repositories only. RepoCrew never runs repository code and never writes to GitHub.
