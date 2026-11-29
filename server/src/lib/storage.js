import fs from 'node:fs/promises'
import path from 'node:path'
import crypto from 'node:crypto'
import jwt from 'jsonwebtoken'
import { config } from '../config.js'

export const localDir = path.resolve(process.env.LOCAL_STORAGE_DIR || 'uploads')
const base = () => `${config.supabaseUrl}/storage/v1`
// New secret keys (sb_secret_...) are not JWTs: they go in `apikey` only. Legacy service_role keys also need Bearer.
export function authHeaders(key) {
  return key.startsWith('eyJ') ? { apikey: key, Authorization: `Bearer ${key}` } : { apikey: key }
}
const headers = (extra) => ({ ...authHeaders(config.supabaseKey), ...extra })
async function call(url, options) {
  const res = await fetch(url, { ...options, signal: AbortSignal.timeout(20_000) })
  if (!res.ok) throw new Error(`storage ${res.status}: ${(await res.text()).slice(0, 200)}`)
  return res
}

export async function saveFile(buffer, ext, mime) {
  const name = `${crypto.randomUUID()}.${ext}`
  if (config.storage === 'supabase') await call(`${base()}/object/${config.bucket}/${name}`, { method: 'POST', headers: headers({ 'Content-Type': mime }), body: buffer })
  else { await fs.mkdir(localDir, { recursive: true }); await fs.writeFile(path.join(localDir, name), buffer) }
  return name
}
export async function removeFile(name) {
  if (config.storage === 'supabase') await call(`${base()}/object/${config.bucket}/${name}`, { method: 'DELETE', headers: headers() })
  else await fs.rm(path.join(localDir, name), { force: true })
}
// A link that stops working after 60 seconds.
export async function signedUrl(name) {
  if (config.storage === 'supabase') {
    const res = await call(`${base()}/object/sign/${config.bucket}/${name}`, { method: 'POST', headers: headers({ 'Content-Type': 'application/json' }), body: JSON.stringify({ expiresIn: 60 }) })
    return `${base()}${(await res.json()).signedURL}&download=cv.${name.split('.').pop()}`
  }
  return `/api/files?t=${jwt.sign({ f: name, use: 'file' }, config.jwtSecret, { expiresIn: 60 })}`
}
