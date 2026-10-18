/**
 * Strongly connected components (Tarjan, iterative so deep import chains cannot overflow the stack).
 * Returns every component, members sorted, components sorted by their first member, so output is
 * deterministic. A component of one node is a cycle only when that node has a self-edge.
 */
export function stronglyConnected(
  nodes: readonly string[],
  successors: ReadonlyMap<string, readonly string[]>,
): string[][] {
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const components: string[][] = [];
  let counter = 0;

  for (const root of [...nodes].sort()) {
    if (index.has(root)) continue;
    const frames: { node: string; next: number }[] = [{ node: root, next: 0 }];
    index.set(root, counter);
    low.set(root, counter);
    counter += 1;
    stack.push(root);
    onStack.add(root);

    while (frames.length > 0) {
      const frame = frames[frames.length - 1];
      if (!frame) break;
      const out = successors.get(frame.node) ?? [];
      if (frame.next < out.length) {
        const w = out[frame.next];
        frame.next += 1;
        if (w === undefined) continue;
        if (!index.has(w)) {
          index.set(w, counter);
          low.set(w, counter);
          counter += 1;
          stack.push(w);
          onStack.add(w);
          frames.push({ node: w, next: 0 });
        } else if (onStack.has(w)) {
          low.set(frame.node, Math.min(low.get(frame.node) ?? 0, index.get(w) ?? 0));
        }
      } else {
        frames.pop();
        const parent = frames[frames.length - 1];
        if (parent) {
          low.set(parent.node, Math.min(low.get(parent.node) ?? 0, low.get(frame.node) ?? 0));
        }
        if (low.get(frame.node) === index.get(frame.node)) {
          const component: string[] = [];
          for (;;) {
            const w = stack.pop();
            if (w === undefined) break;
            onStack.delete(w);
            component.push(w);
            if (w === frame.node) break;
          }
          components.push(component.sort());
        }
      }
    }
  }
  return components.sort((a, b) => (a[0] ?? '').localeCompare(b[0] ?? ''));
}

/** Components that really contain a cycle: more than one member, or a single node importing itself. */
export function cyclicComponents(
  nodes: readonly string[],
  successors: ReadonlyMap<string, readonly string[]>,
): string[][] {
  return stronglyConnected(nodes, successors).filter(
    (c) => c.length > 1 || (c[0] !== undefined && (successors.get(c[0]) ?? []).includes(c[0])),
  );
}

/** Shortest cycle through `start` that stays inside `members`: [start, ..., last], closing edge last -> start. */
export function shortestCycleThrough(
  start: string,
  members: ReadonlySet<string>,
  successors: ReadonlyMap<string, readonly string[]>,
): string[] {
  const previous = new Map<string, string>();
  const queue: string[] = [];
  for (const w of [...(successors.get(start) ?? [])].sort()) {
    if (!members.has(w)) continue;
    if (w === start) return [start];
    if (!previous.has(w)) {
      previous.set(w, start);
      queue.push(w);
    }
  }
  for (let head = 0; head < queue.length; head++) {
    const v = queue[head];
    if (v === undefined) break;
    for (const w of [...(successors.get(v) ?? [])].sort()) {
      if (!members.has(w)) continue;
      if (w === start) {
        const path = [v];
        for (let p = previous.get(v); p !== undefined && p !== start; p = previous.get(p))
          path.push(p);
        return [start, ...path.reverse()];
      }
      if (!previous.has(w)) {
        previous.set(w, v);
        queue.push(w);
      }
    }
  }
  return [start];
}
