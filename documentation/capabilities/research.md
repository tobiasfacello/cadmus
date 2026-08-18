# Research

Cadmus distinguishes quick lookups from deep multi-source research.

## Quick search

`web_search` answers factual questions that need the open web without a long job. It runs on the Tavily API (`apps/agent/src/search/tavily.ts`, secret `TAVILY_API_KEY`, free tier ~1,000 searches/month) — results arrive with page content included, and `apps/agent/src/search/synthesize.ts` turns them into a short spoken answer with sources.

## Deep research

`start_research` enqueues a background workflow that makes a single call to Workers AI (`apps/agent/src/search/deepresearch.ts`, model var `WORKERS_AI_RESEARCH_MODEL`, default `@cf/meta/llama-4-scout-17b-16e-instruct`) — the same general-purpose model every other chat call uses. The workflow persists the reply to R2, emails it to `CADMUS_OWNER_EMAIL` (best-effort — see [Email](email.md)), and speaks a short summary as a `background_result`.

**This capability is diminished from the previous Perplexity Sonar setup.** Sonar planned and ran its own multi-source web searches and returned a cited report grounded in what it found live; Workers AI has no equivalent live-grounded research model, so this now writes a report from what the model already knows, with no real browsing. The system prompt tells it to say so explicitly, but treat any citations or "current" claims in the output as unverified — this is closer to "ask the model to write an essay" than the old "read the web and summarize" behavior. If that gap matters for a given deployment, point `start_research` at a real search-grounded provider once one is available, or lean on `web_search` (Tavily-backed, still live) for anything where currency matters.

The old homemade pipeline (Cloudflare `WEBSEARCH` binding + fetch/extract/synthesize) was removed before this: the binding is `account_disabled` on the free plan.

## When to use which

- Use quick search for “what’s the capital / latest score / one fact”
- Use deep research when the user wants a brief assembled from multiple sources

## Navigation

Prev: [Threads](threads.md) · Next: [Weather](weather.md)
