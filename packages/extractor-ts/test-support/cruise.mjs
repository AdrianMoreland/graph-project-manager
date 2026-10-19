// Runs dependency-cruiser with the working directory set to a fixture and prints the local,
// resolved dependencies as JSON. A separate process because its tsconfig path handling reads the
// working directory, and vitest workers cannot change it. Used by src/oracle.test.ts only.
// Usage: node cruise.mjs <dir> [tsconfig]
import { cruise } from 'dependency-cruiser';

const [dir, tsConfig] = process.argv.slice(2);
const result = await cruise([dir], {
  exclude: { path: 'node_modules' },
  tsPreCompilationDeps: true,
  ...(tsConfig ? { ruleSet: { options: { tsConfig: { fileName: tsConfig } } } } : {}),
});
const edges = [];
for (const m of result.output.modules) {
  for (const d of m.dependencies) {
    if (d.couldNotResolve || d.coreModule || d.resolved.includes('node_modules')) continue;
    edges.push({
      from: m.source,
      to: d.resolved,
      typeOnly: d.dependencyTypes.includes('type-only'),
    });
  }
}
process.stdout.write(JSON.stringify(edges));
