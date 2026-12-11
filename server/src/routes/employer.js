import { Router } from 'express'
import { config } from '../config.js'
import { q, one } from '../db.js'
import { fail, parse } from '../lib/errors.js'
import * as v from '../lib/shared.js'
import { requireRole, limit } from '../lib/auth.js'
import { score, badge } from '../lib/matching.js'
import { hasContact } from '../lib/contact-filter.js'
import { signedUrl } from '../lib/storage.js'
import { MATCH_SQL, isUnlocked, eligible } from '../lib/core.js'
import { submitPayment, SUBMITTED, CONFIRMED } from './payments-shared.js'

const r = Router()
r.use(requireRole('employer'))
const company = (id) => one('select * from employer_profiles where user_id=$1', [id])
const ref = (applicationId) => `Applicant #${applicationId.slice(0, 6).toUpperCase()}`

async function checkJob(userId, body) {
  const d = parse(v.jobInput, body)
  const today = v.kenyaToday()
  const max = new Date(Date.parse(today) + 30 * 86400_000).toISOString().slice(0, 10)
  if (Number.isNaN(Date.parse(d.closesOn)) || d.closesOn < today || d.closesOn > max) fail(400, 'Please check the closing date.', { closesOn: 'Choose a date within the next 30 days.' })
  const me = await company(userId)
  const fields = {}
  for (const key of ['title', 'description', 'skills']) {
    if ([d[key]].flat().some((s) => hasContact(s, [me.company_name, me.contact_person]))) fields[key] = 'Remove phone numbers, emails, links, social handles and company or contact names.'
  }
  if (Object.keys(fields).length) fail(400, 'Contact details and company names cannot appear in a job post.', fields)
  return [d.title, d.description, d.skills, d.town, d.salary, d.jobType, d.minExperience, d.positions, d.closesOn]
}
const jobOut = (j) => ({ id: j.id, title: j.title, description: j.description, skills: j.skills, town: j.town, salary: j.salary, jobType: j.job_type, minExperience: j.min_experience, positions: j.positions, closesOn: j.closes_on, status: j.status, applicants: j.applicants })
async function ownJob(userId, id) {
  if (!v.uuid.safeParse(id).success) fail(404, 'This job was not found.')
  return (await one('select * from jobs where id=$1 and employer_id=$2', [id, userId])) || fail(404, 'This job was not found.')
}

r.get('/dashboard', async (req, res) => {
  const me = await company(req.user.id)
  const s = await one(`select (select count(*)::int from jobs where employer_id=$1) jobs,
    (select count(*)::int from applications a join jobs j on j.id=a.job_id where j.employer_id=$1) applicants,
    (select count(*)::int from unlocks u join applications a on a.id=u.application_id join jobs j on j.id=a.job_id where j.employer_id=$1 and u.revoked_at is null and u.expires_at > now()) unlocked`, [req.user.id])
  res.json({ success: true, name: me.company_name, approved: me.approved, stats: s })
})
r.get('/jobs', async (req, res) => {
  const rows = await q('select j.*, (select count(*)::int from applications a where a.job_id=j.id) applicants from jobs j where employer_id=$1 order by created_at desc', [req.user.id])
  res.json({ success: true, jobs: rows.map(jobOut) })
})
r.get('/jobs/:id', async (req, res) => res.json({ success: true, job: jobOut(await ownJob(req.user.id, req.params.id)) }))
r.post('/jobs', limit(30, 60), async (req, res) => {
  const values = await checkJob(req.user.id, req.body)
  const status = (await company(req.user.id)).approved ? 'OPEN' : 'PENDING_REVIEW'
  await q(`insert into jobs(title,description,skills,town,salary,job_type,min_experience,positions,closes_on,status,employer_id) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`, [...values, status, req.user.id])
  res.status(201).json({ success: true, message: status === 'OPEN' ? 'Your job is live.' : 'Your job was sent for review. It will appear once approved.' })
})
r.put('/jobs/:id', limit(30, 60), async (req, res) => {
  const job = await ownJob(req.user.id, req.params.id)
  if (job.status === 'HIDDEN' || job.status === 'CLOSED') fail(409, 'This job can no longer be edited.')
  // once applicants exist, the role they applied for cannot be swapped
  const hasApplicants = await one('select 1 from applications where job_id=$1', [job.id])
  const values = await checkJob(req.user.id, req.body)
  if (hasApplicants && (values[0] !== job.title || values[3] !== job.town || values[4] < job.salary)) fail(409, 'People have applied, so you cannot change the title or town, or lower the salary.')
  const status = (await company(req.user.id)).approved ? job.status : 'PENDING_REVIEW'
  await q(`update jobs set title=$1,description=$2,skills=$3,town=$4,salary=$5,job_type=$6,min_experience=$7,positions=$8,closes_on=$9,status=$10 where id=$11`, [...values, status, job.id])
  res.json({ success: true, message: 'Job saved.' })
})
export async function flagRefunds(jobId, client) {
  await q(`update payments p set needs_refund=true from applications a where a.id=p.application_id and a.job_id=$1 and p.status in ('PENDING','APPROVED') and not exists(select 1 from unlocks u where u.application_id=a.id)`, [jobId], client)
}
r.post('/jobs/:id/close', async (req, res) => {
  const job = await ownJob(req.user.id, req.params.id)
  await q("update jobs set status='CLOSED' where id=$1 and status<>'HIDDEN'", [job.id])
  await flagRefunds(job.id)
  res.json({ success: true, message: 'Job closed.' })
})

