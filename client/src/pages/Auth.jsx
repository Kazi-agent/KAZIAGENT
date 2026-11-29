import { useEffect, useRef, useState } from 'react'
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { api } from '../lib/api'
import { useApp, home } from '../lib/app'
import { Field, SkillsInput, Title, Message, Submit, Alert, useForm } from '../lib/ui'

// The OTP step survives a page refresh. Only a short-lived reference is stored, never a password.
const store = {
  get: () => { try { return JSON.parse(sessionStorage.getItem('kz_otp')) } catch { return null } },
  set: (v) => { try { v ? sessionStorage.setItem('kz_otp', JSON.stringify(v)) : sessionStorage.removeItem('kz_otp') } catch { /* storage unavailable */ } },
}
const rememberJob = (id) => { try { if (/^[0-9a-f-]{36}$/i.test(id || '')) localStorage.setItem('kz_job', id) } catch { /* optional */ } }
const takeJob = () => { try { const id = localStorage.getItem('kz_job'); localStorage.removeItem('kz_job'); return id } catch { return null } }

export function Register() {
  return <div className="mx-auto max-w-lg"><Title sub="Choose how you want to use KaziAgent.">Create account</Title>
    <div className="grid gap-4"><Link className="card hover:border-green-700" to="/register/employee"><b className="text-lg">I want a job</b><p className="text-neutral-600">Create your profile and upload your CV.</p></Link>
      <Link className="card hover:border-green-700" to="/register/employer"><b className="text-lg">I want to hire</b><p className="text-neutral-600">Create a company profile and post jobs.</p></Link></div></div>
}

function Check({ form, name, children }) {
  return <div><label className="flex min-h-9 items-start gap-3 text-sm"><input type="checkbox" className="mt-0.5 size-5 accent-green-700" checked={Boolean(form.values[name])} onChange={(e) => form.setValues({ ...form.values, [name]: e.target.checked })} /><span>{children}</span></label>
    {form.fields[name] && <p className="text-sm text-red-700">{form.fields[name]}</p>}</div>
}
const Terms = () => <>I accept the <Link className="underline" to="/terms" target="_blank">Terms</Link> and <Link className="underline" to="/privacy" target="_blank">Privacy Policy</Link></>

export function EmployeeFields({ form }) {
  const { meta } = useApp()
  return <>
    <Field label="Full Name" autoComplete="name" {...form.bind('fullName')} />
    <Field label="Phone" type="tel" autoComplete="tel" placeholder="0712345678" {...form.bind('phone')} />
    <Field label="Town / County" as="select" options={meta.counties} {...form.bind('town')} />
    <Field label="Expected Salary (KES per month)" type="number" min="0" inputMode="numeric" {...form.bind('expectedSalary')} />
    <SkillsInput value={form.values.skills} error={form.fields.skills} onChange={(skills) => form.setValues((v) => ({ ...v, skills }))} />
    <Field label="Experience (years)" type="number" min="0" inputMode="numeric" {...form.bind('experienceYears')} />
    <Field label="Education" as="select" options={meta.education} {...form.bind('education')} />
    <Field label="Job Type Wanted" as="select" options={meta.jobTypes} {...form.bind('jobType')} />
  </>
}
export function toFormData(values, file) {
  const f = new FormData()
  for (const [k, v] of Object.entries(values)) f.set(k, Array.isArray(v) ? JSON.stringify(v) : v)
  if (file) f.set('cv', file)
  return f
}
export function CvField({ onFile, error, label }) {
  return <div><Field label={label} type="file" accept=".pdf,.docx" error={error} hint="PDF or DOCX, up to 5MB." onChange={(e) => onFile(e.target.files[0] || null)} />
    <p className="mt-2 rounded-lg bg-green-50 p-2 text-xs text-green-950">Your profile and CV are processed automatically to suggest jobs. You can ask for a person to review a result. See the <Link className="underline" to="/privacy" target="_blank">Privacy Policy</Link>.</p></div>
}

