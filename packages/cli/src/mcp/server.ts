import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  diffInput,
  diffOutput,
  findingsInput,
  findingsOutput,
  impactInput,
  impactOutput,
  neighborsInput,
  neighborsOutput,
  pathInput,
  pathOutput,
} from '@gpm/model';
import type { Io } from '../io.js';
import { KNIP_OPTION, OUT_OPTION } from '../scan.js';
import { todayOf } from '../suppressions-file.js';
import { getVersion } from '../version.js';
import {
  diffTool,
  findingsTool,
  impactTool,
  neighborsTool,
  pathTool,
  type McpContext,
  type ToolResult,
} from './tools.js';

const USAGE = 'Usage: gpm mcp [path] [--out dir] [--knip file]\n';

/** Tool results as MCP content: the JSON as text, the same object as structured content. */
function reply<T extends Record<string, unknown>>(result: ToolResult<T>) {
  if (!result.ok)
    return { isError: true, content: [{ type: 'text' as const, text: result.error }] };
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(result.value) }],
    structuredContent: result.value,
  };
}

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, openWorldHint: false } as const;

/** The read-only MCP server of ADR 0008: five tools over the last saved snapshot, no writes, no network. */
export function createMcpServer(ctx: McpContext): McpServer {
  const server = new McpServer({ name: 'gpm', version: getVersion() });
  server.registerTool(
    'neighbors',
    {
      title: 'Neighbors',
      description:
        'Relationships of one entity (file, package, module, endpoint, model...): what it uses (out) and what uses it (in), each with the source lines that prove it.',
      inputSchema: neighborsInput,
      outputSchema: neighborsOutput,
      annotations: READ_ONLY,
    },
    (input) => reply(neighborsTool(ctx, input)),
  );
  server.registerTool(
    'path',
    {
      title: 'Path',
      description:
        'The shortest chain of relationships from one entity to another (for example how a file reaches a package), each hop with its evidence.',
      inputSchema: pathInput,
      outputSchema: pathOutput,
      annotations: READ_ONLY,
    },
    (input) => reply(pathTool(ctx, input)),
  );
  server.registerTool(
    'impact',
    {
      title: 'Impact',
      description:
        'What a change to these files or packages can break: every file importing them directly or not (nearest first, with the import that links it), plus the packages and HTTP endpoints involved.',
      inputSchema: impactInput,
      outputSchema: impactOutput,
      annotations: READ_ONLY,
    },
    (input) => reply(impactTool(ctx, input)),
  );
  server.registerTool(
    'findings',
    {
      title: 'Findings',
      description:
        'Architecture findings exactly as the CI gate (gpm check) sees them, each marked new, baselined, suppressed or expired, with explanation, recommendation and evidence.',
      inputSchema: findingsInput,
      outputSchema: findingsOutput,
      annotations: READ_ONLY,
    },
    (input) => reply(findingsTool(ctx, input)),
  );
  server.registerTool(
    'diff',
    {
      title: 'Diff',
      description:
        'What changed between a saved base snapshot (or the committed baseline) and the latest scan: files, imports with evidence, package dependencies and the files affected.',
      inputSchema: diffInput,
      outputSchema: diffOutput,
      annotations: READ_ONLY,
    },
    (input) => reply(diffTool(ctx, input)),
  );
  return server;
}

/** `gpm mcp [path]`: serve the tools over stdio until the client disconnects. Exit 2 on bad usage. */
export async function mcpCommand(args: string[], io: Io): Promise<number> {
  let positionals: string[];
  let values;
  try {
    ({ positionals, values } = parseArgs({
      args,
      allowPositionals: true,
      options: { ...OUT_OPTION, ...KNIP_OPTION },
    }));
  } catch (error) {
    io.err(`${error instanceof Error ? error.message : 'Bad arguments'}\n${USAGE}`);
    return 2;
  }
  if (positionals.length > 1) {
    io.err(USAGE);
    return 2;
  }
  const root = resolve(io.cwd(), positionals[0] ?? '.');
  const ctx: McpContext = {
    root,
    out: resolve(io.cwd(), values.out ?? root),
    ...(values.knip !== undefined ? { knip: resolve(io.cwd(), values.knip) } : {}),
    today: () => todayOf(io),
  };
  const server = createMcpServer(ctx);
  const transport = new StdioServerTransport();
  const closed = new Promise<void>((done) => {
    transport.onclose = () => done();
    process.stdin.once('end', () => done());
  });
  await server.connect(transport);
  // stdout carries the protocol; the only human-readable line goes to stderr.
  io.err(`gpm mcp: serving ${root} over stdio\n`);
  await Promise.race([closed, io.waitForExit()]);
  await server.close();
  return 0;
}
