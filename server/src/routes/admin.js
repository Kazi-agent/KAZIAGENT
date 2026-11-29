import { Router } from 'express'
import { z } from 'zod'
import { config } from '../config.js'
import { q, one, tx } from '../db.js'
import { fail, parse } from '../lib/errors.js'
import { requireRole } from '../lib/auth.js'
import { flushQueue } from '../lib/mailer.js'
import { notify, createApplication, tryUnlock } from '../lib/core.js'
import { uuid } from '../lib/shared.js'
import { flagRefunds } from './employer.js'

const r = Router()
r.use(requireRole('admin'))
const idOf = (req) => uuid.safeParse(req.params.id).success ? req.params.id : fail(404, 'Not found.')
const audit = (c, req, action, target, reason) => q('insert into audit_logs(admin_id,action,target,reason) values($1,$2,$3,$4)', [req.user.id, action, target, reason || null], c)
const reasonOf = (req) => parse(z.object({ reason: z.string({ error: 'Give a reason.' }).trim().min(3, 'Give a reason.').max(500) }), req.body).reason
const paging = (req) => { const page = Math.max(parseInt(req.query.page) || 1, 1); return { page, offset: (page - 1) * 25, find: `%${String(req.query.search || '').slice(0, 80).replace(/[\\%_]/g, '\\$&')}%` } }
const send = (res, key, rows, page) => res.json({ success: true, [key]: rows.slice(0, 25), hasMore: rows.length > 25, page })

r.get('/stats', async (_req, res) => {
  const stats = await one(`select (select count(*)::int from users where role<>'admin' and status<>'DELETED') users,
    (select coalesce(sum(amount),0)::int from payments where status='APPROVED') revenue,
    (select count(*)::int from payments where status='PENDING') pending,
    (select count(*)::int from jobs) jobs,
    (select count(*)::int from payments where needs_refund and status<>'REFUNDED' and status<>'REJECTED') refunds,
    (select count(*)::int from jobs where status='PENDING_REVIEW') review,
    (select count(*)::int from reports where resolved_at is null) reports`)
  res.json({ success: true, stats })
})

r.get('/payments', async (req, res) => {
  const { page, offset, find } = paging(req)
  const status = ['PENDING', 'APPROVED', 'REJECTED', 'REFUNDED', 'NEEDS_REFUND'].includes(req.query.status) ? req.query.status : 'PENDING'
  const rows = await q(`select p.id, coalesce(ep.full_name, bp.company_name, 'Deleted user') name, u.role, p.amount, p.mpesa_code "mpesaCode", p.phone, p.status, p.created_at "createdAt", p.needs_refund "needsRefund", j.title "jobTitle", a.id "applicationId", p.reject_reason "rejectReason", p.refund_reference "refundReference"
    from payments p join users u on u.id=p.user_id left join employee_profiles ep on ep.user_id=u.id left join employer_profiles bp on bp.user_id=u.id
    left join applications a on a.id=p.application_id left join jobs j on j.id=a.job_id
    where ${status === 'NEEDS_REFUND' ? "p.needs_refund and p.status in ('PENDING','APPROVED') and $1::text is not null" : 'p.status=$1'}
      and (p.mpesa_code ilike $2 or p.phone ilike $2 or coalesce(ep.full_name,bp.company_name,'') ilike $2)
    order by p.created_at limit 26 offset $3`, [status, find, offset])
  send(res, 'payments', rows, page)
})