export function RegisterForm({ role }) {
  const { user, meta } = useApp()
  const nav = useNavigate()
  const [params] = useSearchParams()
  const [file, setFile] = useState(null)
  useEffect(() => rememberJob(params.get('job')), [params])
  const worker = role === 'employee'
  const form = useForm(worker ? { fullName: '', phone: '', email: '', password: '', town: '', expectedSalary: '', skills: [], experienceYears: '', education: '', jobType: '', acceptTerms: false, adult: false }
    : { companyName: '', contactPerson: '', phone: '', email: '', password: '', town: '', acceptTerms: false })
  if (user) return <Navigate to={home(user)} replace />
  const submit = form.submit(async (v) => {
    if (worker && !file) { form.setFields({ cv: 'Upload your CV (PDF or DOCX).' }); throw Object.assign(new Error('Please upload your CV.'), { status: 400, fields: { cv: 'Upload your CV (PDF or DOCX).' } }) }
    if (worker && file.size > 5 * 1024 * 1024) throw Object.assign(new Error('Your CV is too large. The limit is 5MB.'), { status: 400, fields: { cv: 'The limit is 5MB.' } })
    const r = await api(`/auth/register/${role}`, { method: 'POST', body: worker ? toFormData(v, file) : v })
    store.set({ challenge: r.challenge, email: v.email, purpose: 'VERIFY' })
    nav('/verify-email-otp')
  })
  return <div className="mx-auto max-w-lg">
    <Title sub={<>Already registered? <Link className="font-semibold text-green-800 underline" to="/login">Log in</Link></>}>{worker ? 'Create your job seeker profile' : 'Create your company profile'}</Title>
    <form className="card space-y-4" noValidate onSubmit={submit}>
      <Message form={form} />
      {worker ? <EmployeeFields form={form} /> : <>
        <Field label="Company Name" {...form.bind('companyName')} /><Field label="Contact Person" {...form.bind('contactPerson')} />
        <Field label="Phone" type="tel" placeholder="0712345678" {...form.bind('phone')} /><Field label="Town / County" as="select" options={meta.counties} {...form.bind('town')} /></>}
      <Field label="Email" type="email" autoComplete="email" {...form.bind('email')} />
      <Field label="Password" type="password" autoComplete="new-password" hint="At least 8 characters with 1 number." {...form.bind('password')} />
      {worker && <><CvField label="Upload Your CV (PDF or DOCX)" onFile={setFile} error={form.fields.cv} /><Check form={form} name="adult">I am 18 years or older</Check></>}
      <Check form={form} name="acceptTerms"><Terms /></Check>
      <Message form={form} />
      <Submit form={form}>Create Account</Submit>
    </form>
  </div>
}

function useCountdown(until) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [])
  return Math.max(0, Math.ceil((until - now) / 1000))
}
function LockNotice({ until }) {
  const left = useCountdown(new Date(until).getTime())
  if (!left) return <Alert type="ok">You can try again now.</Alert>
  const h = Math.floor(left / 3600), m = Math.floor((left % 3600) / 60)
  return <Alert><b>Too many attempts. Please come back in 6 hours.</b><br />Try again in {h}h {m}m{h === 0 && ` ${left % 60}s`}</Alert>
}
const FormMessage = ({ form }) => form.message?.data?.lockedUntil ? <LockNotice until={form.message.data.lockedUntil} /> : <Message form={form} />

export function Login() {
  const { user } = useApp()
  const nav = useNavigate()
  const { state } = useLocation()
  const form = useForm({ email: '', password: '' })
  if (user) return <Navigate to={home(user)} replace />
  return <div className="mx-auto max-w-md"><Title>Log in</Title>
    <form className="card space-y-4" noValidate onSubmit={form.submit(async (v) => {
      const r = await api('/auth/login', { method: 'POST', body: v })
      store.set({ challenge: r.challenge, email: v.email, purpose: r.purpose }); nav('/verify-email-otp')
    })}>
      <Alert type="ok">{state?.message}</Alert>
      <FormMessage form={form} />
      <Field label="Email" type="email" autoComplete="email" {...form.bind('email')} />
      <Field label="Password" type="password" autoComplete="current-password" {...form.bind('password')} />
      <Submit form={form}>Log In</Submit>
      <div className="flex justify-between text-sm font-semibold text-green-800"><Link to="/forgot-password">Forgot password?</Link><Link to="/register">Create account</Link></div>
    </form></div>
}

