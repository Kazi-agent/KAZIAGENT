import { useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../lib/api'
import { useApp, useLoad } from '../lib/app'
import { Loaded, Empty, Title, Badge, Alert, Pager, useForm, Message, kes, date } from '../lib/ui'

export function Dashboard() {
  const state = useLoad('/admin/stats')
  return <><Title>Admin Dashboard</Title><Loaded state={state}>{({ stats: s }) => <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{[['Total Users', s.users, '/admin/users'], ['Total Revenue', kes(s.revenue), '/admin/payments'], ['Pending Approvals', s.pending, '/admin/payments'], ['Total Jobs', s.jobs, '/admin/jobs'], ['Jobs to Review', s.review, '/admin/jobs'], ['Refunds Needed', s.refunds, '/admin/payments'], ['Open Reports', s.reports, '/admin/reports']].map(([l, v, to]) => <Link className="card" key={l} to={to}><p className="text-sm text-neutral-600">{l}</p><p className="mt-1 text-2xl font-bold">{v}</p></Link>)}</div>}</Loaded></>
}

// One dialog for every action that needs confirmation or a reason.
function Confirm({ ask, onClose, onDone }) {
  const [text, setText] = useState('')
  const [checked, setChecked] = useState(false)
  const form = useForm({})
  return <div className="fixed inset-0 z-20 flex items-end justify-center bg-black/60 p-3 sm:items-center" role="dialog" aria-modal="true" aria-label={ask.title}>
    <form className="max-h-full w-full max-w-md space-y-3 overflow-y-auto rounded-xl bg-white p-5" onSubmit={form.submit(async () => { const r = await api(ask.url, { method: 'POST', body: ask.body(text, checked) }); onDone(r.message) })}>
      <h2 className="text-lg font-bold">{ask.title}</h2><Message form={form} />
      {ask.payment && <><div className="rounded-lg bg-neutral-100 p-3 text-sm">Code <b className="font-mono">{ask.payment.mpesaCode}</b><br />Amount <b>{kes(ask.payment.amount)}</b><br />Phone {ask.payment.phone}<br />Till <b>8334030</b><br />Submitted {date(ask.payment.createdAt)}</div>
        <label className="flex gap-3 text-sm"><input type="checkbox" className="size-5 accent-green-700" checked={checked} onChange={(e) => setChecked(e.target.checked)} /><span>I checked the real M-Pesa till statement: the code, amount, till and date all match.</span></label></>}
      {ask.label && <label className="block text-sm font-semibold">{ask.label}<textarea className="input mt-1 font-normal" rows={2} value={text} onChange={(e) => setText(e.target.value)} autoFocus /></label>}
      <div className="flex gap-2"><button className="btn-primary flex-1" disabled={form.busy || (ask.payment && !checked)}>{form.busy ? 'Please wait…' : 'Confirm'}</button><button type="button" className="btn-light" onClick={onClose}>Cancel</button></div>
    </form></div>
}
function useAdminList(path, extra = {}) {
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [ask, setAsk] = useState(null)
  const [done, setDone] = useState('')
  const state = useLoad(`${path}?${new URLSearchParams({ ...extra, page, search })}`)
  const tools = <><input aria-label="Search" className="input mb-4" placeholder="Search…" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1) }} /><Alert type="ok">{done}</Alert>
    {ask && <Confirm ask={ask} onClose={() => setAsk(null)} onDone={(m) => { setAsk(null); setDone(m); state.reload() }} />}</>
  return { state, tools, setPage, setAsk: (a) => { setDone(''); setAsk(a) } }
}
const reasonBody = (reason) => ({ reason })
function Table({ head, children }) {
  return <div className="overflow-x-auto rounded-xl border border-neutral-200 bg-white"><table className="w-full text-left text-sm"><thead className="bg-neutral-900 text-white"><tr>{head.map((h) => <th key={h} className="whitespace-nowrap p-3">{h}</th>)}</tr></thead><tbody className="divide-y divide-neutral-200">{children}</tbody></table></div>
}

