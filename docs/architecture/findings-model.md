# Findings and detector model

Every analysis result is a **finding** produced by a **detector**. Views, the roadmap, history comparison and CI all read the same findings; no view computes its own.

## Finding contract (v1)

```
Finding = {
  id,                      // stable: 'find:' + fingerprint
  fingerprint,             // hash(ruleId + canonical key), see below
  ruleId,                  // e.g. 'cycles/file'
  detector: { name, version },
  severity: 'error' | 'warning' | 'info',
  confidence: 'proven' | 'high' | 'medium' | 'low',   // proven only for deterministic detectors on resolved facts
  assurance: 'deterministic' | 'heuristic',
  title, explanation, recommendation, validation,    // validation = how a human can confirm or refute it
  affected: EntityId[],
  evidence: Evidence[],    // source ranges etc.; at least one
  snapshot: { id, revision },
  firstSeen, lastSeen,     // snapshot revisions, filled when compared with history/baseline
  lifecycle: 'new' | 'existing' | 'resolved' | 'regressed',   // relative to the baseline; derived, not stored in the finding
  suppression?: { reason, by, since, expires }   // M9: from gpm.suppressions.json, joined by fingerprint (ADR 0007)
}
```

**Severity vs confidence.** Severity is the rule's impact as configured; confidence is how sure the detector is that the fact is true. A heuristic finding can never have `proven`. A deterministic finding on an unresolved edge is not produced; the limitation is reported instead.

**Fingerprint.** `hash(ruleId + canonical key)` where the key is built only from entity IDs and rule parameters, never line numbers, so a finding survives edits elsewhere in a file. Cycles: sorted member IDs. Boundary: rule id + from entity + to entity. The key definition is part of each detector's declaration and is tested.

**Lifecycle (derived against `gpm.baseline.json`, implemented in M6).** `new` = fingerprint absent from the baseline · `existing` = present in both · `resolved` = in baseline, absent now · `regressed` = previously resolved (marked in baseline history) and present again. The baseline stores fingerprints, rule id and severity only (OD5). Suppressions with a required expiry (at most a year) live in `gpm.suppressions.json` (M9, [ADR 0007](../adr/0007-suppressions-and-sarif.md)): an active suppression keeps a finding out of the gate; an expired one makes it count as new again.

**CI semantics (`gpm check`).** Exit 0: no `new` finding at or above the configured severity and analysis complete. Exit 1: such findings exist. Exit 2: analysis incomplete or failed (unparsable project, schema mismatch). Output has a human and a JSON form.

**Interchange.** SARIF 2.1.0 export (`gpm check --sarif`) is an adapter over findings (M9, ADR 0007); the internal model is not forced into SARIF. External tool results are imported as findings with `origin: reported` and are reconciled by fingerprint only when the tool and rule are explicitly mapped, never fuzzy-matched.

## Detector declaration

Every detector ships a declaration (schema in `packages/model`, file next to the detector) and cannot be registered without it:

| Field | Meaning |
|---|---|
| `ruleId`, `version` | identity |
| `detects` | one-sentence statement of what is detected |
| `requires` | entity/edge types, origins and assurance it needs as input |
| `assurance` | deterministic or heuristic |
| `limits` | known blind spots (e.g. dynamic imports with non-literal specifiers) |
| `confidenceMeaning` | what each confidence value means for this rule |
| `fingerprintKey` | how the canonical key is built |
| `validation` | how to verify a report by hand |
| `fixtures` | positive and negative fixture paths |
| `expectedCost` | rough complexity (e.g. linear in edges) |

## Detectors for the MVP

| Rule | Milestone | Assurance | Input | Reports | Known limits |
|---|---|---|---|---|---|
| `cycles/file` | M3 | deterministic | `imports` between files | each strongly connected component with more than one file, plus one shortest representative cycle with per-edge evidence | non-literal dynamic imports and unresolved specifiers are not edges |
| `cycles/package` | M3 | deterministic | derived package `depends_on` | package SCCs | same |
| `boundary/forbidden-dependency` | M5 | deterministic | `imports`, config groups and rules | one finding per (from, to) pair violating a `forbid` or `allow-only` rule, with the import evidence | only as accurate as group membership in the config |
| `boundary/deep-import` | M5 | deterministic | `imports`, `exposes` | imports that reach inside another package's non-public files | packages without declared public API are skipped and listed |
| `dead-code/unused-file`, `unused-export`, `unused-type`, `unused-dependency` | M7.2 | heuristic (confidence medium) | a saved `knip --reporter json` result, passed with `--knip file` | what knip reports, with file and line; gpm has no dead-code detector of its own | knip's blind spots: dynamic and string-based loading, framework conventions; entries with a non-repo-relative path are skipped |

**Type-only cycles** are reported with severity `warning` and a note by default, value-level cycles as `error` (proposed, OD4).

## Heuristic detectors (later)

SOLID smells, god modules, feature envy and dead code cannot be proven from static metrics. Each such detector must, before it is built, state its evidence, its heuristic nature, how a reviewer can confirm a hit, and a measured precision on at least two real repositories. Its findings carry `assurance: heuristic` and a `confidence` below `proven`, and the UI labels them "candidate".

## Reconciling duplicates

Two detectors may report the same underlying fact (for example an imported tool and a native rule). They stay separate findings and are grouped in the UI by affected entities; they are only merged when a mapping between rule ids is explicitly configured.

## Configuring boundary rules

Rules live in `gpm.config.json` under `boundaries`. Groups name folders; the longest matching folder prefix decides which group a file (or package directory) belongs to, and files in no group are not checked. Three rule kinds, each with an optional `reason` (shown in the report) and `severity` (`error` by default):

```json
{
  "boundaries": {
    "groups": { "model": ["packages/model"], "web": ["apps/web"], "cli": ["packages/cli"] },
    "rules": [
      { "kind": "allow-only", "from": "model", "to": [], "reason": "Base layer." },
      { "kind": "forbid", "from": "web", "to": ["cli"] },
      { "kind": "public-api" }
    ]
  }
}
```

- `forbid`: files in `from` may not import anything in the groups `to`.
- `allow-only`: files in `from` may import only their own group and the groups listed in `to`.
- `public-api`: a file in one package may import another package's files only through that package's entry file (`src/index.*` or `index.*`, or `entries` per package name). Packages without an entry file are skipped.

A rule that names an undefined group stops the scan with the rule's position. One finding is produced per violating pair of files (or file and package), with every import that causes it as evidence; its fingerprint ignores line numbers. Both rule IDs are `boundary/forbidden-dependency` (forbid and allow-only) and `boundary/deep-import` (public-api).

## Baseline and gate

`gpm baseline update` scans, then writes `gpm.baseline.json`: the commit it was taken at, one entry per finding (fingerprint, rule, severity, title), and the internal package dependencies as `from>to`. It holds no timestamps and is sorted, so updating it twice gives the same bytes. A finding is **new** when its fingerprint is not in the baseline, **existing** when it is, and a baseline entry that no longer occurs is **resolved**. After a resolved entry is dropped by the next update, the same finding returning is new again; there is no separate "regressed" state.

`gpm check [--fail-on error|warning] [--json]` scans and compares. Exit 0: no new finding at or above the threshold. Exit 1: there is one. Exit 2: no verdict, because the scan found no source files, could not read some, the config or baseline is damaged. Unresolved imports are reported but do not change the exit code.
