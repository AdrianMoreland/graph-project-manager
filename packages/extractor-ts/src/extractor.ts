import type { Edge, Entity, Limitation } from '@gpm/model';
import type { Extraction } from './extract.js';

export interface ExtractorContext {
  root: string;
  /** Path prefixes from `gpm.config.json` to leave out. */
  exclude: readonly string[];
  /** Entities found so far (the import graph and earlier extractors), for extractors that build on them. */
  known?: readonly Entity[];
  /** `contracts.models` of `gpm.config.json`: contract schema name to Prisma model name. */
  contractModels?: Readonly<Record<string, string>>;
  /** `contracts.factories` of `gpm.config.json`: the project's wrappers around `createZodDto`. */
  dtoFactories?: readonly string[];
}

/** What an additional extractor adds to the TypeScript import graph. */
export interface Contribution {
  entities: Entity[];
  edges: Edge[];
  limitations: Limitation[];
}

/**
 * A source of facts besides the TypeScript import graph (for example a Prisma schema). The
 * TypeScript extractor stays the base because it also provides coverage; extractors are a fixed
 * list in the CLI, not something loaded at run time (ADR 0006).
 */
export interface Extractor {
  /** Recorded as the `extractor` of every edge it emits. */
  id: string;
  extract(context: ExtractorContext): Promise<Contribution>;
}

/** Runs the extractors and adds their entities, edges and limitations to the base extraction. */
export async function withExtractors(
  base: Extraction,
  extractors: readonly Extractor[],
  context: ExtractorContext,
): Promise<Extraction> {
  const entities = [...base.entities];
  const edges = [...base.edges];
  const limitations = [...base.limitations];
  for (const extractor of extractors) {
    const added = await extractor.extract({ ...context, known: entities });
    entities.push(...added.entities);
    edges.push(...added.edges);
    limitations.push(...added.limitations);
  }
  return { ...base, entities, edges, limitations };
}
