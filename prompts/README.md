# AI Conversation Exports (`prompts/`)

This directory preserves the complete, ordered AI session history for the **SeatCue | Event Ticket Booking System** assessment (`D03`).

## Contents

| File | Description | Format |
|---|---|---|
| [`coordinator-session.jsonl`](coordinator-session.jsonl) | Complete, untruncated Antigravity coordinator conversation log covering initial assessment planning, swarm orchestration, review checks, bug triage, Hallmark UI redesign verification, and submission packaging (269 events in chronological order). | Original JSONL (`transcript_full.jsonl`) |
| [`swarm-board.jsonl`](swarm-board.jsonl) | Complete chronological message board log capturing every worker assignment brief, verification issue report, bug-fix summary, Hallmark redesign handoff, and completion report across `coordinator`, `infra`, `api`, `web`, `verifier`, `fixer`, `designer`, `verifier-2`, and `monitor` (45 messages). | Original JSONL (`board.jsonl`) |

## Redactions Applied

Only local user home directory prefixes (`C:\Users\prash` and escaped JSON variants) were replaced with `<USER_HOME>`. No prompts, reasoning traces, tool logs, ordering, or review findings were trimmed, summarized, or reordered, and no credentials, secrets, or tokens are present.
