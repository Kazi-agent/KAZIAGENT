import { useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from './api'
import { useApp } from './app'
import { Field, Message, Submit, Alert, useForm, kes } from './ui'

export function PaymentForm({ amount, endpoint, onDone, gets }) {
  const { meta } = useApp()
  const form = useForm({ phone: '', mpesaCode: '' })
  return <div className="mx-auto max-w-lg space-y-4">
    <div className="rounded-xl bg-green-950 p-5 text-white">
      <p className="text-sm text-green-200">Pay with M-Pesa to {meta.businessName}</p>
      <p className="my-1 text-3xl font-bold">{kes(amount)}</p>
      <p className="text-lg">Buy Goods Till <b className="font-mono tracking-wider">{meta.till}</b></p>
      <ol className="mt-3 list-decimal space-y-1 pl-5 text-sm text-green-50"><li>M-Pesa → Lipa na M-Pesa → Buy Goods</li><li>Till Number {meta.till}</li><li>Amount {amount}, then enter your PIN</li><li>Check the business name, then type the M-Pesa code below</li></ol>
    </div>
    <Alert type="info"><b>What you get:</b> {gets} A job, interview or reply is never guaranteed. See the <Link className="underline" to="/refunds" target="_blank">Refund Policy</Link>. Never share your M-Pesa PIN.</Alert>
    <form className="card space-y-4" noValidate onSubmit={form.submit(async (v) => { const r = await api(endpoint, { method: 'POST', body: { ...v, amount } }); await onDone?.(r.message); return r.message })}>
      <Message form={form} />
      <Field label="Phone Number Used" type="tel" inputMode="tel" placeholder="0712345678" {...form.bind('phone')} />
      <Field label="M-Pesa Code" placeholder="e.g. QK7XAB12CD" maxLength={10} autoCapitalize="characters" autoComplete="off" {...form.bind('mpesaCode')} />
      <Field label="Amount (KES)" value={amount} readOnly />
      <Submit form={form}>Submit Payment</Submit>
    </form>
  </div>
}

export function ReportButton({ targetType, targetId, label = 'Report' }) {
  const [open, setOpen] = useState(false)
  const form = useForm({ reason: '' })
  if (!open) return <button type="button" className="min-h-9 cursor-pointer text-sm text-neutral-500 underline" onClick={() => setOpen(true)}>{label}</button>
  return <form className="mt-2 space-y-2" onSubmit={form.submit(async (v) => (await api('/account/reports', { method: 'POST', body: { targetType, targetId, reason: v.reason } })).message)}>
    <Message form={form} />
    <Field label="What happened?" as="textarea" rows={3} {...form.bind('reason')} />
    <div className="flex gap-2"><Submit form={form} className="btn-dark">Send report</Submit><button type="button" className="btn-light" onClick={() => setOpen(false)}>Close</button></div>
  </form>
}

export function AccountData() {
  const { signOut } = useApp()
  const [open, setOpen] = useState(false)
  const form = useForm({ password: '' })
  const download = form.submit(async () => {
    const { data } = await api('/account/export')
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
    a.download = 'my-kaziagent-data.json'; a.click(); URL.revokeObjectURL(a.href)
  })
  return <div className="card mt-5">
    <h2 className="mb-2 font-bold">Your data</h2><Message form={form} />
    <div className="flex flex-wrap gap-2"><button className="btn-light" onClick={download}>Download my data</button><button className="btn-danger" onClick={() => setOpen(!open)}>Delete my account</button></div>
    {open && <form className="mt-3 space-y-3" onSubmit={form.submit(async (v) => { await api('/account/delete', { method: 'POST', body: v }); await signOut() })}>
      <p className="text-sm text-red-800">This cannot be undone. Your profile and CV are deleted. Payment records are kept.</p>
      <Field label="Your password" type="password" autoComplete="current-password" {...form.bind('password')} />
      <Submit form={form} className="btn-danger">Yes, delete permanently</Submit>
    </form>}
  </div>
}
