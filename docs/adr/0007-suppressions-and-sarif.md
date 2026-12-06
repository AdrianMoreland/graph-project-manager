# 0007 Suppressions live in their own file, expire, and SARIF is an export

status: accepted · 2026-12-06 · refines the findings model ([findings-model](../architecture/findings-model.md))

## Context
`gpm check` gates on findings that are new against `gpm.baseline.json`. The baseline is written by a command, holds no dates (OD5) and says nothing about why a finding was accepted. Teams also need to accept a specific finding on purpose ("accepted risk"), with a reason, and have that decision come back for review. Findings should also reach the tools people already look at, such as GitHub code scanning.

## Decision
- **Own file.** Suppressions live in a tracked `gpm.suppressions.json`, reviewed like code. The baseline stays machine-written and date-free.
- **Entry.** `{ fingerprint, ruleId, reason, by, since, expires }`. `fingerprint` is the finding's identity; `ruleId` is kept for readers and must match the finding. `since` and `expires` are calendar dates (`YYYY-MM-DD`, UTC).
- **Expiry is required.** `expires` is after `since` and at most 365 days after it. A file that breaks this is invalid, and `gpm check` gives no verdict (exit 2), as for a damaged baseline.
- **Gate.** A finding with an active suppression never fails the gate. A finding whose suppression has expired counts as new for the gate, even if the baseline lists it, so an expired decision fails the build until someone renews it or fixes the code. `gpm check` also lists suppressions that expire within 14 days and entries that match no current finding.
- **Writing entries.** `gpm suppress <finding-id|fingerprint> --reason <text> [--expires <date>] [--by <name>]` adds or renews one entry (default expiry 90 days, `by` defaults to `git config user.name`) and keeps the file sorted.
- **Annotations.** The free-text part of accepting a finding is the suppression's `reason`. There is no separate annotation store in M9; model-written annotations stay in M15, opt-in and outside the gate.
- **SARIF.** `gpm check --sarif <file>` writes SARIF 2.1.0 as an adapter over findings: one rule per `ruleId`, one result per current finding with its evidence ranges as locations, the fingerprint under `partialFingerprints`, `baselineState` (`new` or `unchanged`) when a baseline exists, and an `accepted` external suppression with the reason for actively suppressed findings. The internal model is not changed to fit SARIF.
- **Action.** An opt-in `sarif-upload` input writes the SARIF file and uploads it to GitHub code scanning; the calling workflow grants `security-events: write`.

## Consequences
- Accepted risk is visible in review (a diff to `gpm.suppressions.json`) and cannot last more than a year without a new decision.
- Dates make `gpm check` depend on the current day; tests pass the date in.
- Code scanning on private repositories needs GitHub Advanced Security, which is why the upload is opt-in.
