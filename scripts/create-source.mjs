#!/usr/bin/env node
// Create an ingest source and print its API key ONCE. Usage:
//   DATABASE_URL=postgres://... node scripts/create-source.mjs <name> <type> [scopes] [rate_limit_per_min]
//   type: api | scraper | agent | sync | manual     scopes: comma list, default "write"
// Only a SHA-256 hash of the key is stored. Lose the key and you must create a new source.
import { createHash, randomBytes } from 'node:crypto';
import postgres from 'postgres';

const [name, type, scopesArg = 'write', rateArg = '120'] = process.argv.slice(2);
const url = process.env.DATABASE_URL;
const types = ['api', 'scraper', 'agent', 'sync', 'manual'];
if (!url || !name || !types.includes(type)) {
  console.error('Usage: DATABASE_URL=... node scripts/create-source.mjs <name> <api|scraper|agent|sync|manual> [scopes] [rate_limit_per_min]');
  process.exit(1);
}
const scopes = scopesArg.split(',').map((s) => s.trim()).filter(Boolean);
if (!scopes.every((s) => ['read', 'write'].includes(s))) {
  console.error('scopes must be a comma list of: read, write');
  process.exit(1);
}
const rate = Number(rateArg);
if (!Number.isInteger(rate) || rate <= 0) {
  console.error('rate_limit_per_min must be a positive integer');
  process.exit(1);
}

const key = 'goh_live_' + randomBytes(24).toString('base64url');
const hash = createHash('sha256').update(key).digest('hex');

const sql = postgres(url, { max: 1 });
try {
  const [row] = await sql`
    insert into sources (name, type, api_key_hash, scopes, rate_limit_per_min)
    values (${name}, ${type}, ${hash}, ${scopes}, ${rate})
    returning id`;
  console.log(`Created source "${name}" (${type}) id=${row.id}`);
  console.log('');
  console.log('API KEY (shown once, store it as a secret):');
  console.log(key);
} catch (err) {
  console.error(err.code === '23505' ? `A source named "${name}" already exists.` : `Failed: ${err.message}`);
  process.exitCode = 1;
} finally {
  await sql.end({ timeout: 5 });
}
