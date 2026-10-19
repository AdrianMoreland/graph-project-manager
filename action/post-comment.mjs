// Creates or updates the one gpm comment on a pull request. Used by run.mjs only; the gpm CLI itself
// never talks to the network. The comment is found by a marker line, so later pushes edit it in place.

export const MARKER = '<!-- gpm-pr-comment -->';
const MAX_BODY = 60000;

/** The body to post: the marker first (so the comment can be found again), the text cut to GitHub's limit. */
export function commentBody(markdown) {
  const text =
    markdown.length > MAX_BODY
      ? `${markdown.slice(0, MAX_BODY)}\n\n_…cut: the comment was too long._`
      : markdown;
  return `${MARKER}\n${text}`;
}

async function call(fetchImpl, token, method, url, body) {
  const response = await fetchImpl(url, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      accept: 'application/vnd.github+json',
      'content-type': 'application/json',
      'x-github-api-version': '2022-11-28',
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (!response.ok) {
    const error = new Error(`${method} ${url} -> ${response.status}`);
    error.status = response.status;
    throw error;
  }
  return response.json();
}

/**
 * Posts `markdown` as the single gpm comment on pull request `number`, or edits the existing one.
 * Returns what happened: 'created', 'updated' or 'unchanged'. Throws with `status` set on an API error.
 */
export async function upsertComment({
  apiUrl,
  repository,
  number,
  token,
  markdown,
  fetchImpl = fetch,
}) {
  const base = `${apiUrl}/repos/${repository}/issues`;
  const body = commentBody(markdown);
  for (let page = 1; page <= 20; page++) {
    const comments = await call(
      fetchImpl,
      token,
      'GET',
      `${base}/${number}/comments?per_page=100&page=${page}`,
    );
    const mine = comments.find((c) => typeof c.body === 'string' && c.body.startsWith(MARKER));
    if (mine) {
      if (mine.body === body) return 'unchanged';
      await call(fetchImpl, token, 'PATCH', `${base}/comments/${mine.id}`, { body });
      return 'updated';
    }
    if (comments.length < 100) break;
  }
  await call(fetchImpl, token, 'POST', `${base}/${number}/comments`, { body });
  return 'created';
}
