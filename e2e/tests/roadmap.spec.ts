/// <reference lib="dom" />
import { readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';

// serve-fixture.mjs copies e2e/fixtures here before starting the server.
const ROADMAP_FILE = join(tmpdir(), 'gpm-e2e-work', 'roadmap.md');
const ORIGINAL = readFileSync(join(import.meta.dirname, '..', 'fixtures', 'roadmap.md'), 'utf8');

test.afterEach(() => {
  writeFileSync(ROADMAP_FILE, ORIGINAL);
});

test('overview shows the current milestone, next tasks and a blocker', async ({ page }) => {
  await page.goto('/');

  const current = page.getByRole('region', { name: 'Current milestone' });
  await expect(current).toContainText('M0');
  await expect(current).toContainText('Foundation');
  await expect(current).toContainText('1 of 3 tasks done (declared)');

  const next = page.getByRole('region', { name: 'Next actionable tasks' }).getByRole('listitem');
  await expect(next).toHaveCount(2);
  await expect(next.nth(0)).toContainText('M0.2 Write the guide');
  await expect(next.nth(1)).toContainText('M0.3 Polish the tooling');

  const blocked = page.getByRole('region', { name: 'Blocked' });
  await expect(blocked).toContainText('M1.1 Choose a host');
  await expect(blocked).toContainText('waiting for OD1');
  await expect(page.getByRole('region', { name: 'Open decisions' })).toContainText(
    'OD1 Which host to use',
  );
});

test('a blocked task opens its detail page', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('region', { name: 'Blocked' }).getByRole('link').first().click();

  await expect(page).toHaveURL(/\/tasks\/M1\.1$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('M1.1 Choose a host');
  await expect(page.getByText('Blocked: waiting for OD1')).toBeVisible();
  await expect(page.getByText(/Held by open decision OD1/)).toBeVisible();
});

test('a linked document renders in place', async ({ page }) => {
  await page.goto('/tasks/M0.2');
  await page.getByText('docs/guide.md').click();
  await expect(page.getByRole('heading', { name: 'Fixture guide' })).toBeVisible();
  await expect(page.getByRole('table')).toBeVisible();
});

test('editing roadmap.md updates the open page without a reload', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('region', { name: 'Next actionable tasks' })).toContainText(
    'Polish the tooling',
  );

  writeFileSync(ROADMAP_FILE, ORIGINAL.replace('Polish the tooling', 'Polish the toolbox'));

  await expect(page.getByRole('region', { name: 'Next actionable tasks' })).toContainText(
    'Polish the toolbox',
  );
});

test('the dependency graph draws and lists dependencies', async ({ page }) => {
  await page.goto('/graph');
  await expect(page.getByRole('heading', { name: 'Task dependencies' })).toBeVisible();
  await expect(page.locator('.graph canvas').first()).toBeVisible();

  await page.getByText('Dependencies as a list').click();
  await expect(
    page.getByRole('listitem').filter({ hasText: 'M1.2 needs M0.2, M1.1' }),
  ).toBeVisible();
});

test('the API refuses documents the roadmap does not link', async ({ request }) => {
  const linked = await request.get('/api/doc?path=docs/guide.md');
  expect(linked.status()).toBe(200);
  const other = await request.get('/api/doc?path=../package.json');
  expect(other.status()).toBe(404);
});

