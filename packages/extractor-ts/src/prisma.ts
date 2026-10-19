import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { getSchema } from '@mrleebo/prisma-ast';
import {
  dbModelId,
  repoPath,
  type DbField,
  type DbModelEntity,
  type Edge,
  type Entity,
  type Limitation,
} from '@gpm/model';
import { listFiles } from './discover.js';
import type { Extractor } from './extractor.js';

export const PRISMA_EXTRACTOR_ID = 'prisma-schema@0.1.0';

/** The part of the prisma-ast output this extractor reads. */
interface AstAttribute {
  name: string;
  args?: { value: unknown }[];
}
interface AstField {
  type: 'field';
  name: string;
  fieldType: unknown;
  array?: boolean;
  optional?: boolean;
  attributes?: AstAttribute[];
}
type AstProperty = { type: string; name?: string };
interface AstModel {
  name: string;
  properties: AstProperty[];
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const isField = (p: AstProperty): p is AstField => p.type === 'field';

/** Names listed in a `fields: [a, b]`-style argument of an attribute. */
function listArg(attribute: AstAttribute | undefined, key: string): string[] {
  for (const arg of attribute?.args ?? []) {
    const v = arg.value;
    if (isObject(v) && v['type'] === 'keyValue' && v['key'] === key) {
      const value = v['value'];
      if (isObject(value) && Array.isArray(value['args'])) {
        return value['args'].filter((a): a is string => typeof a === 'string');
      }
    }
  }
  return [];
}

/** Members of `@@id([..])` / `@@unique([..])` style block attributes. */
function blockList(attribute: AstAttribute): string[] {
  const first = attribute.args?.[0]?.value;
  return isObject(first) && Array.isArray(first['args'])
    ? first['args'].filter((a): a is string => typeof a === 'string')
    : [];
}

/** 1-based line of a field inside a model block, so edges can point at their source. */
function fieldRange(
  lines: string[],
  model: string,
  field: string,
): { line: number; col: number; endCol: number } | undefined {
  const start = lines.findIndex((l) => new RegExp(`^\\s*model\\s+${model}\\s*\\{`).test(l));
  if (start < 0) return undefined;
  for (let i = start + 1; i < lines.length; i++) {
    const text = lines[i] ?? '';
    if (/^\s*\}/.test(text)) return undefined;
    const m = new RegExp(`^(\\s*)${field}\\s`).exec(text);
    if (m) return { line: i + 1, col: (m[1]?.length ?? 0) + 1, endCol: text.trimEnd().length + 1 };
  }
  return undefined;
}

const has = (field: AstField, name: string) =>
  (field.attributes ?? []).some((a) => a.name === name);
const relationOf = (field: AstField) => (field.attributes ?? []).find((a) => a.name === 'relation');

interface ParsedModel {
  entity: DbModelEntity;
  ast: AstModel;
}

/**
 * Reads Prisma schema files into `db_model` entities and `relates_to` edges. An edge goes from the
 * model that holds the foreign key to the model it references, so it reads like an import: the
 * holder depends on the target. Implicit many-to-many relations (a list on both sides, no foreign
 * key) become one edge from the model that sorts first. Source: the declared schema, so provenance
 * is `declared` / `deterministic`. Enums and views are not entities; a field keeps its type name.
 */
