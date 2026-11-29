import path from 'node:path'
import { Router } from 'express'
import jwt from 'jsonwebtoken'
import { config } from '../config.js'
import { q } from '../db.js'
import { fail } from '../lib/errors.js'
import { localDir } from '../lib/storage.js'
import { COUNTIES, JOB_TYPES, EDUCATION, OPEN_SQL } from '../lib/shared.js'

const r = Router()
r.get('/health', (_req, res) => res.json({ success: true }))
r.get('/meta', (_req, res) => res.json({ success: true, counties: COUNTIES, jobTypes: JOB_TYPES, education: EDUCATION, till: config.till, businessName: config.businessName, employeeFee: config.employeeFee, employerFee: config.employerFee, employeeDays: config.employeeDays, unlockDays: config.unlockDays, employeeFeeEnabled: config.employeeFeeEnabled }))

// Only these four fields (plus an id for the sign-up redirect) are ever public.
r.get('/jobs', async (req, res) => {
  const str = (x) => String(x || '').trim().slice(0, 80)
  const like = (x) => x ? `%${x.replace(/[\\%_]/g, '\\$&')}%` : ''
  const page = Math.min(Math.max(parseInt(req.query.page) || 1, 1), 1000)
  const rows = await q(`select j.id, j.title, j.town, j.salary, j.job_type "jobType" from jobs j join users u on u.id=j.employer_id
    where ${OPEN_SQL} and u.status='ACTIVE'
      and ($1='' or j.town ilike $1) and ($2='' or j.title ilike $2)
      and ($3='' or exists(select 1 from unnest(j.skills) s where s ilike $3))
    order by j.created_at desc limit 13 offset $4`, [like(str(req.query.town)), like(str(req.query.title)), like(str(req.query.skill)), (page - 1) * 12])
  res.json({ success: true, jobs: rows.slice(0, 12), hasMore: rows.length > 12, page })
})

// local development storage only
r.get('/files', (req, res) => {
  let d
  try { d = jwt.verify(String(req.query.t), config.jwtSecret) } catch { fail(403, 'This download link has expired.') }
  if (d.use !== 'file' || config.storage !== 'local') fail(403, 'This download link has expired.')
  res.download(path.join(localDir, path.basename(d.f)), `cv.${d.f.split('.').pop()}`)
})
export default r