test('search to entity to finding and back, with the view held in the URL', async ({ page }) => {
  await page.goto('/explore');
  await page.keyboard.press('Control+k');
  const dialog = page.getByRole('dialog', { name: 'Search' });
  await dialog.getByRole('combobox').fill('orders');
  await dialog.getByRole('option').first().click();

  // The entity page: search params hold the selection.
  await expect(page).toHaveURL(/id=file%3Asrc%2Forders\.ts/);
  await expect(page.getByRole('heading', { level: 1, name: 'src/orders.ts' })).toBeVisible();
  await page.getByLabel('Depth').selectOption('2');
  await page.getByLabel('Blast radius').check();
  await expect(page).toHaveURL(/depth=2/);
  await expect(page).toHaveURL(/blast=true/);

  // To the finding: the breadcrumbs show where we came from and the graph marks the cycle.
  await page.getByRole('link', { name: /cycle/i }).first().click();
  await expect(page).toHaveURL(/id=find%3A/);
  const crumbs = page.getByRole('navigation', { name: 'Breadcrumb' });
  await expect(crumbs).toContainText('src/orders.ts');
  await expect(page.locator('.graph canvas').first()).toBeVisible();
  await expect(
    page.getByText('Heavy accent lines mark the imports the finding names'),
  ).toBeVisible();
  // The graph controls carried over from the entity page.
  await expect(page.getByLabel('Depth')).toHaveValue('2');

  // From the evidence to the file: file and lines.
  await page.getByRole('link', { name: /^src\/pricing\.ts:1$/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'src/pricing.ts' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Breadcrumb' })).toContainText('src/orders.ts');

  // Back restores each view; reload restores the one we are on.
  await page.goBack();
  await expect(page).toHaveURL(/id=find%3A/);
  await expect(page.getByLabel('Depth')).toHaveValue('2');
  await page.goBack();
  await expect(page.getByRole('heading', { level: 1, name: 'src/orders.ts' })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Depth')).toHaveValue('2');
  await expect(page.getByLabel('Blast radius')).toBeChecked();
});

/** The part of the Cytoscape instance the explorer leaves on `.graph` that these tests use. */
interface Collection<T> {
  map<R>(each: (item: T) => R): R[];
  some(test: (item: T) => boolean): boolean;
  first(): T;
}
interface GraphNode {
  id(): string;
  position(axis: 'x' | 'y'): number;
  emit(event: string): void;
}
interface Graph {
  nodes(selector?: string): Collection<GraphNode>;
}
type GraphHost = Element & { __cy?: Graph };

test('groups fold and expand from the URL, edges filter by kind and the layout survives a reload', async ({
  page,
}) => {
  const positions = () =>
    page.evaluate(() => {
      const cy = (document.querySelector('.graph') as GraphHost | null)?.__cy;
      return (
        cy
          ?.nodes()
          .map((n): [string, number, number] => [
            n.id(),
            Math.round(n.position('x')),
            Math.round(n.position('y')),
          ]) ?? []
      ).sort();
    });
  const hasBox = () =>
    page.waitForFunction(
      () =>
        (document.querySelector('.graph') as GraphHost | null)?.__cy
          ?.nodes()
          .some((n) => n.id().startsWith('open:')) === true,
    );

  await page.goto('/explore?id=file%3Asrc%2Forders.ts&depth=2&collapse=directory');
  await expect(page.getByText(/Grouped by directory/)).toBeVisible();
  await expect(page.locator('.graph canvas').first()).toBeVisible();
  const folded = await positions();
  expect(folded.some(([id]) => id.startsWith('group:dir:src'))).toBe(true);

  // Expanding a group puts its members in a box and the key in the URL; folding it takes it out.
  await page.evaluate(() => {
    const cy = (document.querySelector('.graph') as GraphHost | null)?.__cy;
    cy?.nodes('[group]').first().emit('tap');
  });
  await expect(page).toHaveURL(/open=%5B%22dir%3Asrc%22%5D/);
  await hasBox();
  const expanded = await positions();
  expect(expanded.length).toBeGreaterThan(folded.length);

  // The layout is a function of the view: a reload draws the same picture.
  await page.reload();
  await hasBox();
  expect(await positions()).toEqual(expanded);

  // Hiding an edge kind is held in the URL and survives a reload and going back.
  await page.getByLabel('static').uncheck();
  await expect(page).toHaveURL(/skip=%5B%22static%22%5D/);
  await page.reload();
  await expect(page.getByLabel('static')).not.toBeChecked();
  await page.goBack();
  await expect(page.getByLabel('static')).toBeChecked();
});