export const prismaExtractor: Extractor = {
  id: PRISMA_EXTRACTOR_ID,
  async extract({ root, exclude }) {
    const entities: Entity[] = [];
    const edges: Edge[] = [];
    const limitations: Limitation[] = [];
    const { files } = await listFiles(root, exclude, (p) => p.endsWith('.prisma'));
    const models = new Map<string, ParsedModel>();
    const sources = new Map<string, string[]>();

    for (const file of files) {
      if (!repoPath.safeParse(file).success) continue;
      let text: string;
      try {
        text = readFileSync(join(root, file), 'utf8');
      } catch {
        limitations.push({ stage: 'discover', reason: 'schema file could not be read', file });
        continue;
      }
      sources.set(file, text.split(/\r?\n/));
      let list: unknown[];
      try {
        list = getSchema(text).list;
      } catch (error) {
        const token = isObject(error) ? error['token'] : undefined;
        const line = isObject(token) ? token['startLine'] : undefined;
        limitations.push({
          stage: 'parse',
          reason: 'schema could not be parsed; its models are not in the graph',
          file,
          ...(typeof line === 'number' && line >= 1 ? { line } : {}),
        });
        continue;
      }
      for (const block of list) {
        if (!isObject(block) || block['type'] !== 'model' || typeof block['name'] !== 'string') {
          continue;
        }
        const ast = block as unknown as AstModel;
        if (models.has(ast.name)) {
          limitations.push({
            stage: 'resolve',
            reason: `model ${ast.name} is declared in more than one schema; the first one is used`,
            file,
          });
          continue;
        }
        const fields: DbField[] = ast.properties.filter(isField).map((f) => ({
          name: f.name,
          type: typeof f.fieldType === 'string' ? f.fieldType : 'Unsupported',
          optional: f.optional === true,
          list: f.array === true,
          id: has(f, 'id'),
          unique: has(f, 'unique'),
        }));
        models.set(ast.name, {
          ast,
          entity: { type: 'db_model', id: dbModelId(ast.name), name: ast.name, path: file, fields },
        });
      }
    }

    for (const name of [...models.keys()].sort()) {
      const { entity, ast } = models.get(name) as ParsedModel;
      entities.push(entity);
      const lines = sources.get(entity.path) ?? [];
      const compositeKeys = (ast.properties as (AstProperty & AstAttribute)[])
        .filter((p) => p.type === 'attribute' && (p.name === 'id' || p.name === 'unique'))
        .map(blockList);

      for (const field of ast.properties.filter(isField)) {
        const target =
          typeof field.fieldType === 'string' ? models.get(field.fieldType) : undefined;
        if (!target) continue;
        const relation = relationOf(field);
        const keys = listArg(relation, 'fields');
        let cardinality: 'many-to-one' | 'one-to-one' | 'many-to-many';
        if (keys.length > 0) {
          const single =
            keys.length === 1 &&
            entity.fields.some((f) => f.name === keys[0] && (f.id || f.unique));
          const composite = compositeKeys.some(
            (k) => k.length === keys.length && keys.every((x) => k.includes(x)),
          );
          cardinality = single || composite ? 'one-to-one' : 'many-to-one';
        } else if (field.array === true) {
          // A list with no foreign key on either side is an implicit many-to-many table.
          const back = target.ast.properties
            .filter(isField)
            .find(
              (p) =>
                p.fieldType === name &&
                p.array === true &&
                listArg(relationOf(p), 'fields').length === 0,
            );
          const first =
            name < target.entity.name ||
            (name === target.entity.name && field.name < (back?.name ?? ''));
          if (!back || !first) continue;
          cardinality = 'many-to-many';
        } else {
          continue;
        }
        const range = fieldRange(lines, name, field.name);
        edges.push({
          id: `relates_to:${entity.id}->${target.entity.id}:${field.name}`,
          type: 'relates_to',
          from: entity.id,
          to: target.entity.id,
          origin: 'declared',
          assurance: 'deterministic',
          extractor: PRISMA_EXTRACTOR_ID,
          attributes: { field: field.name, cardinality, optional: field.optional === true },
          evidence: range
            ? [
                {
                  kind: 'source-range',
                  file: entity.path,
                  startLine: range.line,
                  startCol: range.col,
                  endLine: range.line,
                  endCol: range.endCol,
                  text: (lines[range.line - 1] ?? '').trim().slice(0, 200),
                },
              ]
            : [],
        });
      }
    }
    edges.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    return { entities, edges, limitations };
  },
};
