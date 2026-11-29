import crypto from 'node:crypto'
import jwt from 'jsonwebtoken'
import rateLimit from 'express-rate-limit'
import { config } from '../config.js'
import { one, q } from '../db.js'
import { fail } from './errors.js'
import { sendMail } from './mailer.js'

export const hmac = (v) => crypto.createHmac('sha256', config.jwtSecret).update(v).digest('hex')
export const same = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b))
export const secLog = (event, email, ip) => q('insert into security_logs(event,email,ip) values($1,$2,$3)', [event, email, ip])

export const limit = (max, minutes = 15) => rateLimit({
  windowMs: minutes * 60_000, limit: max, standardHeaders: true, legacyHeaders: false,
  skip: () => config.isTest,
  handler: (_req, res) => res.status(429).json({ success: false, message: 'Too many requests. Please wait a few minutes.' }),
})

export const challengeFor = (userId, purpose) => jwt.sign({ uid: userId, p: purpose, use: 'otp' }, config.jwtSecret, { expiresIn: '1h' })
export function readChallenge(token) {
  try { const d = jwt.verify(token, config.jwtSecret); if (d.use === 'otp') return d } catch { /* handled below */ }
  fail(400, 'This page has expired. Please start again.', undefined, { restart: true })
}

// Creates and emails a code. `strict` reports limits to the caller; otherwise they are silent.
export async function sendOtp(user, purpose, { strict = true } = {}) {
  const recent = await one(`select count(*)::int n, max(created_at) last from otp_codes where user_id=$1 and created_at > now() - interval '1 hour'`, [user.id])
  const wait = recent.last ? 60 - Math.floor((Date.now() - new Date(recent.last)) / 1000) : 0
  if (wait > 0) { if (strict) fail(429, `Please wait ${wait} seconds before asking for a new code.`); return }
  if (recent.n >= 5) { if (strict) fail(429, 'Too many codes requested. Please try again in an hour.'); return }
  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0')
  await q('update otp_codes set used_at=now() where user_id=$1 and purpose=$2 and used_at is null', [user.id, purpose])
  const row = await one(`insert into otp_codes(user_id,purpose,code_hash,expires_at) values($1,$2,$3, now() + interval '10 minutes') returning id`, [user.id, purpose, hmac(`${user.id}:${purpose}:${code}`)])
  const send = sendMail(user.email, 'Your KaziAgent code', `Your code is ${code}. It expires in 10 minutes. If you did not ask for it, ignore this email.`)
    .catch(async (e) => { console.error('otp email failed:', e.message); await q('delete from otp_codes where id=$1', [row.id]); if (strict) fail(503, 'We could not send your code. Please try again later.') })
  if (strict) await send
}

export async function useOtp(userId, purpose, code) {
  const bad = () => fail(400, 'That code is wrong or has expired.')
  // counting the attempt first makes parallel guessing safe
  const row = await one(`update otp_codes set attempts=attempts+1 where id=(select id from otp_codes where user_id=$1 and purpose=$2 and used_at is null and expires_at > now() order by id desc limit 1) and attempts < 5 returning *`, [userId, purpose])
  if (!row || !same(row.code_hash, hmac(`${userId}:${purpose}:${code}`))) bad()
  if (!(await one('update otp_codes set used_at=now() where id=$1 and used_at is null returning id', [row.id]))) bad()
}

const cookieOptions = { httpOnly: true, secure: config.isProd, sameSite: 'strict', path: '/api/auth' }
const REFRESH_DAYS = 14
export const accessToken = (user, sid) => jwt.sign({ uid: user.id, sid, use: 'access' }, config.jwtSecret, { expiresIn: '15m' })
export async function startSession(res, user) {
  const secret = crypto.randomBytes(32).toString('base64url')
  const s = await one(`insert into sessions(user_id,token_hash,expires_at) values($1,$2, now() + interval '${REFRESH_DAYS} days') returning id`, [user.id, hmac(secret)])
  res.cookie('kz_refresh', `${s.id}.${secret}`, { ...cookieOptions, maxAge: REFRESH_DAYS * 86400_000 })
  return accessToken(user, s.id)
}
export function setRefresh(res, sid, secret, expires) { res.cookie('kz_refresh', `${sid}.${secret}`, { ...cookieOptions, expires }) }
export const clearRefresh = (res) => res.clearCookie('kz_refresh', cookieOptions)

export const requireRole = (...roles) => async (req, _res, next) => {
  const expired = () => fail(401, 'Please log in again.')
  let d
  try { d = jwt.verify((req.headers.authorization || '').replace('Bearer ', ''), config.jwtSecret) } catch { expired() }
  if (d.use !== 'access') expired()
  const user = await one(`select u.id,u.email,u.role from users u join sessions s on s.user_id=u.id where u.id=$1 and s.id=$2 and s.revoked_at is null and s.expires_at > now() and u.status='ACTIVE'`, [d.uid, d.sid])
  if (!user) expired()
  if (roles.length && !roles.includes(user.role)) fail(403, 'You do not have access to this page.')
  req.user = user
  next()
}
