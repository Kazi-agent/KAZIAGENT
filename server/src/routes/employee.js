import { Router } from 'express'
import { config } from '../config.js'
import { q, one, tx } from '../db.js'
import { fail, parse } from '../lib/errors.js'
import * as v from '../lib/shared.js'
import { requireRole, limit } from '../lib/auth.js'
import { score, badge } from '../lib/matching.js'
import { inspectCv, skillsFromText } from '../lib/cv.js'
import { saveFile, removeFile } from '../lib/storage.js'
import { accessStatus, createApplication, MATCH_SQL, isUnlocked } from '../lib/core.js'
import { upload, checkProfileText } from './auth.js'
import { submitPayment, SUBMITTED, CONFIRMED } from './payments-shared.js'

const r = Router()
r.use(requireRole('employee'))
const profileOf = (id) => one('select * from employee_profiles where user_id=$1', [id])
const jobCard = (j, p) => ({ id: j.id, title: j.title, town: j.town, salary: j.salary, jobType: j.job_type, badge: badge(score(p, j)) })
const openJobs = () => q(`select j.* from jobs j join users u on u.id=j.employer_id where ${v.OPEN_SQL} and u.status='ACTIVE' order by j.created_at desc limit 500`)
const latestSubPayment = (id) => one("select status, reject_reason \"rejectReason\" from payments where user_id=$1 and purpose='SUBSCRIPTION' order by created_at desc limit 1", [id])

r.get('/dashboard', async (req, res) => {
  const p = await profileOf(req.user.id)
  const done = [p.full_name, p.phone, p.town, p.expected_salary, p.skills.length, p.education, p.job_type, await one('select 1 from cvs where user_id=$1', [req.user.id])]
  const jobs = (await openJobs()).map((j) => ({ job: j, n: score(p, j) })).filter((x) => x.n >= 50).sort((a, b) => b.n - a.n).slice(0, 30)
  res.json({ success: true, name: p.full_name, completeness: Math.round(100 * done.filter((x) => x !== null && x !== '' && x !== 0).length / done.length),
    access: await accessStatus(req.user.id), payment: await latestSubPayment(req.user.id), jobs: jobs.map((x) => jobCard(x.job, p)) })
})

r.get('/jobs', async (req, res) => {
  const p = await profileOf(req.user.id)
  const find = String(req.query.search || '').toLowerCase().slice(0, 80)
  const all = (await openJobs()).filter((j) => !find || `${j.title} ${j.town} ${j.skills.join(' ')}`.toLowerCase().includes(find))
  const page = Math.max(parseInt(req.query.page) || 1, 1)
  res.json({ success: true, jobs: all.slice((page - 1) * 12, page * 12).map((j) => jobCard(j, p)), hasMore: all.length > page * 12, page })
})

async function findJob(id) {
  if (!v.uuid.safeParse(id).success) fail(404, 'This job was not found.')
  return (await one(`select j.*, (${v.OPEN_SQL} and u.status='ACTIVE') is_open from jobs j join users u on u.id=j.employer_id where j.id=$1`, [id])) || fail(404, 'This job was not found.')
}

r.get('/jobs/:id', async (req, res) => {
  const j = await findJob(req.params.id)
  const app = await one('select id from applications where employee_id=$1 and job_id=$2', [req.user.id, j.id])
  if (j.status === 'HIDDEN' || (!j.is_open && !app)) fail(404, 'This job is no longer available.')
  const m = app && await one(`${MATCH_SQL} where a.id=$1`, [app.id])
  const intent = await one('select 1 from apply_intents where employee_id=$1 and job_id=$2', [req.user.id, j.id])
  res.json({ success: true, job: { ...jobCard(j, await profileOf(req.user.id)), description: j.description, requirements: j.skills, minExperience: j.min_experience, positions: j.positions, closesOn: j.closes_on, open: j.is_open },
    applied: Boolean(app), saved: Boolean(intent), applicationId: app?.id || null, unlocked: m ? isUnlocked(m) : false,
    access: await accessStatus(req.user.id), payment: await latestSubPayment(req.user.id) })
})

