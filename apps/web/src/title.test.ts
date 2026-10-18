import { describe, expect, it } from 'vitest';
import { APP_NAME, pageTitle } from './title.js';

describe('pageTitle', () => {
  it('returns the app name alone by default', () => {
    expect(pageTitle()).toBe(APP_NAME);
  });

  it('prefixes a section name', () => {
    expect(pageTitle('Roadmap')).toBe(`Roadmap · ${APP_NAME}`);
  });
});
