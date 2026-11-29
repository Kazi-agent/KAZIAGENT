import { Component, useId, useState } from 'react'
import { Link } from 'react-router-dom'

export const kes = (n) => `KES ${Number(n).toLocaleString('en-KE')}`
export const date = (d) => new Date(d).toLocaleString('en-KE', { timeZone: 'Africa/Nairobi', dateStyle: 'medium', timeStyle: 'short' })
export const wa = (phone) => `https://wa.me/${phone.replace(/\D/g, '')}`

export function Title({ children, sub, action }) {
  return <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
    <div><h1 className="text-2xl font-bold tracking-tight">{children}</h1>{sub && <p className="mt-1 text-neutral-600">{sub}</p>}</div>{action}
  </div>
}
export function Alert({ type = 'error', children }) {
  if (!children) return null
  const c = { error: 'border-red-200 bg-red-50 text-red-800', ok: 'border-green-200 bg-green-50 text-green-900', info: 'border-amber-200 bg-amber-50 text-amber-900' }[type]
  return <div role={type === 'error' ? 'alert' : 'status'} className={`mb-4 rounded-lg border p-3 text-sm ${c}`}>{children}</div>
}
export const Empty = ({ children }) => <div className="card py-10 text-center text-neutral-600">{children}</div>
export function Loaded({ state, children }) {
  if (state.loading) return <p className="py-10 text-center text-neutral-500" role="status">Loading…</p>
  if (state.error) return <Empty><p className="mb-3">{state.error}</p><button className="btn-light" onClick={state.reload}>Try again</button></Empty>
  return children(state.data)
}
export function Badge({ children, tone = 'green' }) {
  if (!children) return null
  const c = { green: 'bg-green-100 text-green-900', black: 'bg-neutral-900 text-white', gray: 'bg-neutral-100 text-neutral-700', amber: 'bg-amber-100 text-amber-900', red: 'bg-red-100 text-red-800' }[tone]
  return <span className={`inline-block rounded-full px-2.5 py-1 text-xs font-semibold ${c}`}>{children}</span>
}
export const badgeTone = (b) => (b === 'Best Fit' ? 'black' : 'green')
export const MaskedContact = () => <p className="rounded-lg bg-neutral-100 px-3 py-2 font-mono text-neutral-600">Phone: 07** *** ***</p>

export function Field({ label, name, error, hint, as = 'input', options, ...props }) {
  const id = useId()
  const Tag = as
  const [show, setShow] = useState(false)
  const type = props.type === 'password' && show ? 'text' : props.type
  return <div>
    <label htmlFor={id} className="mb-1 block text-sm font-semibold">{label}</label>
    <div className="relative">
      <Tag id={id} name={name} className="input" aria-invalid={Boolean(error)} aria-describedby={error ? id + 'e' : undefined} {...props} type={type}>
        {as === 'select' ? <><option value="">Choose…</option>{options.map((o) => <option key={o}>{o}</option>)}</> : undefined}
      </Tag>
      {props.type === 'password' && <button type="button" className="absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer px-2 text-sm font-semibold text-green-800" onClick={() => setShow(!show)}>{show ? 'Hide' : 'Show'}</button>}
    </div>
    {hint && !error && <p className="mt-1 text-xs text-neutral-500">{hint}</p>}
    {error && <p id={id + 'e'} className="mt-1 text-sm text-red-700">{error}</p>}
  </div>
}

export function SkillsInput({ value, onChange, error, label = 'Skills' }) {
  const id = useId()
  const [text, setText] = useState('')
  const add = () => {
    const items = text.split(',').map((s) => s.trim()).filter((s) => s && !value.some((v) => v.toLowerCase() === s.toLowerCase()))
    if (items.length) onChange([...value, ...items])
    setText('')
  }
  return <div>
    <label htmlFor={id} className="mb-1 block text-sm font-semibold">{label}</label>
    <div className="flex gap-2">
      <input id={id} className="input" value={text} maxLength={40} placeholder="e.g. Networking" onChange={(e) => setText(e.target.value)} onBlur={add}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); add() } }} />
      <button type="button" className="btn-light" onClick={add}>Add</button>
    </div>
    <div className="mt-2 flex flex-wrap gap-2">{value.map((s) => <button type="button" key={s} className="min-h-9 cursor-pointer rounded-full bg-green-100 px-3 text-sm font-medium text-green-900" aria-label={`Remove ${s}`} onClick={() => onChange(value.filter((x) => x !== s))}>{s} ✕</button>)}</div>
    {error && <p className="mt-1 text-sm text-red-700">{error}</p>}
  </div>
}

// Form state that is kept when a submit fails, and blocks double submits.
export function useForm(initial) {
  const [values, setValues] = useState(initial)
  const [fields, setFields] = useState({})
  const [message, setMessage] = useState(null)
  const [busy, setBusy] = useState(false)
  const bind = (name) => ({ name, error: fields[name], value: values[name] ?? '', onChange: (e) => setValues((v) => ({ ...v, [name]: e.target.value })) })
  const submit = (fn) => async (e) => {
    e?.preventDefault()
    if (busy) return
    setBusy(true); setFields({}); setMessage(null)
    try { const ok = await fn(values); if (ok) setMessage({ type: 'ok', text: ok }) } catch (err) {
      setFields(err.fields || {}); setMessage({ type: 'error', text: err.status === undefined ? 'We could not submit. Please try again.' : err.message, data: err.data })
    } finally { setBusy(false) }
  }
  return { values, setValues, fields, setFields, message, setMessage, busy, bind, submit }
}
export const Message = ({ form }) => <Alert type={form.message?.type}>{form.message?.text}</Alert>
export const Submit = ({ form, children, className = 'btn-primary w-full' }) => <button className={className} disabled={form.busy}>{form.busy ? 'Please wait…' : children}</button>

export function Pager({ page, hasMore, onPage }) {
  if (page === 1 && !hasMore) return null
  return <div className="mt-5 flex items-center justify-center gap-3">
    <button className="btn-light" disabled={page === 1} onClick={() => onPage(page - 1)}>Previous</button><span className="text-sm">Page {page}</span>
    <button className="btn-light" disabled={!hasMore} onClick={() => onPage(page + 1)}>Next</button>
  </div>
}
export function ContactCard({ contact, children }) {
  return <div className="mt-3 space-y-2 rounded-lg border border-green-200 bg-green-50 p-3">
    <p className="text-lg font-bold">{contact.name}</p>
    <p className="break-all text-sm">Phone: <b>{contact.phone}</b><br />Email: {contact.email}</p>
    <div className="flex flex-wrap gap-2">
      <a className="btn-primary" href={`tel:${contact.phone}`}>Call</a>
      <a className="btn-dark" href={wa(contact.phone)} target="_blank" rel="noopener noreferrer">WhatsApp</a>
      {children}
    </div>
  </div>
}
export const NotFound = () => <Empty><h1 className="mb-2 text-xl font-bold">Page not found</h1><Link className="btn-primary mt-2" to="/">Go to homepage</Link></Empty>

export class ErrorBoundary extends Component {
  state = { crashed: false }
  static getDerivedStateFromError() { return { crashed: true } }
  render() {
    if (!this.state.crashed) return this.props.children
    return <div className="p-10 text-center"><p className="mb-4 text-lg">Something went wrong. Please refresh.</p><button className="btn-primary" onClick={() => location.reload()}>Refresh</button></div>
  }
}
