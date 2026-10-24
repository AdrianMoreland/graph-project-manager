declare const db: { user: { count(): Promise<number> } };

export const total = () => db.user.count();
