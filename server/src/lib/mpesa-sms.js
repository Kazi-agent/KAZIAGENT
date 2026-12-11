// Reads M-Pesa "received" SMS text and approves a waiting payment when code and amount both match.
import { q, one } from '../db.js'
import { approvePayment } from './core.js'

const NOT_INCOMING = /\b(sent to|paid to|withdraw|bought|airtime|reversal|reversed|balance was|failed)\b/i

// Returns { code, amount } for an incoming-payment SMS, otherwise null.
export function parseMpesaSms(text) {
  const s = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 1000)
  const code = s.match(/\b([A-Z0-9]{10}) Confirmed\b/)?.[1]
  if (!code || !/received/i.test(s) || NOT_INCOMING.test(s)) return null
  // "You have received Ksh100.00 from ..."  or  "Ksh100.00 received from ..."
  const m = s.match(/received\s+Ksh\.?\s*([\d,]+(?:\.\d{1,2})?)/i) || s.match(/Ksh\.?\s*([\d,]+(?:\.\d{1,2})?)\s+received/i)
  const amount = m ? Number(m[1].replace(/,/g, '')) : NaN
  return Number.isFinite(amount) && amount > 0 ? { code, amount } : null
}

// Call inside a transaction that holds the advisory lock for this code.
// Approves only when a stored SMS and a PENDING payment have the same code and exactly the same amount.
export async function settle(c, code) {
  const sms = await one('select id, amount, payment_id from mpesa_sms where mpesa_code=$1 for update', [code], c)
  if (!sms || sms.payment_id) return false
  const p = await one("select * from payments where mpesa_code=$1 and status='PENDING' for update", [code], c)
  if (!p || Number(sms.amount) !== p.amount) return false
  if ((await one('select status from users where id=$1', [p.user_id], c)).status !== 'ACTIVE') return false
  await approvePayment(c, p, null)
  await q('update mpesa_sms set payment_id=$2 where id=$1', [sms.id, p.id], c)
  await q("insert into audit_logs(admin_id,action,target,reason) values(null,'AUTO_APPROVE_PAYMENT',$1,'M-Pesa SMS matched code and amount')", [p.id], c)
  return true
}
