import crypto from 'node:crypto'
import { Router, urlencoded } from 'express'
import { config } from '../config.js'
import { q, one, tx } from '../db.js'
import { fail } from '../lib/errors.js'
import { limit, same, secLog } from '../lib/auth.js'
import { flushQueue } from '../lib/mailer.js'
import { parseMpesaSms, settle } from '../lib/mpesa-sms.js'

// Receives the till phone's M-Pesa SMS from an SMS-forwarding app. Protected by a secret, not by a login.
const r = Router()
r.use(urlencoded({ extended: false, limit: '20kb' }))

const pick = (b, keys) => { for (const k of keys) if (typeof b?.[k] === 'string' && b[k]) return b[k] }
function secretOf(req) {
  const bearer = (req.get('authorization') || '').replace(/^Bearer /i, '')
  return String(req.get('x-webhook-secret') || bearer || req.body?.secret || req.query.key || '')
}

r.post('/mpesa', limit(60, 1), async (req, res) => {
  if (!config.smsSecret) fail(503, 'SMS verification is not switched on.')
  const given = secretOf(req)
  if (!given || !same(given, config.smsSecret)) {
    await secLog('SMS_BAD_SECRET', null, req.ip)
    fail(401, 'Not allowed.')
  }
  const text = pick(req.body, ['message', 'text', 'body', 'content', 'sms', 'msg'])
  const from = pick(req.body, ['from', 'sender', 'address', 'number'])
  // a friend's text, or a bank alert, must never count as a payment
  if (from && !/^mpesa$/i.test(from.trim())) return res.json({ success: true, ignored: 'sender' })
  const sms = parseMpesaSms(text)
  if (!sms) return res.json({ success: true, ignored: 'not a payment message' })

  const approved = await tx(async (c) => {
    // same lock the payment form takes, so the two never race
    await q('select pg_advisory_xact_lock(hashtext($1))', [sms.code], c)
    const stored = await one('insert into mpesa_sms(mpesa_code,amount) values($1,$2) on conflict (mpesa_code) do nothing returning id', [sms.code, sms.amount], c)
    return stored ? settle(c, sms.code) : null
  })
  if (approved) flushQueue()
  res.json({ success: true, status: approved === null ? 'DUPLICATE' : approved ? 'APPROVED' : 'STORED' })
})
export default r