async function ownApplication(userId, id) {
  if (!v.uuid.safeParse(id).success) fail(404, 'This applicant was not found.')
  return (await one(`${MATCH_SQL} where a.id=$1 and j.employer_id=$2`, [id, userId])) || fail(404, 'This applicant was not found.')
}
const payInfo = (id) => one('select status, reject_reason "rejectReason" from payments where application_id=$1 order by created_at desc limit 1', [id])

// Locked shape: no name, contact, email, CV or user id.
async function lockedApplicant(m) {
  const p = await one('select skills, town, experience_years, education, expected_salary, cv_skills from employee_profiles where user_id=$1', [m.employee_id])
  const job = await one('select * from jobs where id=$1', [m.job_id])
  const n = score(p, job)
  return { applicationId: m.application_id, reference: ref(m.application_id), jobTitle: m.title, skills: p.skills.filter((s) => !hasContact(s)), town: p.town, experienceYears: p.experience_years, education: p.education,
    badge: badge(n), qualifies: n >= 50, unlocked: false, declined: m.rejected_by_employer, jobOpen: m.job_open, payment: await payInfo(m.application_id), rank: n }
}
r.get('/applicants', async (req, res) => {
  const rows = await q(`${MATCH_SQL} where j.employer_id=$1 order by a.created_at desc`, [req.user.id])
  const list = []
  for (const m of rows) {
    if (!eligible(m) || m.employee_status !== 'ACTIVE') continue
    const { rank, ...item } = await lockedApplicant(m)
    list.push({ ...item, unlocked: isUnlocked(m), expired: Boolean(m.unlock_expires) && !isUnlocked(m), rank })
  }
  res.json({ success: true, applicants: list.sort((a, b) => b.rank - a.rank).map(({ rank, ...x }) => x) })
})
r.get('/applicants/:id', async (req, res) => {
  const m = await ownApplication(req.user.id, req.params.id)
  if (!eligible(m) || m.employee_status !== 'ACTIVE') fail(404, 'This applicant was not found.')
  const { rank, ...item } = await lockedApplicant(m)
  res.json({ success: true, applicant: { ...item, unlocked: isUnlocked(m), expired: Boolean(m.unlock_expires) && !isUnlocked(m) } })
})
r.post('/applicants/:id/decline', async (req, res) => {
  const m = await ownApplication(req.user.id, req.params.id)
  if (m.unlock_expires || await one("select 1 from payments where application_id=$1 and status in ('PENDING','APPROVED')", [m.application_id])) fail(409, 'You cannot decline after paying.')
  await q('update applications set rejected_by_employer=true where id=$1', [m.application_id])
  res.json({ success: true, message: 'Applicant declined.' })
})
r.post('/applicants/:id/pay', limit(15, 60), async (req, res) => {
  const m = await ownApplication(req.user.id, req.params.id)
  const confirmed = await submitPayment(req.user.id, 'UNLOCK', m.application_id, config.employerFee, req.body, async (c) => {
    const now = await one(`${MATCH_SQL} where a.id=$1`, [m.application_id], c)
    if (!now.job_open) fail(409, 'This job is closed.')
    if (!eligible(now) || now.employee_status !== 'ACTIVE' || now.rejected_by_employer) fail(409, 'This applicant is not available.')
    if (await one("select 1 from payments where application_id=$1 and status='APPROVED'", [m.application_id], c) || now.unlock_expires) fail(409, 'This applicant is already paid for.')
  })
  res.status(201).json({ success: true, confirmed, message: confirmed ? CONFIRMED : SUBMITTED })
})

async function unlockedMatch(userId, id) {
  const m = await ownApplication(userId, id)
  if (!isUnlocked(m)) fail(403, 'This contact is locked.')
  return m
}
r.get('/unlocked', async (req, res) => {
  const rows = (await q(`${MATCH_SQL} where j.employer_id=$1 and un.id is not null order by un.created_at desc`, [req.user.id])).filter(isUnlocked)
  const contacts = []
  for (const m of rows) {
    const c = await one('select p.full_name name, p.phone, u.email, p.town, p.skills from employee_profiles p join users u on u.id=p.user_id where u.id=$1', [m.employee_id])
    contacts.push({ applicationId: m.application_id, jobTitle: m.title, expiresAt: m.unlock_expires, reportId: m.employee_id, contact: c })
  }
  res.json({ success: true, contacts })
})
r.get('/applicants/:id/cv', async (req, res) => {
  const m = await unlockedMatch(req.user.id, req.params.id)
  const cv = (await one('select path from cvs where user_id=$1', [m.employee_id])) || fail(404, 'No CV is available.')
  res.json({ success: true, url: await signedUrl(cv.path) })
})

r.get('/profile', async (req, res) => {
  const p = await company(req.user.id)
  res.json({ success: true, profile: { companyName: p.company_name, contactPerson: p.contact_person, phone: p.phone, town: p.town } })
})
r.put('/profile', async (req, res) => {
  const d = parse(v.employerProfile, req.body)
  const old = await company(req.user.id)
  // a new company name needs review again
  await q('update employer_profiles set company_name=$2,contact_person=$3,phone=$4,town=$5,approved=$6 where user_id=$1', [req.user.id, d.companyName, d.contactPerson, d.phone, d.town, old.approved && old.company_name === d.companyName])
  res.json({ success: true, message: 'Profile saved.' })
})
export default r