export function Payments() {
  const [status, setStatus] = useState('PENDING')
  const list = useAdminList('/admin/payments', { status })
  return <><Title sub="Approve only after checking the till statement.">Payments</Title>
    <div className="mb-3 flex flex-wrap gap-2">{['PENDING', 'NEEDS_REFUND', 'APPROVED', 'REJECTED', 'REFUNDED'].map((s) => <button key={s} className={status === s ? 'btn-dark text-sm' : 'btn-light text-sm'} onClick={() => { setStatus(s); list.setPage(1) }}>{s.replace('_', ' ')}</button>)}</div>
    {list.tools}
    <Loaded state={list.state}>{(d) => d.payments.length === 0 ? <Empty>No payments here.</Empty> : <><Table head={['Name', 'Role', 'Amount', 'Till', 'M-Pesa Code', 'Phone', 'Date', 'For', 'Actions']}>{d.payments.map((p) => <tr key={p.id}>
      <td className="p-3 font-semibold">{p.name}</td><td className="p-3">{p.role}</td><td className="p-3">{p.amount}</td><td className="p-3">8334030</td><td className="p-3 font-mono">{p.mpesaCode}{p.autoApproved ? <><br /><Badge>Auto-approved</Badge></> : p.status === 'PENDING' && <><br />{p.smsAmount == null ? <Badge tone="gray">No SMS yet</Badge> : <Badge tone="red">SMS says KES {p.smsAmount}</Badge>}</>}</td><td className="whitespace-nowrap p-3">{p.phone}</td><td className="whitespace-nowrap p-3">{date(p.createdAt)}</td>
      <td className="p-3">{p.jobTitle ? `${p.jobTitle} · #${p.applicationId.slice(0, 6).toUpperCase()}` : '30-day access'}{p.needsRefund && <><br /><Badge tone="red">Refund needed</Badge></>}{p.rejectReason && <p className="text-neutral-500">{p.rejectReason}</p>}{p.refundReference && <p className="text-neutral-500">Ref {p.refundReference}</p>}</td>
      <td className="p-3"><div className="flex min-w-48 flex-wrap gap-2">
        {p.status === 'PENDING' && <><button className="btn-primary" onClick={() => list.setAsk({ title: 'Approve payment', payment: p, url: `/admin/payments/${p.id}/approve`, body: (_t, checked) => ({ checked }) })}>Approve</button>
          <button className="btn-danger" onClick={() => list.setAsk({ title: 'Reject payment', label: 'Reason (the user will see this)', url: `/admin/payments/${p.id}/reject`, body: reasonBody })}>Reject</button></>}
        {['PENDING', 'APPROVED'].includes(p.status) && <button className="btn-light" onClick={() => list.setAsk({ title: 'Mark as refunded', label: 'M-Pesa refund reference (send the money first)', url: `/admin/payments/${p.id}/refund`, body: (reference) => ({ reference }) })}>Refunded</button>}
      </div></td></tr>)}</Table><Pager page={d.page} hasMore={d.hasMore} onPage={list.setPage} /></>}</Loaded></>
}

export function Users() {
  const list = useAdminList('/admin/users')
  const act = (u, action, title) => () => list.setAsk({ title: `${title}: ${u.email}`, label: 'Reason', url: `/admin/users/${u.id}/${action}`, body: reasonBody })
  return <><Title>Manage Users</Title>{list.tools}<Loaded state={list.state}>{(d) => <><Table head={['Name', 'Email', 'Role', 'Status', 'Actions']}>{d.users.map((u) => <tr key={u.id}><td className="p-3 font-semibold">{u.name}</td><td className="p-3">{u.email}</td><td className="p-3">{u.role}</td><td className="p-3">{u.status}{u.locked && <> <Badge tone="red">Login locked</Badge></>}{!u.verified && <> <Badge tone="gray">Unverified</Badge></>}</td>
    <td className="p-3"><div className="flex gap-2">{u.locked && <button className="btn-primary" onClick={act(u, 'unlock', 'Unlock user')}>Unlock</button>}{u.role !== 'admin' && u.status === 'ACTIVE' && <button className="btn-danger" onClick={act(u, 'suspend', 'Suspend user')}>Suspend</button>}{u.status === 'SUSPENDED' && <button className="btn-light" onClick={act(u, 'restore', 'Restore user')}>Restore</button>}</div></td></tr>)}</Table><Pager page={d.page} hasMore={d.hasMore} onPage={list.setPage} /></>}</Loaded></>
}

