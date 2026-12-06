import type { Finding, Suppression } from '@gpm/model';

/** Where SARIF readers link to for the tool. */
const INFORMATION_URI = 'https://github.com/AdrianMoreland/graph-project-manager';
/** At most this many extra evidence ranges per result; the first range is the main location. */
const MAX_RELATED = 50;

const LEVEL = { error: 'error', warning: 'warning', info: 'note' } as const;

export interface SarifInput {
  version: string;
  /** Every current finding (new and existing). */
  findings: readonly Finding[];
  /** Fingerprints that are new against the baseline; undefined when there is no baseline. */
  newFingerprints: ReadonlySet<string> | undefined;
  /** Active suppressions by fingerprint. */
  active: ReadonlyMap<string, Suppression>;
  /** Expired suppressions by fingerprint: reported, but not as suppressed. */
  expired: ReadonlyMap<string, Suppression>;
}

const location = (e: Finding['evidence'][number]) => ({
  physicalLocation: {
    artifactLocation: { uri: e.file, uriBaseId: '%SRCROOT%' },
    region: {
      startLine: e.startLine,
      startColumn: e.startCol,
      endLine: e.endLine,
      endColumn: e.endCol,
      ...(e.text ? { snippet: { text: e.text } } : {}),
    },
  },
});

/**
 * SARIF 2.1.0 for the current findings (ADR 0007): one rule per `ruleId`, one result per finding,
 * the fingerprint as a partial fingerprint, the baseline state when there is a baseline, and an
 * accepted external suppression for actively suppressed findings. An adapter only: the internal
 * finding model is not shaped by SARIF.
 */
export function toSarif(input: SarifInput): object {
  const sorted = [...input.findings].sort(
    (a, b) => a.ruleId.localeCompare(b.ruleId) || a.fingerprint.localeCompare(b.fingerprint),
  );
  const ruleIds = [...new Set(sorted.map((f) => f.ruleId))];
  const firstOf = new Map<string, Finding>();
  for (const f of sorted) if (!firstOf.has(f.ruleId)) firstOf.set(f.ruleId, f);

  const rules = ruleIds.map((id) => {
    const sample = firstOf.get(id)!;
    return {
      id,
      name: id
        .split(/[/-]/)
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(''),
      shortDescription: { text: `gpm rule ${id}` },
      help: { text: sample.recommendation },
      defaultConfiguration: { level: LEVEL[sample.severity] },
      properties: { tags: ['architecture', 'dependencies'] },
    };
  });

  const results = sorted.map((f) => {
    const [main, ...rest] = f.evidence;
    const active = input.active.get(f.fingerprint);
    const expired = input.expired.get(f.fingerprint);
    return {
      ruleId: f.ruleId,
      ruleIndex: ruleIds.indexOf(f.ruleId),
      level: LEVEL[f.severity],
      message: { text: `${f.title}. ${f.explanation}` },
      locations: main ? [location(main)] : [],
      ...(rest.length > 0
        ? {
            relatedLocations: rest
              .slice(0, MAX_RELATED)
              .map((e, i) => ({ id: i + 1, ...location(e) })),
          }
        : {}),
      partialFingerprints: { 'gpmFingerprint/v1': f.fingerprint },
      ...(input.newFingerprints
        ? { baselineState: input.newFingerprints.has(f.fingerprint) ? 'new' : 'unchanged' }
        : {}),
      ...(active
        ? {
            suppressions: [
              {
                kind: 'external',
                status: 'accepted',
                justification: `${active.reason} (by ${active.by}, until ${active.expires})`,
              },
            ],
          }
        : {}),
      properties: {
        gpmId: f.id,
        confidence: f.confidence,
        assurance: f.assurance,
        validation: f.validation,
        ...(expired ? { suppressionExpired: expired.expires } : {}),
      },
    };
  });

  return {
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    version: '2.1.0',
    runs: [
      {
        tool: {
          driver: { name: 'gpm', version: input.version, informationUri: INFORMATION_URI, rules },
        },
        columnKind: 'unicodeCodePoints',
        results,
      },
    ],
  };
}
