import fs from 'node:fs/promises'
import { pool, tx, q, one } from '../src/db.js'

await q('create table if not exists schema_migrations (name text primary key, applied_at timestamptz default now())')
await q('alter table schema_migrations enable row level security')
const dir = new URL('../migrations/', import.meta.url)
for (const name of (await fs.readdir(dir)).sort()) {
  if (await one('select 1 from schema_migrations where name=$1', [name])) continue
  const sql = await fs.readFile(new URL(name, dir), 'utf8')
  await tx(async (c) => { await c.query(sql); await c.query('insert into schema_migrations(name) values($1)', [name]) })
  console.log('applied', name)
}
await pool.end()
