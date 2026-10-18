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
