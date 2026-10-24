interface Db {
  user: Record<string, (args?: unknown) => Promise<unknown>>;
  post: Record<string, (args?: unknown) => Promise<unknown>>;
  $queryRaw(sql: string): Promise<unknown>;
}

export class UsersService {
  constructor(private readonly db: Db) {}

  list() {
    return this.db.user.findMany();
  }

  async add() {
    await this.db.user.create({});
    await this.db.post.upsert({});
    return this.db.$queryRaw('select 1');
  }
}
