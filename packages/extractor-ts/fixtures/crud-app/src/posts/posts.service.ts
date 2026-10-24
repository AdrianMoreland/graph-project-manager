declare const db: Record<string, Record<string, (args?: unknown) => Promise<unknown>>>;
const user = { create: () => 1 };

export async function purge() {
  await db['x'];
  await tx.post.deleteMany();
  user.create();
  return tx.user.findFirst();
}
declare const tx: { post: { deleteMany(): Promise<void> }; user: { findFirst(): Promise<unknown> } };
