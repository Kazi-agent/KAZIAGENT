import nodemailer from 'nodemailer'
import { config } from '../config.js'
import { q, pool } from '../db.js'

const transport = config.smtp ? nodemailer.createTransport({ ...config.smtp, connectionTimeout: 10_000, socketTimeout: 20_000 }) : null
export const outbox = [] // used by tests only

// Brevo sends over HTTPS, for hosts that block the SMTP ports.
export const parseFrom = (v) => { const m = v.match(/^\s*(.*?)\s*<(.+)>\s*$/); return m ? { name: m[1] || config.businessName, email: m[2] } : { name: config.businessName, email: v.trim() } }
async function sendBrevo(to, subject, body) {
  const res = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST', signal: AbortSignal.timeout(15_000),
    headers: { 'api-key': config.brevoKey, 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ sender: parseFrom(config.mailFrom), to: [{ email: to }], subject, textContent: body }),
  })
  if (!res.ok) throw new Error(`email api ${res.status}: ${(await res.text()).slice(0, 200)}`)
}

export async function sendMail(to, subject, body) {
  if (config.brevoKey && !config.isTest) return sendBrevo(to, subject, body)
  if (transport && !config.isTest) return transport.sendMail({ from: config.mailFrom, to, subject, text: body })
  if (config.isTest) outbox.push({ to, subject, body })
  else console.log(`\n--- DEV EMAIL (no SMTP set) ---\nTo: ${to}\n${subject}\n${body}\n---`)
}
export const queueMail = (client, to, subject, body, key) =>
  q('insert into email_queue(to_email,subject,body,dedupe_key) values($1,$2,$3,$4) on conflict (dedupe_key) do nothing', [to, subject, body, key], client)

let running = false
export async function flushQueue() {
  if (running) return
  running = true
  const client = await pool.connect().catch(() => null)
  if (!client) { running = false; return }
  try {
    await client.query('begin')
    const rows = await q('select * from email_queue where sent_at is null and attempts < 8 and next_try_at <= now() order by id limit 10 for update skip locked', [], client)
    for (const m of rows) {
      try {
        await sendMail(m.to_email, m.subject, m.body)
        // the body holds contact details, so it is cleared once sent
        await q("update email_queue set sent_at=now(), body='' where id=$1", [m.id], client)
      } catch (e) {
        console.error('email failed, will retry:', e.message)
        await q("update email_queue set attempts=attempts+1, next_try_at=now() + (interval '1 minute' * power(2, attempts)) where id=$1", [m.id], client)
      }
    }
    await client.query('commit')
  } catch (e) { await client.query('rollback').catch(() => {}); console.error('queue error', e.message) }
  finally { client.release(); running = false }
}
