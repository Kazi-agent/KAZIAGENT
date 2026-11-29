import crypto from 'node:crypto'
import { Router } from 'express'
import bcrypt from 'bcryptjs'
import multer from 'multer'
import { z } from 'zod'
import { config } from '../config.js'
import { q, one, tx } from '../db.js'
import { fail, parse } from '../lib/errors.js'
import * as v from '../lib/shared.js'
import * as auth from '../lib/auth.js'
import { inspectCv, skillsFromText, MAX_CV } from '../lib/cv.js'
import { saveFile, removeFile } from '../lib/storage.js'
import { queueMail, flushQueue } from '../lib/mailer.js'
import { hasContact } from '../lib/contact-filter.js'

const r = Router()
export const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_CV, files: 1, fields: 20, fieldSize: 5000 } }).single('cv')
const code = z.string({ error: 'Enter the 6-digit code.' }).regex(/^\d{6}$/, 'Enter the 6-digit code.')
const taken = () => fail(409, 'This email is already registered. Please log in.', { email: 'This email is already registered.' })

export function checkProfileText(data) {
  if (data.skills.some((s) => hasContact(s, [data.fullName]))) fail(400, 'Please remove names and contact details from your skills.', { skills: 'Remove names and contact details.' })
}

async function createUser(client, role, data, hash) {
  const user = await one('insert into users(role,email,password_hash) values($1,$2,$3) on conflict (email) do nothing returning id,email', [role, data.email, hash], client)
  if (!user) taken()
  await q('insert into consents(user_id,policy_version) values($1,$2)', [user.id, config.policyVersion], client)
  return user
}
async function afterRegister(res, user) {
  // the account is saved even if the email fails; the user can resend from the next page
  await auth.sendOtp(user, 'VERIFY', { strict: false })
  res.status(201).json({ success: true, challenge: auth.challengeFor(user.id, 'VERIFY') })
}

