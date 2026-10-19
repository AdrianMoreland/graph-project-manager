# Oracle comparison on Finally (read-only)

Run on 2026-10-19. Not a gate: it records how our file-to-file import edges compare with dependency-cruiser's on a real repository. The repository was only read. The comparison script lived outside this repo; the fixture version of the same check is `packages/extractor-ts/src/oracle.test.ts`.

Setup: our `extract()` over the whole repository, against dependency-cruiser 17.2.0 run once per package with that package's `tsconfig.app.json` or `tsconfig.json`, working directory set to the package.

| | Edges |
|---|---|
| Ours | 984 |
| Oracle | 1173 |
| In both | 865 |
| Only ours | 0 |
| Type-only flag differs on a shared edge | 0 |
| Only the oracle (explained below) | 308 |

The 308 oracle-only edges, by cause:

| Cause | Edges | Why we differ |
|---|---|---|
| Import of another workspace package, resolved by the oracle through `node_modules` to `<package>/dist/index.cjs` | 207 | We map a workspace package import to the package, not to a built file. Intended (graph model: package edges) |
| Files under `packages/db/src/generated` | 100 | The directory is in `.gitignore`; we respect it when scanning |
| A stylesheet import (`index.css`) | 1 | Assets are not scanned source files |

No unexplained difference. Re-run after any change to import resolution.

The first run, with the web app's `tsconfig.json` instead of `tsconfig.app.json`, showed 193 edges only we resolve: that app's `@/` alias lives in the referenced project file, and dependency-cruiser does not follow `references`. We do (solution-style fixture). The count above uses the right file for the oracle.