export function Jobs() {
  const list = useAdminList('/admin/jobs')
  const act = (j, action, title) => () => list.setAsk({ title: `${title}: ${j.title}`, label: 'Reason', url: `/admin/jobs/${j.id}/${action}`, body: reasonBody })
  return <><Title>Manage Jobs</Title>{list.tools}<Loaded state={list.state}>{(d) => d.jobs.length === 0 ? <Empty>No jobs.</Empty> : <><div className="space-y-3">{d.jobs.map((j) => <div key={j.id} className="card"><div className="flex flex-wrap justify-between gap-2"><b>{j.title}</b><Badge tone={j.status === 'OPEN' ? 'green' : j.status === 'PENDING_REVIEW' ? 'amber' : 'gray'}>{j.status.replace('_', ' ')}</Badge></div>
    <p className="text-sm text-neutral-600">{j.company || 'Deleted'} · {j.contactPerson} · {j.phone} · {j.town} · {kes(j.salary)} · closes {j.closesOn}</p><details className="my-2 text-sm"><summary className="cursor-pointer font-semibold">Read posting</summary><p className="mt-1 whitespace-pre-line break-words">{j.description}</p><p className="mt-1">Skills: {j.skills.join(', ')}</p></details>
    <div className="flex flex-wrap gap-2">{['PENDING_REVIEW', 'HIDDEN'].includes(j.status) && <button className="btn-primary" onClick={act(j, 'approve', 'Approve job')}>Approve</button>}{j.status !== 'HIDDEN' && <button className="btn-danger" onClick={act(j, 'hide', 'Hide job')}>Hide</button>}{j.status === 'OPEN' && <button className="btn-light" onClick={act(j, 'close', 'Close job')}>Close</button>}</div></div>)}</div><Pager page={d.page} hasMore={d.hasMore} onPage={list.setPage} /></>}</Loaded></>
}

export function Reports() {
  const state = useLoad('/admin/reports')
  const form = useForm({})
  return <><Title>Reports</Title><Message form={form} /><Loaded state={state}>{(d) => d.reports.length === 0 ? <Empty>No open reports.</Empty> : <div className="space-y-3">{d.reports.map((r) => <div key={r.id} className="card"><p className="font-semibold">{r.targetType}: <span className="break-all font-mono text-sm">{r.targetId}</span></p><p className="my-2 break-words">{r.reason}</p><p className="mb-2 text-sm text-neutral-500">From {r.reporter} · {date(r.createdAt)}</p><button className="btn-primary" disabled={form.busy} onClick={form.submit(async () => { await api(`/admin/reports/${r.id}/resolve`, { method: 'POST' }); state.reload() })}>Mark resolved</button></div>)}</div>}</Loaded></>
}

export function Logs() {
  const [type, setType] = useState('system')
  const state = useLoad(`/admin/logs?type=${type}`)
  const { user } = useApp()
  return <><Title sub={`Signed in as ${user.email}. Latest 100 entries.`}>Logs</Title>
    <div className="mb-3 flex gap-2">{[['system', 'System Logs'], ['security', 'Security Logs'], ['audit', 'Admin Actions']].map(([k, l]) => <button key={k} className={type === k ? 'btn-dark text-sm' : 'btn-light text-sm'} onClick={() => setType(k)}>{l}</button>)}</div>
    <Loaded state={state}>{(d) => d.logs.length === 0 ? <Empty>No entries.</Empty> : <div className="space-y-2">{d.logs.map((l) => <div key={`${type}${l.id}`} className="card !p-3 text-sm"><p className="text-neutral-500">{date(l.createdAt)}</p>{Object.entries(l).filter(([k, v]) => !['id', 'createdAt'].includes(k) && v).map(([k, v]) => <p key={k} className="whitespace-pre-wrap break-all"><b>{k}:</b> {String(v)}</p>)}</div>)}</div>}</Loaded></>
}