r.post('/payments/:id/approve', async (req, res) => {
  const id = idOf(req)
  parse(z.object({ checked: z.literal(true, { error: 'Confirm you checked the till statement.' }) }), req.body)
  const outcome = await tx(async (c) => {
    const p = (await one('select * from payments where id=$1 for update', [id], c)) || fail(404, 'Payment not found.')
    if (p.status === 'APPROVED') return 'already'
    if (p.status !== 'PENDING') fail(409, 'This payment is no longer pending.')
    if ((await one('select status from users where id=$1', [p.user_id], c)).status !== 'ACTIVE') fail(409, 'This account is not active. Reject or refund the payment.')
    await q("update payments set status='APPROVED', reviewed_at=now(), reviewed_by=$2 where id=$1", [id, req.user.id], c)
    if (p.purpose === 'SUBSCRIPTION') {
      // a second approved payment extends the period instead of overlapping it
      await q(`insert into subscriptions(user_id,payment_id,starts_at,ends_at)
        select $1,$2,s, s + make_interval(days => $3) from (select greatest(now(), coalesce(max(ends_at), now())) s from subscriptions where user_id=$1 and revoked_at is null) x`, [p.user_id, id, config.employeeDays], c)
      for (const i of await q('delete from apply_intents where employee_id=$1 returning job_id', [p.user_id], c)) await createApplication(c, p.user_id, i.job_id, id)
      for (const a of await q('select id from applications where employee_id=$1', [p.user_id], c)) await tryUnlock(c, a.id)
      await notify(c, p.user_id, `Your KES ${p.amount} payment is approved. Your access is active.`, `approved:${id}`)
    } else {
      const unlocked = await tryUnlock(c, p.application_id)
      if (!unlocked) await q(`update payments set needs_refund=true where id=$1 and exists(select 1 from applications a join jobs j on j.id=a.job_id where a.id=$2 and j.status<>'OPEN')`, [id, p.application_id], c)
      await notify(c, p.user_id, `Your KES ${p.amount} payment is approved.`, `approved:${id}`)
    }
    await audit(c, req, 'APPROVE_PAYMENT', id)
    return 'approved'
  })
  flushQueue()
  res.json({ success: true, message: outcome === 'already' ? 'This payment was already approved.' : 'Payment approved.' })
})

r.post('/payments/:id/reject', async (req, res) => {
  const id = idOf(req), reason = reasonOf(req)
  await tx(async (c) => {
    const p = await one("update payments set status='REJECTED', reject_reason=$2, reviewed_at=now(), reviewed_by=$3, needs_refund=false where id=$1 and status='PENDING' returning user_id", [id, reason, req.user.id], c)
    if (!p) fail(409, 'This payment is no longer pending.')
    await notify(c, p.user_id, `Your payment was not approved: ${reason} You can submit it again.`, `rejected:${id}`)
    await audit(c, req, 'REJECT_PAYMENT', id, reason)
  })
  res.json({ success: true, message: 'Payment rejected.' })
})

r.post('/payments/:id/refund', async (req, res) => {
  const id = idOf(req)
  const d = parse(z.object({ reference: z.string({ error: 'Enter the refund reference.' }).trim().min(4, 'Enter the refund reference.').max(60) }), req.body)
  await tx(async (c) => {
    const p = await one("update payments set status='REFUNDED', refund_reference=$2, needs_refund=false, reviewed_at=now(), reviewed_by=$3 where id=$1 and status in ('PENDING','APPROVED') returning user_id", [id, d.reference, req.user.id], c)
    if (!p) fail(409, 'This payment cannot be refunded.')
    await q('update subscriptions set revoked_at=now() where payment_id=$1', [id], c)
    await q('update unlocks set revoked_at=now() where payment_id=$1 or application_id in (select id from applications where source_payment_id=$1)', [id], c)
    await notify(c, p.user_id, `Your payment has been refunded. Reference: ${d.reference}`, `refunded:${id}`)
    await audit(c, req, 'REFUND_PAYMENT', id, d.reference)
  })
  res.json({ success: true, message: 'Marked as refunded.' })
})

