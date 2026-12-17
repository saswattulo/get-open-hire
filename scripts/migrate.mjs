#!/usr/bin/env node
// Apply db/migrations/*.sql in order, once each. Usage:
//   DATABASE_URL=postgres://... node scripts/migrate.mjs
// Records applied files in schema_migrations. Never edits or re-runs an applied file.
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import postgres from 'postgres';

const url = process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL is not set.');
  process.exit(1);
}

const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'db', 'migrations');
const files = (await readdir(dir)).filter((f) => /^\d{4}_.+\.sql$/.test(f)).sort();

const sql = postgres(url, { max: 1, onnotice: () => {} });
try {
  await sql`create table if not exists schema_migrations (
    filename text primary key,
    applied_at timestamptz not null default now()
  )`;
  const done = new Set((await sql`select filename from schema_migrations`).map((r) => r.filename));
  let applied = 0;
  for (const f of files) {
    if (done.has(f)) {
      console.log(`skip   ${f}`);
      continue;
    }
    const text = await readFile(join(dir, f), 'utf8');
    await sql.begin(async (tx) => {
      await tx.unsafe(text);
      await tx`insert into schema_migrations (filename) values (${f})`;
    });
    console.log(`apply  ${f}`);
    applied++;
  }
  console.log(applied ? `Done. Applied ${applied} migration(s).` : 'Up to date.');
} catch (err) {
  console.error('Migration failed:', err.message);
  process.exitCode = 1;
} finally {
  await sql.end({ timeout: 5 });
}
