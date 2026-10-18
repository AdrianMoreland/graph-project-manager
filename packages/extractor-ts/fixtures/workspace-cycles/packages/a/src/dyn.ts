export async function load(name: string) {
  const known = await import('./helper');
  const unknown = await import(name);
  const legacy = require('./types');
  return [known, unknown, legacy];
}
