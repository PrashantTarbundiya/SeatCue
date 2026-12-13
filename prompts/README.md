# AI Conversation Exports (`prompts/`)

This directory contains the complete, unedited AI session records for **SeatCue** across both **Google Antigravity** and **OpenAI Codex**. Only credentials, API/AWS keys, database connection secrets, and local user home directory prefixes (`<USER_HOME>`) were redacted; no prompts, reasoning, tool outputs, message ordering, or findings were summarized or omitted.

## Contents

| File / Folder | Tool | Description | Format |
|---|---|---|---|
| [`coordinator-session.jsonl`](coordinator-session.jsonl) | Google Antigravity | Complete coordinator session export covering planning, TDD multi-agent orchestration, verification, Hallmark UI redesign, principal audit, Leaflet map, Razorpay integration, AWS/Vercel deployment, and final submission packaging (`1,280` events). | Native JSONL (`transcript_full.jsonl`) |
| [`swarm-board.jsonl`](swarm-board.jsonl) | Google Antigravity | Complete chronological swarm message board across coordinator, API, web, infra, designer, auditor, fixer, and verifier workers (`155` messages). | Native JSONL (`board.jsonl`) |
| [`codex/`](codex/) | OpenAI Codex | All `19` native OpenAI Codex session logs recorded under `2026-12-11` through `2026-12-13` covering kata planning, checkout reconciliation, catalogue pagination, reservation fallback, UI refinements, and Chromium verification. | Native JSONL (`rollout-*.jsonl`) |

## Redactions Applied

- Local user home prefixes (`<USER_HOME>`)
- Exact secret values loaded from local `.env` (`DATABASE_URL` credentials, `JWT_SECRET`, `ADMIN_PASSWORD`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`) replaced with `[REDACTED]`
