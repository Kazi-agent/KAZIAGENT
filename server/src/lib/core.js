// Business rules: access, applications and unlocks.
import { config } from '../config.js'
import { q, one } from '../db.js'
import { queueMail } from './mailer.js'
import { OPEN_SQL } from './shared.js'

export async function accessStatus(userId, client) {
  const sub = await one('select ends_at from subscriptions where user_id=$1 and revoked_at is null and ends_at > now() order by ends_at desc limit 1', [userId], client)
  if (sub) return { status: 'ACTIVE', endsAt: sub.ends_at }
  if (await one("select 1 from payments where user_id=$1 and purpose='SUBSCRIPTION' and status='PENDING'", [userId], client)) return { status: 'PENDING' }
  const had = await one('select 1 from subscriptions where user_id=$1 and revoked_at is null', [userId], client)
  return { status: had ? 'EXPIRED' : 'FREE' }
}

export async function notify(client, userId, message, key) {
  await q('insert into notifications(user_id,message,dedupe_key) values($1,$2,$3) on conflict (dedupe_key) do nothing', [userId, message, key], client)
}

export async function createApplication(client, employeeId, jobId, paymentId) {
  const row = await one(`insert into applications(employee_id,job_id,source_payment_id)
    select $1, j.id, $3 from jobs j where j.id=$2 and ${OPEN_SQL} on conflict (employee_id,job_id) do nothing returning id`, [employeeId, jobId, paymentId], client)
  if (row) {
    const j = await one('select employer_id,title from jobs where id=$1', [jobId], client)
    await notify(client, j.employer_id, `You have a new applicant for "${j.title}".`, `applied:${row.id}`)
  }
  return row
}

// Rows with everything needed to decide whether contact details may be shown.
export const MATCH_SQL = `
  select a.id application_id, a.employee_id, a.job_id, a.source_payment_id, a.rejected_by_employer,
    j.title, j.employer_id, j.status job_status, j.town job_town, j.closes_on,
    (${OPEN_SQL}) job_open,
    sp.status source_status, un.expires_at unlock_expires, un.revoked_at unlock_revoked, up.status unlock_payment_status,
    eu.status employee_status, bu.status employer_status
  from applications a join jobs j on j.id=a.job_id
  join users eu on eu.id=a.employee_id join users bu on bu.id=j.employer_id
  left join payments sp on sp.id=a.source_payment_id
  left join unlocks un on un.application_id=a.id left join payments up on up.id=un.payment_id`

export const eligible = (m) => (m.source_payment_id ? m.source_status === 'APPROVED' : true)
export const isUnlocked = (m) => Boolean(m.unlock_expires) && !m.unlock_revoked && new Date(m.unlock_expires) > new Date()
  && m.unlock_payment_status === 'APPROVED' && eligible(m) && m.job_status !== 'HIDDEN'
  && m.employee_status === 'ACTIVE' && m.employer_status === 'ACTIVE'

// Must run inside the approval transaction.
export async function tryUnlock(client, applicationId) {
  const m = await one(`${MATCH_SQL} where a.id=$1`, [applicationId], client)
  if (!m || !m.job_open || !eligible(m) || m.rejected_by_employer || m.employee_status !== 'ACTIVE' || m.employer_status !== 'ACTIVE') return false
  // without a source payment the application was only possible while the employee fee was off
  const pay = await one("select id from payments where application_id=$1 and purpose='UNLOCK' and status='APPROVED'", [applicationId], client)
  if (!pay) return false
  const created = await one(`insert into unlocks(application_id,payment_id,expires_at) values($1,$2, now() + make_interval(days => $3)) on conflict (application_id) do nothing returning id`, [applicationId, pay.id, config.unlockDays], client)
  if (!created) return false
  const worker = await one('select u.id,u.email,p.full_name name,p.phone from users u join employee_profiles p on p.user_id=u.id where u.id=$1', [m.employee_id], client)
  const boss = await one('select u.id,u.email,p.company_name name,p.phone from users u join employer_profiles p on p.user_id=u.id where u.id=$1', [m.employer_id], client)
  for (const [to, other] of [[worker, boss], [boss, worker]]) {
    const message = `Good news! Your match is unlocked. Contact: ${other.name} - ${other.phone}`
    const key = `unlock:${created.id}:${to.id}`
    // the in-app note leaves out the number, so it cannot outlive the 30-day access
    await notify(client, to.id, `Good news! Your match for "${m.title}" is unlocked. Open "Unlocked" to see the contact.`, key)
    await queueMail(client, to.email, 'Your match is unlocked', message, key)
  }
  return true
}

// Marks a locked PENDING payment as approved and gives the access it pays for.
// reviewerId is null when the payment was approved automatically from an M-Pesa SMS.
export async function approvePayment(c, p, reviewerId) {
  await q("update payments set status='APPROVED', reviewed_at=now(), reviewed_by=$2, auto_approved=$3 where id=$1", [p.id, reviewerId, reviewerId === null], c)
  if (p.purpose === 'SUBSCRIPTION') {
    // a second approved payment extends the period instead of overlapping it
    await q(`insert into subscriptions(user_id,payment_id,starts_at,ends_at)
      select $1,$2,s, s + make_interval(days => $3) from (select greatest(now(), coalesce(max(ends_at), now())) s from subscriptions where user_id=$1 and revoked_at is null) x`, [p.user_id, p.id, config.employeeDays], c)
    for (const i of await q('delete from apply_intents where employee_id=$1 returning job_id', [p.user_id], c)) await createApplication(c, p.user_id, i.job_id, p.id)
    for (const a of await q('select id from applications where employee_id=$1', [p.user_id], c)) await tryUnlock(c, a.id)
    await notify(c, p.user_id, `Your KES ${p.amount} payment is approved. Your access is active.`, `approved:${p.id}`)
  } else {
    const unlocked = await tryUnlock(c, p.application_id)
    if (!unlocked) await q(`update payments set needs_refund=true where id=$1 and exists(select 1 from applications a join jobs j on j.id=a.job_id where a.id=$2 and j.status<>'OPEN')`, [p.id, p.application_id], c)
    await notify(c, p.user_id, `Your KES ${p.amount} payment is approved.`, `approved:${p.id}`)
  }
}
