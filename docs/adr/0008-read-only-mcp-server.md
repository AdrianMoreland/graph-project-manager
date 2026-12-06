# 0008 A read-only MCP server over the last saved snapshot

status: accepted · 2026-12-06 · serves M15.1; keeps CD18 (deterministic default path)

## Context
Coding agents and editor tools should be able to ask the graph questions (what does this file touch, what breaks if it changes, which findings are open, what changed since main) and get answers with evidence, the same answers the report and the CI gate give. The Model Context Protocol is the common way such tools call local programs. The server must stay offline, must never execute commands, and must not put a model into scan, diff, check or report.

## Decision
- **Command and transport.** `gpm mcp [repo] [--out <dir>]` starts a Model Context Protocol server over stdio, built on the protocol's official TypeScript SDK. It takes the same repository and `--out` arguments as `gpm scan`. One server serves one repository.
- **Read-only over a saved scan.** The server reads `.gpm/snapshots/latest.json` and never scans or writes `.gpm/`. With no snapshot every tool returns an error that says to run `gpm scan`. Every answer carries the snapshot's content hash and `stale: true` when a file on disk no longer matches the hash recorded in the snapshot (or a scanned file is gone).
- **Tools.** `neighbors`, `path`, `impact`, `findings` and `diff`. Inputs and outputs are Zod schemas in `packages/model`; IDs are the snapshot's entity IDs.
- **Evidence.** Every edge and finding in an answer carries its evidence (source ranges with file and lines), so an agent can cite and open the source.
- **Findings match the gate.** `findings` computes findings in process exactly as `gpm check` does, with the baseline and suppressions applied, and marks each one `new`, `baselined`, `suppressed` or `expired` (its suppression has run out, so it fails the gate). It filters by rule, severity, path and status.
- **Impact through packages.** A workspace import names the package, not a file, so `impact` also follows imports of the package holding a changed file and marks those files `through: package` (the package entry may not re-export the change) as opposed to `through: file`.
- **Bounded answers.** List results are sorted, capped at 200 items by default (`limit` up to 1000), and report `truncated` and the total count.
- **No model.** Nothing in this path calls a model; model-written annotations remain M15.2, opt-in and outside the gate.

## Consequences
- An agent's answer can be out of date; the `stale` flag says so instead of rescanning silently, and the fix is `gpm scan`.
- The SDK is the first runtime dependency that exists only for agent access; it is confined to the `mcp` command.