r.post('/jobs/:id/apply', async (req, res) => {
  const j = await findJob(req.params.id)
  if (!j.is_open) fail(409, 'This job is closed.')
  const result = await tx(async (c) => {
    await q('select pg_advisory_xact_lock(hashtext($1))', [req.user.id], c)
    if (await one('select 1 from applications where employee_id=$1 and job_id=$2', [req.user.id, j.id], c)) return 'APPLIED'
    if (!config.employeeFeeEnabled) { await createApplication(c, req.user.id, j.id, null); return 'APPLIED' }
    const sub = await one('select payment_id from subscriptions where user_id=$1 and revoked_at is null and ends_at > now() order by ends_at desc limit 1', [req.user.id], c)
    if (sub) { await createApplication(c, req.user.id, j.id, sub.payment_id); return 'APPLIED' }
    await q('insert into apply_intents(employee_id,job_id) values($1,$2) on conflict do nothing', [req.user.id, j.id], c)
    return (await accessStatus(req.user.id, c)).status === 'PENDING' ? 'WAITING' : 'PAY'
  })
  res.json({ success: true, result })
})

r.get('/payment', async (req, res) => res.json({ success: true, access: await accessStatus(req.user.id), payment: await latestSubPayment(req.user.id) }))
r.post('/payment', limit(15, 60), async (req, res) => {
  if (!config.employeeFeeEnabled) fail(409, 'No payment is needed.')
  const confirmed = await submitPayment(req.user.id, 'SUBSCRIPTION', null, config.employeeFee, req.body, async (c) => {
    if ((await accessStatus(req.user.id, c)).status === 'ACTIVE') fail(409, 'Your access is already active.')
  })
  res.status(201).json({ success: true, confirmed, message: confirmed ? CONFIRMED : SUBMITTED })
})

// applications, with employer contact only for live unlocks
r.get('/matches', async (req, res) => {
  const rows = await q(`${MATCH_SQL} where a.employee_id=$1 order by a.created_at desc`, [req.user.id])
  const matches = []
  for (const m of rows) {
    const item = { id: m.application_id, jobId: m.job_id, title: m.title, location: m.job_town, unlocked: isUnlocked(m), expired: Boolean(m.unlock_expires) && !isUnlocked(m), closed: !m.job_open }
    if (item.unlocked) {
      const c = await one('select p.company_name name, p.phone, u.email from employer_profiles p join users u on u.id=p.user_id where u.id=$1', [m.employer_id])
      item.contact = c; item.reportId = m.employer_id
    }
    matches.push(item)
  }
  res.json({ success: true, matches })
})

r.get('/profile', async (req, res) => {
  const p = await profileOf(req.user.id)
  res.json({ success: true, profile: { fullName: p.full_name, phone: p.phone, town: p.town, expectedSalary: p.expected_salary, skills: p.skills, experienceYears: p.experience_years, education: p.education, jobType: p.job_type } })
})
r.put('/profile', limit(30, 60), upload, async (req, res) => {
  const d = parse(v.employeeProfile, req.body)
  checkProfileText(d)
  const cv = req.file ? await inspectCv(req.file) : null
  const path = cv && await saveFile(req.file.buffer, cv.ext, cv.mime)
  let old
  try {
    await tx(async (c) => {
      await q(`update employee_profiles set full_name=$2,phone=$3,town=$4,expected_salary=$5,skills=$6,experience_years=$7,education=$8,job_type=$9,updated_at=now() where user_id=$1`,
        [req.user.id, d.fullName, d.phone, d.town, d.expectedSalary, d.skills, d.experienceYears, d.education, d.jobType], c)
      if (cv) {
        old = (await one('select path from cvs where user_id=$1 for update', [req.user.id], c))?.path
        await q(`insert into cvs(user_id,path,ext,size) values($1,$2,$3,$4) on conflict (user_id) do update set path=$2, ext=$3, size=$4, created_at=now()`, [req.user.id, path, cv.ext, req.file.size], c)
        await q('update employee_profiles set cv_skills=$2 where user_id=$1', [req.user.id, skillsFromText(cv.text)], c)
      }
    })
  } catch (e) { if (path) await removeFile(path).catch(() => {}); throw e }
  if (old) await removeFile(old).catch((e) => console.error('old CV cleanup failed', old, e.message))
  res.json({ success: true, message: 'Profile saved.' })
})
export default r