function OtpBoxes({ value, onChange }) {
  const refs = useRef([])
  const digits = Array.from({ length: 6 }, (_, i) => value[i]?.trim() || '')
  const put = (i, text) => {
    const typed = text.replace(/\D/g, '')
    const next = [...digits]
    if (!typed) next[i] = ''
    else typed.slice(0, 6 - i).split('').forEach((c, k) => { next[i + k] = c })
    onChange(next.map((c) => c || ' ').join(''))
    if (typed) refs.current[Math.min(i + typed.length, 5)]?.focus()
  }
  return <div role="group" aria-label="6-digit code" className="flex justify-between gap-1.5 sm:gap-2">{digits.map((d, i) => <input key={i} ref={(el) => { refs.current[i] = el }} className="input h-14 !px-0 text-center text-2xl font-bold" inputMode="numeric" autoComplete={i === 0 ? 'one-time-code' : 'off'} aria-label={`Digit ${i + 1}`} autoFocus={i === 0} value={d}
    onChange={(e) => { const t = e.target.value; put(i, d && t.length === 2 ? t.replace(d, '') : t) }}
    onPaste={(e) => { e.preventDefault(); const t = e.clipboardData.getData('text').replace(/\D/g, ''); if (t) put(t.length === 6 ? 0 : i, t) }}
    onKeyDown={(e) => { if (e.key === 'Backspace' && !d && i > 0) refs.current[i - 1].focus() }} />)}</div>
}
function Resend({ challenge, form }) {
  const [until, setUntil] = useState(() => Date.now() + 60_000)
  const left = useCountdown(until)
  return <button type="button" className="btn-light w-full" disabled={left > 0} onClick={async () => {
    try { const r = await api('/auth/otp/resend', { method: 'POST', body: { challenge } }); form.setMessage({ type: 'ok', text: r.message }); setUntil(Date.now() + 60_000) } catch (e) { form.setMessage({ type: 'error', text: e.message }) }
  }}>{left > 0 ? `Resend code in ${left}s` : 'Resend code'}</button>
}

export function VerifyOtp() {
  const { user, signIn } = useApp()
  const nav = useNavigate()
  const [pending] = useState(store.get)
  const [code, setCode] = useState('')
  const form = useForm({})
  // only redirect people who were already signed in; a fresh sign-in picks its own destination below
  const [signedInBefore] = useState(user)
  if (signedInBefore) return <Navigate to={home(signedInBefore)} replace />
  if (!pending) return <Navigate to="/login" replace />
  return <div className="mx-auto max-w-md"><Title sub={`Enter the 6-digit code sent to ${pending.email}. It expires in 10 minutes.`}>Check your email</Title>
    <form className="card space-y-4" onSubmit={form.submit(async () => {
      const r = await api('/auth/otp/verify', { method: 'POST', body: { challenge: pending.challenge, code } })
      store.set(null)
      const job = r.user.role === 'employee' && takeJob()
      signIn(r); nav(job ? `/employee/job/${job}` : home(r.user), { replace: true })
    })}>
      <FormMessage form={form} />
      <OtpBoxes value={code} onChange={setCode} />
      <Submit form={form}>Verify</Submit>
      <Resend challenge={pending.challenge} form={form} />
      <p className="text-center text-sm text-neutral-500">No code? Check spam, or <Link className="underline" to="/login">log in again</Link> to request one.</p>
    </form></div>
}

export function Forgot() {
  const nav = useNavigate()
  const [challenge, setChallenge] = useState(null)
  const [code, setCode] = useState('')
  const form = useForm({ email: '', password: '' })
  return <div className="mx-auto max-w-md"><Title>Reset password</Title>
    <form className="card space-y-4" noValidate onSubmit={form.submit(async (v) => {
      if (!challenge) { const r = await api('/auth/forgot', { method: 'POST', body: { email: v.email } }); setChallenge(r.challenge); return r.message }
      const r = await api('/auth/reset', { method: 'POST', body: { challenge, code, password: v.password } }); nav('/login', { state: { message: r.message } })
    })}>
      <FormMessage form={form} />
      {!challenge ? <><Field label="Email" type="email" autoComplete="email" {...form.bind('email')} /><Submit form={form}>Send Code</Submit></> : <>
        <OtpBoxes value={code} onChange={setCode} />
        <Field label="New Password" type="password" autoComplete="new-password" hint="At least 8 characters with 1 number." {...form.bind('password')} />
        <Submit form={form}>Change Password</Submit><Resend challenge={challenge} form={form} /></>}
    </form></div>
}
