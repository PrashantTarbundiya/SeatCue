# 07 · Submission

[Plan index](00-START-HERE.md) / [Next · Test catalogue](08-test-catalogue.md)

## Before committing

- [ ] **P01** Start in a fresh repository. The first commit must follow receipt of the assessment. Earlier Incubyte repositories, including Sweet Shop and Car Dealership work, cannot serve as a starting point. Write your own implementation and follow the brief’s plagiarism rule.
- [ ] **D02** Include an AI co-author trailer on every AI-assisted commit, including planning, implementation, tests, debugging and documentation. Use the actual tool name and its co-author identity. Add two empty lines before the trailer, as shown in the brief. Describe the contribution honestly.
- [ ] **D03** Save every assessment-related AI conversation, including this planning session, as you work.

Use this commit-message structure. Replace the placeholder identity with the actual tool’s details.

```text
docs: plan booking and cancellation tests

Used an AI assistant to identify boundary and concurrency cases.


Co-authored-by: AI Tool Name <AI@users.noreply.github.com>
```

## Preserve the original conversations

Put each session’s original export in the root `prompts/` folder, or place accessible public share links there. Use the export’s original format. Preserve the full content and order. The brief permits redaction of credentials, personal information and local file paths. If the tool cannot export or save history, paste the full conversation verbatim into a file in `prompts/` and name the tool. Keep each session complete. Summaries, conversions and edited histories risk rejection.

## Build the final README

- [ ] **D04 Overview.** Explain SeatCue, both roles, the architecture, database, authentication and main tradeoffs.
- [ ] **D04 Local setup.** Give prerequisites, pinned versions, install and environment steps, database startup, migrations, admin seed, ports, frontend/backend run commands and test commands. Try the instructions from a clean clone.
- [ ] **D05 Screenshots.** Embed real images from the finished app. Show event discovery and filtering, booking, cancellation history and admin controls. Include a mobile view if it helps show the responsive design. Use demo data.
- [ ] **D04 My AI Usage.** Use that exact heading. List each AI tool, specific uses, what you reviewed or changed, and a reflection on how the tools helped or introduced extra verification. Point to `prompts/`.
- [ ] **D05 Test report.** Link actual results for the submitted revision. Include commit SHA, date, commands, suite totals, failures or skipped cases, coverage if collected, and where to inspect CI evidence.
- [ ] **D01 Git history.** Verify that meaningful Red, Green and Refactor commits survived and that the submitted tip passes. Review the history for credentials and the required AI trailers before sharing.

## Deliver through one route

- [ ] **D07 Public GitHub link.** Ensure the repository opens when signed out, the default branch points to the intended submission and the required artifacts are visible. Share the repository URL.
- [ ] **D07 Git bundle.** Commit all required files first. Replace `your-full-name` with your name and run the following commands from the repository root. Verify the bundle, clone it into a clean folder and check its history and required files. Upload the verified `.bundle` through the assessment’s upload link. The supplied brief shows an upload placeholder, so use the actual link supplied by the assessor. [Git bundle documentation](https://git-scm.com/docs/git-bundle)

```powershell
git status --short
git bundle create "your-full-name.bundle" --all
git bundle verify "your-full-name.bundle"
git clone "your-full-name.bundle" "seatcue-bundle-check"
```

- [ ] **D08 Optional live demo.** After the required work is complete, configure a persistent hosted database, production migrations, HTTPS and a matching frontend API origin. Keep credentials out of the client. Try both roles against the live app before sharing its link. Document how reviewers can use the demo without publishing a privileged password.

## Rehearse the interview

- [ ] **D06** Walk through one failing-test commit and its fix.
- [ ] **D06** Explain how two buyers competing for the final seat produce one sale, why cancellation can restore stock only once, and why old receipts keep their prices.
- [ ] **D06** Explain which decisions came from the brief, which you made, how you evaluated AI suggestions and what you changed after checking them.
