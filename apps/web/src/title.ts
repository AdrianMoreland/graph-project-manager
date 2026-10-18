export const APP_NAME = 'Graph Project Manager';

export function pageTitle(section?: string): string {
  return section ? `${section} · ${APP_NAME}` : APP_NAME;
}
