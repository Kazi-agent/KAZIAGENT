import { useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { api } from '../lib/api'
import { useApp, useLoad } from '../lib/app'
import { Loaded, Empty, Title, Badge, badgeTone, MaskedContact, ContactCard, Alert, Pager, Message, Submit, useForm, kes } from '../lib/ui'
import { PaymentForm, ReportButton, AccountData } from '../lib/shared-pages'
import { EmployeeFields, CvField, toFormData } from './Auth'

const JobGrid = ({ jobs }) => <div className="grid gap-4 sm:grid-cols-2">{jobs.map((j) => <Link key={j.id} to={`/employee/job/${j.id}`} className="card block hover:border-green-700">
  <Badge tone={badgeTone(j.badge)}>{j.badge}</Badge>
  <h3 className="mt-2 text-lg font-bold">{j.title}</h3><p className="text-neutral-600">{j.town} · {j.jobType}</p><p className="font-semibold text-green-800">{kes(j.salary)} / month</p>
</Link>)}</div>
const TONES = { ACTIVE: 'green', PENDING: 'amber', FREE: 'gray', EXPIRED: 'red' }
const Rejected = ({ payment, access }) => payment?.status === 'REJECTED' && access !== 'ACTIVE' ? <Alert>Your last payment was not approved: {payment.rejectReason} <Link className="font-bold underline" to="/employee/pay">Submit again</Link></Alert> : null

export function Dashboard() {
  const state = useLoad('/employee/dashboard')
  const { meta } = useApp()
  return <Loaded state={state}>{(d) => <>
    <Title>Welcome {d.name}</Title>
    <Rejected payment={d.payment} access={d.access.status} />
    <div className="mb-6 grid gap-4 sm:grid-cols-2">
      <div className="card"><p className="text-sm text-neutral-500">Profile Completeness</p><p className="text-2xl font-bold">{d.completeness}%</p>
        <div className="mt-2 h-2 rounded-full bg-neutral-200"><div className="h-2 rounded-full bg-green-700" style={{ width: `${d.completeness}%` }} /></div><Link className="mt-2 inline-block text-sm font-semibold text-green-800 underline" to="/employee/profile">Edit profile</Link></div>
      <div className="card"><p className="text-sm text-neutral-500">Subscription Status</p>
        {meta.employeeFeeEnabled ? <><div className="mt-1"><Badge tone={TONES[d.access.status]}>{d.access.status}</Badge></div>
          <p className="mt-2 text-sm text-neutral-600">{d.access.status === 'ACTIVE' ? `Active until ${new Date(d.access.endsAt).toLocaleDateString('en-KE')}` : d.access.status === 'PENDING' ? 'Waiting For Approval' : 'Pay when you are ready to apply.'}</p></> : <p className="mt-1 font-bold">Applying is free</p>}</div>
    </div>
    <h2 className="mb-3 text-xl font-bold">Jobs For You</h2>
    {d.jobs.length ? <JobGrid jobs={d.jobs} /> : <Empty>No matching jobs yet. Add more skills to your profile, or <Link className="font-semibold underline" to="/employee/jobs">browse all jobs</Link>.</Empty>}
  </>}</Loaded>
}

export function Browse() {
  const [params, setParams] = useSearchParams()
  const [text, setText] = useState(params.get('search') || '')
  const state = useLoad(`/employee/jobs?${new URLSearchParams({ search: params.get('search') || '', page: params.get('page') || 1 })}`)
  return <><Title>Browse All Jobs</Title>
    <form className="mb-4 flex gap-2" onSubmit={(e) => { e.preventDefault(); setParams(text ? { search: text } : {}) }}><input aria-label="Search jobs" className="input" placeholder="Title, town or skill" value={text} onChange={(e) => setText(e.target.value)} /><button className="btn-primary">Search</button></form>
    <Loaded state={state}>{(d) => <>{d.jobs.length ? <JobGrid jobs={d.jobs} /> : <Empty>No jobs found.</Empty>}<Pager page={d.page} hasMore={d.hasMore} onPage={(page) => setParams({ ...Object.fromEntries(params), page })} /></>}</Loaded></>
}

export function JobDetails() {
  const { id } = useParams()
  const nav = useNavigate()
  const { meta } = useApp()
  const state = useLoad(`/employee/jobs/${id}`)
  const form = useForm({})
  const apply = form.submit(async () => {
    const r = await api(`/employee/jobs/${id}/apply`, { method: 'POST' })
    if (r.result === 'PAY') return nav('/employee/pay')
    state.reload()
    return r.result === 'WAITING' ? 'Saved. Your application is sent once your payment is approved.' : 'Application sent.'
  })
  return <Loaded state={state}>{(d) => {
    const j = d.job, active = d.access.status === 'ACTIVE'
    return <div className="mx-auto max-w-2xl"><Rejected payment={d.payment} access={d.access.status} />
      <article className="card space-y-4">
        <div><Badge tone={badgeTone(j.badge)}>{j.badge}</Badge><h1 className="mt-2 text-2xl font-bold">{j.title}</h1><p className="text-neutral-600">{j.town} · {j.jobType}</p></div>
        <section><h2 className="font-bold">Salary</h2><p>{kes(j.salary)} / month</p></section>
        <section><h2 className="font-bold">Description</h2><p className="whitespace-pre-line break-words">{j.description}</p></section>
        <section><h2 className="font-bold">Requirements</h2><div className="my-1 flex flex-wrap gap-2">{j.requirements.map((s) => <Badge key={s} tone="gray">{s}</Badge>)}</div><p className="text-sm">{j.minExperience ? `${j.minExperience}+ years of experience` : 'No minimum experience'} · {j.positions} position(s) · Closes {j.closesOn}</p></section>
        <section><h2 className="font-bold">Location</h2><p>{j.town}</p></section>
        {d.unlocked ? <Link className="btn-primary w-full" to="/employee/unlocked">View Unlocked Employer Contact</Link> : <MaskedContact />}
        <Message form={form} />
        {!d.unlocked && (d.applied ? <><Alert type="ok">You have applied. Waiting for the other side to complete payment.</Alert><button className="btn-light w-full" disabled>Waiting for the other side to complete payment</button></>
          : !j.open ? <Alert type="info">This job is closed.</Alert>
          : d.access.status === 'PENDING' && d.saved ? <button className="btn-light w-full" disabled>Waiting For Approval</button>
          : <form onSubmit={apply}><Submit form={form}>{active || !meta.employeeFeeEnabled ? 'Apply For This Job' : d.access.status === 'PENDING' ? 'Save This Job While You Wait' : `Apply For This Job - KES ${meta.employeeFee}`}</Submit></form>)}
        <ReportButton targetType="job" targetId={j.id} label="Report this job" />
      </article></div>
  }}</Loaded>
}

export function Pay() {
  const state = useLoad('/employee/payment')
  const { meta } = useApp()
  return <><Title>Job Seeker Payment</Title><Loaded state={state}>{(d) => {
    if (!meta.employeeFeeEnabled) return <Empty>No payment is needed.</Empty>
    if (d.access.status === 'ACTIVE') return <Empty><p className="mb-3">Your access is active. You can apply to jobs.</p><Link className="btn-primary" to="/employee/dashboard">See Jobs For You</Link></Empty>
    if (d.access.status === 'PENDING') return <Empty><Badge tone="amber">Waiting For Approval</Badge><p className="my-3">Payment received. We will confirm shortly.</p><button className="btn-light" onClick={state.reload}>Check again</button></Empty>
    return <><Rejected payment={d.payment} access={d.access.status} /><PaymentForm amount={meta.employeeFee} endpoint="/employee/payment" onDone={state.reload} gets={`${meta.employeeDays} days of access from approval, to apply to any open job.`} /></>
  }}</Loaded></>
}

export function Matches() {
  const state = useLoad('/employee/matches')
  return <><Title sub="Employer contacts appear here after both sides are approved.">My Applications</Title><Loaded state={state}>{(d) => d.matches.length === 0 ? <Empty>You have not applied to any job yet.</Empty> : <div className="space-y-4">{d.matches.map((m) => <div key={m.id} className="card">
    <Link className="text-lg font-bold underline-offset-2 hover:underline" to={`/employee/job/${m.jobId}`}>{m.title}</Link><p className="text-neutral-600">Job Location: {m.location}</p>
    {m.unlocked ? <><h3 className="mt-3 font-bold text-green-800">Employer Contact Unlocked</h3><ContactCard contact={m.contact} /><p className="mt-2 text-sm">Employer will contact you. You can also call them directly.</p><ReportButton targetType="user" targetId={m.reportId} label="Report this employer" /></>
      : <div className="mt-3 space-y-2"><MaskedContact /><button className="btn-light w-full" disabled>{m.expired ? 'Contact access has ended' : m.closed ? 'This job is closed' : 'Waiting for the other side to complete payment'}</button></div>}
  </div>)}</div>}</Loaded></>
}

export function Profile() {
  const state = useLoad('/employee/profile')
  return <div className="mx-auto max-w-lg"><Title>My Profile</Title><Loaded state={state}>{(d) => <ProfileForm initial={d.profile} />}</Loaded><AccountData /></div>
}
function ProfileForm({ initial }) {
  const form = useForm(initial)
  const [file, setFile] = useState(null)
  return <form className="card space-y-4" noValidate onSubmit={form.submit(async (v) => (await api('/employee/profile', { method: 'PUT', body: toFormData(v, file) })).message)}>
    <Message form={form} /><EmployeeFields form={form} /><CvField label="Replace CV (optional)" onFile={setFile} error={form.fields.cv} /><Message form={form} /><Submit form={form}>Save Profile</Submit>
  </form>
}
