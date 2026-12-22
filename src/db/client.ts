/**
 * The database: any PostgreSQL named by DATABASE_URL (Supabase included), or PGlite, PostgreSQL inside this
 * process, where none is named. PGlite keeps its files in .data, or only in memory with PGLITE_DIR=memory.
 */
import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

export type Param = string | number | boolean | null;
export interface Queryable {
  query<T = Record<string, unknown>>(sql: string, params?: Param[]): Promise<T[]>;
}
export interface Database extends Queryable {
  transaction<T>(run: (tx: Queryable) => Promise<T>): Promise<T>;
  /** Several statements without parameters. */
  exec(sql: string): Promise<void>;
  close(): Promise<void>;
}

export async function openPglite(dir?: string): Promise<Database> {
  const { PGlite } = await import("@electric-sql/pglite");
  if (dir) mkdirSync(path.dirname(dir), { recursive: true });
  const db = await PGlite.create(dir);
  const wrap = (c: { query: typeof db.query }): Queryable => ({
    query: async <T>(sql: string, params: Param[] = []) => (await c.query<T>(sql, params)).rows,
  });
  return {
    ...wrap(db),
    transaction: (run) => db.transaction((tx) => run(wrap(tx as never))) as never,
    exec: async (sql) => void (await db.exec(sql)),
    close: () => db.close(),
  };
}

export async function openPostgres(url: string): Promise<Database> {
  const { default: postgres } = await import("postgres");
  // prepare: false lets it work behind a transaction pooler such as Supabase's.
  const sql = postgres(url, { max: 5, prepare: false });
  const wrap = (c: { unsafe: typeof sql.unsafe }): Queryable => ({
    query: async <T>(text: string, params: Param[] = []) => [...(await c.unsafe(text, params))] as T[],
  });
  return {
    ...wrap(sql),
    transaction: (run) => sql.begin((tx) => run(wrap(tx as never))) as never,
    exec: async (text) => void (await sql.unsafe(text).simple()),
    close: () => sql.end(),
  };
}

const MIGRATIONS = path.join(process.cwd(), "supabase", "migrations");

export async function migrate(db: Database): Promise<string[]> {
  await db.exec(`create table if not exists erp_migrations (name text primary key, applied_at timestamptz not null default now());
                 alter table erp_migrations enable row level security;`);
  const done = new Set((await db.query<{ name: string }>("select name from erp_migrations")).map((r) => r.name));
  const applied: string[] = [];
  for (const name of readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql")).sort()) {
    if (done.has(name)) continue;
    // Statements sent together are one transaction: a migration that fails leaves nothing behind.
    await db.exec(`${readFileSync(path.join(MIGRATIONS, name), "utf8")}\ninsert into erp_migrations (name) values ('${name}');`);
    applied.push(name);
  }
  return applied;
}

const globals = globalThis as unknown as { erpDatabase?: Promise<Database> };

/** The database of the app. PGlite is migrated on first use; a public demo starts with the sample group as its ERP sends it. */
export function database(): Promise<Database> {
  globals.erpDatabase ??= (async () => {
    if (process.env.DATABASE_URL) return openPostgres(process.env.DATABASE_URL);
    const memory = process.env.PGLITE_DIR === "memory" || Boolean(process.env.VERCEL);
    const db = await openPglite(memory ? undefined : path.resolve(/* turbopackIgnore: true */ process.env.PGLITE_DIR ?? ".data/erp"));
    await migrate(db);
    if (process.env.DEMO_READONLY === "1" || process.env.VERCEL) await (await import("./sample-erp.ts")).seedErp(db);
    return db;
  })().catch((e) => {
    globals.erpDatabase = undefined;
    throw e;
  });
  return globals.erpDatabase;
}
