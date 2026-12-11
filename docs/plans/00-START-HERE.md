# SeatCue

A full-stack event ticket booking kata built through test-driven development. The name pairs a seat with the cue that starts a performance. It also points to the system’s most important deadline. Once the event begins, sales and cancellations close.

Use `seatcue-event-booking` as the repository slug, **SeatCue** in the UI and **SeatCue | Event Ticket Booking System** as the project title.

## Start here

1. Save the complete AI conversation for this planning session as the assessment requires. Read the [submission rules](07-submission.md) before the first commit.
2. Start a new repository after receiving the assessment. Copy this `plans/` directory into `docs/plans/` if useful. Keep the repository’s own `README.md` and `prompts/` at its root. The workbook and PDF are optional working aids.
3. Review the [decisions](01-scope-and-decisions.md) and start at [M0](02-build-roadmap.md). Write a failing test for one behavior before implementing it. Keep each step small enough to explain in an interview.
4. Find each scenario by ID in the [test catalogue](08-test-catalogue.md) or the accompanying workbook. Only record a result after running the check. The catalogue contains planned checks, including manual evidence reviews.

## Plan index

| When you need to… | Open | Outcome |
|---|---|---|
| Check what the assessment actually requires | [01 · Scope and decisions](01-scope-and-decisions.md) | Trace each requirement to checks and see which policies are proposed. |
| Decide what to do next | [02 · Build roadmap](02-build-roadmap.md) | Follow eight milestones with failing tests, implementation tasks and exit criteria. |
| Connect the frontend and API | [03 · API contract](03-api-contract.md) | Work from 11 routes, request shapes, permissions, status codes and errors. |
| Protect seat counts and totals | [04 · Data and integrity](04-data-and-integrity.md) | Design tables, transactions, lock order and race tests. |
| Build the React experience | [05 · Frontend](05-frontend.md) | Cover navigation, forms, recovery, accessibility and small screens. |
| Demonstrate TDD | [06 · TDD and CI](06-tdd-and-ci.md) | Plan test layers, commit history, fixtures and a real test report. |
| Prepare the hand-in | [07 · Submission](07-submission.md) | Check originality, AI evidence, README, screenshots, delivery and interview readiness. |
| Turn a requirement into a test | [08 · Test catalogue](08-test-catalogue.md) | Find inputs and observable outcomes by stable ID. |

## The first end-to-end demonstration

Set up one administrator and two regular users. Create **Midnight Quartet** at **Harbour Hall** for tomorrow with three seats at INR 750 each. Asha books two and sees a confirmed total of INR 1,500. Dev sees one left. Dev tries to book two and receives a clear refusal. The count stays at one.

Change the current price to INR 900. Asha’s original receipt still shows INR 1,500. Dev cannot cancel it. Asha cancels before the start and sees three seats available. A second cancellation returns a conflict and leaves three seats. Check the same history after restarting the API.

## How to use these files

The assessment is the source of mandatory requirements. The plans select one implementation path where the brief allows choices. They contain no application code, recorded test results, screenshots, Git history or conversation exports. Replace prospective commands with commands verified against the finished project before publishing the README.