r.get('/users', async (req, res) => {
  const { page, offset, find } = paging(req)
  const rows = await q(`select u.id, u.email, u.role, u.status, u.email_verified "verified", coalesce(ep.full_name, bp.company_name, u.role) name, (l.locked_until > now()) locked
    from users u left join employee_profiles ep on ep.user_id=u.id left join employer_profiles bp on bp.user_id=u.id left join login_attempts l on l.email=u.email
    where u.email ilike $1 or coalesce(ep.full_name,bp.company_name,'') ilike $1 order by u.created_at desc limit 26 offset $2`, [find, offset])
  send(res, 'users', rows, page)
})
r.post('/users/:id/:action', async (req, res) => {
  const id = idOf(req), { action } = req.params
  const reason = reasonOf(req)
  const u = (await one("select * from users where id=$1 and role<>'admin' and status<>'DELETED'", [id])) || fail(404, 'User not found.')
  await tx(async (c) => {
    if (action === 'unlock') await q('delete from login_attempts where email=$1', [u.email], c)
    else if (action === 'suspend') { await q("update users set status='SUSPENDED' where id=$1", [id], c); await q('update sessions set revoked_at=now() where user_id=$1 and revoked_at is null', [id], c) }
    else if (action === 'restore') await q("update users set status='ACTIVE' where id=$1", [id], c)
    else fail(404, 'Not found.')
    await audit(c, req, `USER_${action.toUpperCase()}`, id, reason)
  })
  res.json({ success: true, message: 'Done.' })
})

r.get('/jobs', async (req, res) => {
  const { page, offset, find } = paging(req)
  const rows = await q(`select j.id, j.title, j.description, j.skills, j.town, j.salary, j.status, j.closes_on "closesOn", p.company_name company, p.contact_person "contactPerson", p.phone
    from jobs j left join employer_profiles p on p.user_id=j.employer_id where j.title ilike $1 or coalesce(p.company_name,'') ilike $1
    order by (j.status='PENDING_REVIEW') desc, j.created_at desc limit 26 offset $2`, [find, offset])
  send(res, 'jobs', rows, page)
})
r.post('/jobs/:id/:action', async (req, res) => {
  const id = idOf(req), { action } = req.params, reason = reasonOf(req)
  const status = { approve: 'OPEN', hide: 'HIDDEN', close: 'CLOSED' }[action] || fail(404, 'Not found.')
  await tx(async (c) => {
    const j = await one(`update jobs set status=$2 where id=$1 ${action === 'approve' ? "and status in ('PENDING_REVIEW','HIDDEN')" : ''} returning employer_id, title`, [id, status], c)
    if (!j) fail(409, 'This job cannot be changed that way.')
    // approving a first job also trusts that employer for later posts
    if (action === 'approve') await q('update employer_profiles set approved=true where user_id=$1', [j.employer_id], c)
    else await flagRefunds(id, c)
    await notify(c, j.employer_id, `Your job "${j.title}" was ${{ approve: 'approved', hide: 'removed', close: 'closed' }[action]}.`, null)
    await audit(c, req, `JOB_${action.toUpperCase()}`, id, reason)
  })
  res.json({ success: true, message: 'Done.' })
})

r.get('/reports', async (_req, res) => res.json({ success: true, reports: await q(`select r.id, r.target_type "targetType", r.target_id "targetId", r.reason, r.created_at "createdAt", u.email reporter from reports r join users u on u.id=r.reporter_id where resolved_at is null order by r.id limit 100`) }))
r.post('/reports/:id/resolve', async (req, res) => {
  const id = /^\d+$/.test(req.params.id) ? req.params.id : fail(404, 'Not found.')
  await q('update reports set resolved_at=now() where id=$1', [id]); await audit(undefined, req, 'RESOLVE_REPORT', id)
  res.json({ success: true, message: 'Report resolved.' })
})

r.get('/logs', async (req, res) => {
  const sql = {
    system: 'select id, request_id "requestId", route, message, created_at "createdAt" from system_logs order by id desc limit 100',
    security: 'select id, event, email, ip, created_at "createdAt" from security_logs order by id desc limit 100',
    audit: 'select a.id, a.action, a.target, a.reason, u.email admin, a.created_at "createdAt" from audit_logs a left join users u on u.id=a.admin_id order by a.id desc limit 100',
  }[req.query.type] || fail(404, 'Not found.')
  res.json({ success: true, logs: await q(sql) })
})
export default r
