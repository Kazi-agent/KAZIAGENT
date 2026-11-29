import { Router } from 'express'
import bcrypt from 'bcryptjs'
import { z } from 'zod'
import { q, one, tx } from '../db.js'
import { fail, parse } from '../lib/errors.js'
import { requireRole, limit, clearRefresh } from '../lib/auth.js'
import { removeFile } from '../lib/storage.js'
import { MATCH_SQL, isUnlocked } from '../lib/core.js'
import { flagRefunds } from './employer.js'

const r = Router()
r.use(requireRole())
r.get('/notifications', async (req, res) => {
  res.json({ success: true, notifications: await q('select id, message, read_at "readAt", created_at "createdAt" from notifications where user_id=$1 order by id desc limit 30', [req.user.id]) })
})
r.post('/notifications/read', async (req, res) => { await q('update notifications set read_at=now() where user_id=$1 and read_at is null', [req.user.id]); res.json({ success: true }) })

r.post('/reports', limit(20, 60), async (req, res) => {
  const d = parse(z.object({ targetType: z.enum(['job', 'user', 'match']), targetId: z.uuid(), reason: z.string({ error: 'Tell us what happened.' }).trim().min(5, 'Tell us what happened.').max(1000) }), req.body)
  await q('insert into reports(reporter_id,target_type,target_id,reason) values($1,$2,$3,$4)', [req.user.id, d.targetType, d.targetId, d.reason])
  res.status(201).json({ success: true, message: 'Thank you. Our team will review your report.' })
})

r.get('/export', async (req, res) => {
  const id = req.user.id
  const data = {
    account: await one('select email, role, created_at from users where id=$1', [id]),
    profile: req.user.role === 'employee' ? await one('select * from employee_profiles where user_id=$1', [id]) : await one('select * from employer_profiles where user_id=$1', [id]),
    payments: await q('select purpose, amount, phone, mpesa_code, status, created_at from payments where user_id=$1', [id]),
    applications: await q('select job_id, created_at from applications where employee_id=$1', [id]),
    jobs: await q('select title, description, status, created_at from jobs where employer_id=$1', [id]),
    consents: await q('select policy_version, accepted_at from consents where user_id=$1', [id]),
  }
  if (req.user.role === 'employee') {
    // unlocked contacts belong to other people, so they are not exported
    data.unlockedMatches = (await q(`${MATCH_SQL} where a.employee_id=$1`, [id])).filter(isUnlocked).length
  }
  res.json({ success: true, data })
})

r.post('/delete', limit(10, 60), async (req, res) => {
  const { password } = parse(z.object({ password: z.string({ error: 'Enter your password.' }).min(1, 'Enter your password.') }), req.body)
  if (req.user.role === 'admin') fail(403, 'Admin accounts cannot be deleted here.')
  const u = await one('select password_hash from users where id=$1', [req.user.id])
  if (!(await bcrypt.compare(password, u.password_hash))) fail(400, 'That password is not correct.', { password: 'That password is not correct.' })
  const cv = await one('select path from cvs where user_id=$1', [req.user.id])
  // delete the file first: if this fails, nothing else changes and the user can retry
  if (cv) await removeFile(cv.path)
  await tx(async (c) => {
    const id = req.user.id
    for (const job of await q("update jobs set status='HIDDEN', title='Removed job', description='Removed by owner' where employer_id=$1 returning id", [id], c)) await flagRefunds(job.id, c)
    await q(`update payments p set needs_refund=true from applications a where a.id=p.application_id and a.employee_id=$1 and p.status in ('PENDING','APPROVED') and not exists(select 1 from unlocks u where u.application_id=a.id)`, [id], c)
    await q('update unlocks set revoked_at=now() where application_id in (select a.id from applications a join jobs j on j.id=a.job_id where a.employee_id=$1 or j.employer_id=$1)', [id], c)
    for (const t of ['cvs', 'employee_profiles', 'employer_profiles', 'notifications', 'apply_intents', 'otp_codes', 'sessions']) await q(`delete from ${t} where ${t === 'apply_intents' ? 'employee_id' : 'user_id'}=$1`, [id], c)
    await q('delete from email_queue where to_email=$1', [req.user.email], c)
    await q('delete from login_attempts where email=$1', [req.user.email], c)
    await q('delete from security_logs where email=$1', [req.user.email], c)
    // payment records stay for bookkeeping; the account itself is anonymised
    await q("update users set status='DELETED', email='deleted-'||id||'@invalid', password_hash='-' where id=$1", [id], c)
  })
  clearRefresh(res)
  res.json({ success: true, message: 'Your account has been deleted.' })
})
export default r
