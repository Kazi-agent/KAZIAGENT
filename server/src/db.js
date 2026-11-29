import pg from 'pg'
import { config } from './config.js'

pg.types.setTypeParser(1082, (v) => v) // keep DATE as YYYY-MM-DD

export const pool = new pg.Pool({
  connectionString: config.databaseUrl,
  ssl: config.databaseSsl ? { rejectUnauthorized: true, ...(config.databaseCa && { ca: config.databaseCa.replace(/\\n/g, '\n') }) } : false,
  max: 10,
})
pool.on('error', (e) => console.error('db pool error', e.message))

export const q = async (text, params, client = pool) => (await client.query(text, params)).rows
export const one = async (text, params, client = pool) => (await q(text, params, client))[0] || null
export async function tx(fn) {
  const client = await pool.connect()
  try {
    await client.query('begin')
    const result = await fn(client)
    await client.query('commit')
    return result
  } catch (e) {
    await client.query('rollback')
    throw e
  } finally { client.release() }
}
