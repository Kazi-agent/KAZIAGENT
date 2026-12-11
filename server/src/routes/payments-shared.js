import { z } from 'zod'
import { q, one, tx } from '../db.js'
import { fail, parse } from '../lib/errors.js'
import { phone } from '../lib/shared.js'
import { settle } from '../lib/mpesa-sms.js'
import { flushQueue } from '../lib/mailer.js'

const paymentInput = z.object({
  phone,
  mpesaCode: z.string({ error: 'Enter the M-Pesa code.' }).transform((s) => s.trim().toUpperCase()).pipe(z.string().regex(/^[A-Z0-9]{10}$/, 'The M-Pesa code has 10 letters and numbers.')),
  amount: z.coerce.number({ error: 'Enter the amount.' }),
})
export const SUBMITTED = 'Payment received. We will confirm shortly.'
export const CONFIRMED = 'Payment confirmed. Thank you!'
const used = () => fail(409, 'This M-Pesa code has already been used.', { mpesaCode: 'This code has already been used.' })

// `guard` re-checks, inside the same transaction, that this payment is still allowed.
export async function submitPayment(userId, purpose, applicationId, expected, body, guard) {
  const d = parse(paymentInput, body)
  if (d.amount !== expected) fail(400, `The amount must be KES ${expected}.`, { amount: `Pay exactly KES ${expected}.` })
  let confirmed = false
  try {
    confirmed = await tx(async (c) => {
      await q('select pg_advisory_xact_lock(hashtext($1))', [d.mpesaCode], c)
      await q('select pg_advisory_xact_lock(hashtext($1))', [userId], c)
      await guard(c)
      if (await one('select 1 from payments where mpesa_code=$1 and (user_id<>$2 or status<>$3)', [d.mpesaCode, userId, 'REJECTED'], c)) used()
      await q('insert into payments(user_id,purpose,application_id,amount,phone,mpesa_code) values($1,$2,$3,$4,$5,$6)', [userId, purpose, applicationId, expected, d.phone, d.mpesaCode], c)
      // the till's SMS may already be here
      return settle(c, d.mpesaCode)
    })
  } catch (e) {
    if (e.constraint === 'payments_code_uq') used()
    if (e.constraint === 'payments_pending_uq') fail(409, 'You already have a payment waiting for approval.')
    throw e
  }
  if (confirmed) flushQueue()
  return confirmed
}
