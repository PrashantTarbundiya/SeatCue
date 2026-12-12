# AI Conversation Exports (`prompts/`)

This directory contains the original Antigravity records for **SeatCue**. Before submission, include the complete Codex planning and review conversation here as a native export or a public share link. Preserve every session used for the assessment. Only credentials, personal information and local paths may be redacted. If a tool cannot export or store its history, the brief permits a complete verbatim copy with the tool name.

## Contents

| File | Description | Format |
|---|---|---|
| [`coordinator-session.jsonl`](coordinator-session.jsonl) | Complete, untruncated Antigravity coordinator conversation log covering initial assessment planning, swarm orchestration, review checks, bug triage, Hallmark UI redesign verification, principal audit hardening, landing page & Leaflet geo map work, and final submission packaging (623 events in chronological order). | Original JSONL (`transcript_full.jsonl`) |
| [`swarm-board.jsonl`](swarm-board.jsonl) | Complete chronological message board log capturing every worker assignment brief, verification issue report, bug-fix summary, Hallmark redesign handoff, principal audit, landing/map implementation, and completion report across `coordinator`, `infra`, `api`, `api-2`, `api-3`, `web`, `web-2`, `web-3`, `verifier`, `verifier-2`, `verifier-3`, `verifier-4`, `fixer`, `fixer-2`, `fixer-3`, `designer`, `auditor`, and `monitor` (101 messages). | Original JSONL (`board.jsonl`) |

## Redactions Applied

Only local user home directory prefixes (`C:\Users\prash` and escaped JSON variants) were replaced with `<USER_HOME>`. No prompts, reasoning traces, tool logs, ordering, or review findings were trimmed, summarized, or reordered, and no credentials, secrets, or tokens are present.
