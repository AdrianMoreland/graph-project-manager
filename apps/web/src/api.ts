import { docResponse, roadmapResponse, type DocResponse, type RoadmapResponse } from '@gpm/model';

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
