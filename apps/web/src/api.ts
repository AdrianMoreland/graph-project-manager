import {
  analysisStatus,
  docResponse,
  exploreDetail,
  exploreEgo,
  exploreIndex,
  roadmapResponse,
  type AnalysisStatus,
  type DocResponse,
  type ExploreDetail,
  type ExploreEgo,
  type ExploreIndex,
  type RoadmapResponse,
} from '@gpm/model';

async function getJson(url: string, signal?: AbortSignal): Promise<unknown> {
  const res = await fetch(url, signal ? { signal } : {});
  if (!res.ok) throw new Error(`The server answered ${res.status}`);
  return res.json();
}

/** Fetches the roadmap and validates it with the same schema the server used. */
export async function fetchRoadmap(signal?: AbortSignal): Promise<RoadmapResponse> {
  const parsed = roadmapResponse.safeParse(await getJson('/api/roadmap', signal));
  if (!parsed.success) throw new Error('The server sent the roadmap in an unexpected shape');
  return parsed.data;
}

/** Fetches a markdown document that the roadmap links with `docs:`. */
export async function fetchDoc(path: string, signal?: AbortSignal): Promise<DocResponse> {
  const parsed = docResponse.safeParse(
    await getJson(`/api/doc?path=${encodeURIComponent(path)}`, signal),
  );
  if (!parsed.success) throw new Error('The server sent the document in an unexpected shape');
  return parsed.data;
}

/** Fetches whether code analysis has produced any snapshot. */
export async function fetchAnalysis(signal?: AbortSignal): Promise<AnalysisStatus> {
  const parsed = analysisStatus.safeParse(await getJson('/api/analysis', signal));
  if (!parsed.success)
    throw new Error('The server sent the analysis status in an unexpected shape');
  return parsed.data;
}

/** Fetches the search registry from the last scan; `not-run` when nothing was scanned. */
export async function fetchExploreIndex(signal?: AbortSignal): Promise<ExploreIndex> {
  const parsed = exploreIndex.safeParse(await getJson('/api/explore/entities', signal));
  if (!parsed.success) throw new Error('The server sent the explorer index in an unexpected shape');
  return parsed.data;
}

/** Fetches one entity with its direct relationships and findings. */
export async function fetchExploreDetail(id: string, signal?: AbortSignal): Promise<ExploreDetail> {
  const parsed = exploreDetail.safeParse(
    await getJson(`/api/explore/entity?id=${encodeURIComponent(id)}`, signal),
  );
  if (!parsed.success) throw new Error('The server sent the entity in an unexpected shape');
  return parsed.data;
}

/** Fetches the ego graph around one entity, laid out by the server. */
export async function fetchExploreEgo(
  id: string,
  depth: number,
  direction: 'out' | 'in' | 'both',
  signal?: AbortSignal,
  view: { collapse?: string; open?: readonly string[]; skip?: readonly string[] } = {},
): Promise<ExploreEgo> {
  const query = new URLSearchParams({ id, depth: String(depth), direction });
  if (view.collapse) query.set('group', view.collapse);
  if (view.open?.length) query.set('open', view.open.join(','));
  if (view.skip?.length) query.set('hide', view.skip.join(','));
  const parsed = exploreEgo.safeParse(await getJson(`/api/explore/ego?${query}`, signal));
  if (!parsed.success) throw new Error('The server sent the ego graph in an unexpected shape');
  return parsed.data;
}