r.post('/register/employee', auth.limit(10, 60), upload, async (req, res) => {
  const d = parse(v.employeeRegister, req.body)
  checkProfileText(d)
  const cv = await inspectCv(req.file)
  if (await one('select 1 from users where email=$1', [d.email])) taken()
  const hash = await bcrypt.hash(d.password, 12)
  const path = await saveFile(req.file.buffer, cv.ext, cv.mime)
  let user
  try {
    user = await tx(async (c) => {
      const u = await createUser(c, 'employee', d, hash)
      await q(`insert into employee_profiles(user_id,full_name,phone,town,expected_salary,skills,experience_years,education,job_type,cv_skills) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [u.id, d.fullName, d.phone, d.town, d.expectedSalary, d.skills, d.experienceYears, d.education, d.jobType, skillsFromText(cv.text)], c)
      await q('insert into cvs(user_id,path,ext,size) values($1,$2,$3,$4)', [u.id, path, cv.ext, req.file.size], c)
      return u
    })
  } catch (e) {
    await removeFile(path).catch((x) => console.error('orphan CV cleanup failed', path, x.message))
    throw e
  }
  await afterRegister(res, user)
})

r.post('/register/employer', auth.limit(10, 60), async (req, res) => {
  const d = parse(v.employerRegister, req.body)
  const hash = await bcrypt.hash(d.password, 12)
  const user = await tx(async (c) => {
    const u = await createUser(c, 'employer', d, hash)
    await q('insert into employer_profiles(user_id,company_name,contact_person,phone,town) values($1,$2,$3,$4,$5)', [u.id, d.companyName, d.contactPerson, d.phone, d.town], c)
    return u
  })
  await afterRegister(res, user)
})

const HOURS = 6
const lockedFail = (until) => fail(423, 'Too many attempts. Please come back in 6 hours.', undefined, { lockedUntil: until })
async function lockOf(email) {
  return (await one('select locked_until from login_attempts where email=$1 and locked_until > now()', [email]))?.locked_until
}

const dummyHash = bcrypt.hashSync(crypto.randomBytes(16).toString('hex'), 12)
r.post('/login', auth.limit(30), async (req, res) => {
  const d = parse(z.object({ email: v.email, password: z.string({ error: 'Enter your password.' }).min(1, 'Enter your password.').max(200) }), req.body)
  const result = await tx(async (c) => {
    await q('insert into login_attempts(email) values($1) on conflict do nothing', [d.email], c)
    // row lock: parallel guesses are checked one at a time
    const a = await one('select * from login_attempts where email=$1 for update', [d.email], c)
    if (a.locked_until && a.locked_until > new Date()) return { locked: a.locked_until }
    const user = await one("select * from users where email=$1 and status<>'DELETED'", [d.email], c)
    const ok = await bcrypt.compare(d.password, user?.password_hash || dummyHash)
    if (ok && user) {
      await q('update login_attempts set failed_count=0, locked_until=null where email=$1', [d.email], c)
      return { user }
    }
    const count = (a.locked_until ? 0 : a.failed_count) + 1
    if (count >= 3) {
      const row = await one(`update login_attempts set failed_count=0, locked_until=now() + interval '${HOURS} hours' where email=$1 returning locked_until`, [d.email], c)
      if (user) await queueMail(c, user.email, 'Your KaziAgent account is locked', 'There were 3 wrong password tries. Your account is locked for 6 hours. If this was not you, contact support.', `lock:${user.id}:${row.locked_until.getTime()}`)
      return { locked: row.locked_until, fresh: true }
    }
    await q('update login_attempts set failed_count=$2, locked_until=null where email=$1', [d.email, count], c)
    return { left: 3 - count }
  })
  if (result.locked) {
    if (result.fresh) { await auth.secLog('ACCOUNT_LOCKED', d.email, req.ip); flushQueue() }
    lockedFail(result.locked)
  }
  if (!result.user) {
    await auth.secLog('WRONG_PASSWORD', d.email, req.ip)
    fail(401, `Wrong password. You have ${result.left} ${result.left === 1 ? 'try' : 'tries'} left.`)
  }
  if (result.user.status !== 'ACTIVE') fail(403, 'This account is suspended. Please contact support.')
  const purpose = result.user.email_verified ? 'LOGIN' : 'VERIFY'
  await auth.sendOtp(result.user, purpose, { strict: false })
  res.json({ success: true, challenge: auth.challengeFor(result.user.id, purpose), purpose })
})

r.post('/otp/resend', auth.limit(20), async (req, res) => {
  const { uid, p } = auth.readChallenge(req.body?.challenge)
  const user = await one("select id,email from users where id=$1 and status='ACTIVE'", [uid])
  if (user && p !== 'RESET') await auth.sendOtp(user, p)
  if (user && p === 'RESET' && !(await lockOf(user.email))) auth.sendOtp(user, p, { strict: false }).catch((e) => console.error(e.message))
  res.json({ success: true, message: 'If the account exists, a new code is on its way.' })
})

r.post('/otp/verify', auth.limit(30), async (req, res) => {
  const { uid, p } = auth.readChallenge(req.body?.challenge)
  const d = parse(z.object({ code }), req.body)
  if (p === 'RESET') fail(400, 'That code is wrong or has expired.')
  const user = await one("select id,email,role from users where id=$1 and status='ACTIVE'", [uid])
  if (!user) fail(400, 'That code is wrong or has expired.')
  const locked = await lockOf(user.email)
  if (locked) lockedFail(locked)
  await auth.useOtp(user.id, p, d.code)
  if (p === 'VERIFY') await q('update users set email_verified=true where id=$1', [user.id])
  const token = await auth.startSession(res, user)
  res.json({ success: true, token, user })
})

r.post('/forgot', auth.limit(10, 60), async (req, res) => {
  const d = parse(z.object({ email: v.email }), req.body)
  const locked = await lockOf(d.email)
  if (locked) lockedFail(locked)
  const user = await one("select id,email from users where email=$1 and status='ACTIVE'", [d.email])
  // not awaited, so known and unknown emails answer the same way
  if (user) auth.sendOtp(user, 'RESET', { strict: false }).catch((e) => console.error(e.message))
  res.json({ success: true, challenge: auth.challengeFor(user?.id || crypto.randomUUID(), 'RESET'), message: 'If that email has an account, we sent a code.' })
})

r.post('/reset', auth.limit(20), async (req, res) => {
  const { uid, p } = auth.readChallenge(req.body?.challenge)
  const d = parse(z.object({ code, password: v.password }), req.body)
  if (p !== 'RESET') fail(400, 'That code is wrong or has expired.')
  const user = await one("select id,email from users where id=$1 and status='ACTIVE'", [uid])
  if (!user) fail(400, 'That code is wrong or has expired.')
  const locked = await lockOf(user.email)
  if (locked) lockedFail(locked)
  await auth.useOtp(user.id, 'RESET', d.code)
  await q('update users set password_hash=$2, email_verified=true where id=$1', [user.id, await bcrypt.hash(d.password, 12)])
  await q('update sessions set revoked_at=now() where user_id=$1 and revoked_at is null', [user.id])
  await q('delete from login_attempts where email=$1', [user.email])
  await auth.secLog('PASSWORD_RESET', user.email, req.ip)
  res.json({ success: true, message: 'Password changed. Please log in.' })
})

r.post('/refresh', async (req, res) => {
  const [sid, secret] = String(req.cookies.kz_refresh || '').split('.')
  const out = () => { auth.clearRefresh(res); res.json({ success: true, user: null }) }
  if (!v.uuid.safeParse(sid).success || !secret) return out()
  const next = crypto.randomBytes(32).toString('base64url')
  // rotate only if the old secret still matches
  const s = await one(`update sessions set token_hash=$3 where id=$1 and token_hash=$2 and revoked_at is null and expires_at > now() returning user_id, expires_at`, [sid, auth.hmac(secret), auth.hmac(next)])
  if (!s) return out()
  const user = await one("select id,email,role from users where id=$1 and status='ACTIVE'", [s.user_id])
  if (!user) return out()
  auth.setRefresh(res, sid, next, s.expires_at)
  res.json({ success: true, user, token: auth.accessToken(user, sid) })
})

r.post('/logout', async (req, res) => {
  const [sid, secret] = String(req.cookies.kz_refresh || '').split('.')
  if (v.uuid.safeParse(sid).success) await q('update sessions set revoked_at=now() where id=$1 and token_hash=$2', [sid, auth.hmac(secret || '')])
  auth.clearRefresh(res)
  res.json({ success: true })
})
export default r
