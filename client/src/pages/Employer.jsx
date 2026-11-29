import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api } from '../lib/api'
import { useApp, useLoad } from '../lib/app'
import { Loaded, Empty, Title, Badge, badgeTone, MaskedContact, ContactCard, Alert, Field, SkillsInput, Message, Submit, useForm, kes, date } from '../lib/ui'
import { PaymentForm, ReportButton, AccountData } from '../lib/shared-pages'

export function Dashboard() {
  const state = useLoad('/employer/dashboard')
  const list = useLoad('/employer/applicants')
  return <Loaded state={state}>{(d) => <>
    <Title action={<Link className="btn-primary" to="/employer/post-job">Post a Job</Link>}>Welcome {d.name}</Title>
    {!d.approved && <Alert type="info">Your first job will be checked by our team before it goes live.</Alert>}
    <div className="mb-6 grid grid-cols-3 gap-3">{[['Jobs', d.stats.jobs, '/employer/jobs'], ['Applicants', d.stats.applicants, '/employer/applicants'], ['Unlocked', d.stats.unlocked, '/employer/unlocked']].map(([l, v, to]) => <Link key={l} to={to} className="card text-center"><p className="text-2xl font-bold">{v}</p><p className="text-sm text-neutral-600">{l}</p></Link>)}</div>
    <h2 className="mb-3 text-xl font-bold">Applicants Who Qualify</h2>
    <Loaded state={list}>{(x) => <ApplicantList items={x.applicants.filter((a) => a.qualifies).slice(0, 5)} empty="No qualified applicants yet. They appear here after they apply to your job." />}</Loaded>
  </>}</Loaded>
}

function ApplicantList({ items, empty, onChange }) {
  const form = useForm({})
  const { meta } = useApp()
  if (!items.length) return <Empty>{empty}</Empty>
  return <div className="space-y-4"><Message form={form} />{items.map((a) => {
    const status = a.payment?.status
    return <div key={a.applicationId} className="card">
      <div className="flex flex-wrap items-center justify-between gap-2"><b className="text-lg">{a.reference}</b><Badge tone={badgeTone(a.badge)}>{a.badge}</Badge></div>
      <p className="text-sm text-neutral-600">For: {a.jobTitle}</p>
      <p className="mt-2 text-sm">{a.town} · {a.experienceYears} years experience · {a.education}</p>
      <div className="my-2 flex flex-wrap gap-2">{a.skills.map((s) => <Badge key={s} tone="gray">{s}</Badge>)}</div>
      {a.unlocked ? <Link className="btn-primary w-full" to="/employer/unlocked">View Unlocked Contact</Link> : <>
        <MaskedContact /><p className="my-2 text-sm text-neutral-500">CV: Locked</p>
        {a.declined ? <Badge tone="gray">Declined</Badge> : a.expired ? <Badge tone="gray">Contact access has ended</Badge> : !a.jobOpen ? <Badge tone="gray">Job closed</Badge>
          : status === 'PENDING' ? <button className="btn-light w-full" disabled>Waiting For Approval</button>
          : status === 'APPROVED' ? <button className="btn-light w-full" disabled>Waiting for the other side to complete payment</button>
          : <>{status === 'REJECTED' && <Alert>Payment not approved: {a.payment.rejectReason}</Alert>}<div className="flex flex-wrap gap-2"><Link className="btn-primary flex-1" to={`/employer/pay/${a.applicationId}`}>Unlock This Applicant - KES {meta.employerFee}</Link>
            {onChange && <button className="btn-light" disabled={form.busy} onClick={form.submit(async () => { if (!confirm('Decline this applicant?')) return; await api(`/employer/applicants/${a.applicationId}/decline`, { method: 'POST' }); onChange() })}>Decline</button>}</div></>}
      </>}
    </div>
  })}</div>
}

export function Applicants() {
  const state = useLoad('/employer/applicants')
  return <><Title>Applicants</Title><Loaded state={state}>{(d) => {
    const yes = d.applicants.filter((a) => a.qualifies), other = d.applicants.filter((a) => !a.qualifies)
    return <><h2 className="mb-3 text-xl font-bold">Applicants Who Qualify</h2><ApplicantList items={yes} empty="No qualified applicants yet." onChange={state.reload} />
      {other.length > 0 && <><h2 className="mb-3 mt-8 text-xl font-bold">Other Applicants</h2><ApplicantList items={other} onChange={state.reload} /></>}</>
  }}</Loaded></>
}

export function PayApplicant() {
  const { applicantId } = useParams()
  const state = useLoad(`/employer/applicants/${encodeURIComponent(applicantId)}`)
  const { meta } = useApp()
  return <><Title>Unlock Applicant</Title><Loaded state={state}>{({ applicant: a }) => {
    const back = <Link className="btn-primary mt-3" to="/employer/applicants">Back to applicants</Link>
    if (a.unlocked) return <Empty><p>This applicant is unlocked.</p><Link className="btn-primary mt-3" to="/employer/unlocked">View contact</Link></Empty>
    if (a.payment?.status === 'PENDING') return <Empty><Badge tone="amber">Waiting For Approval</Badge><p className="my-3">Payment received. We will confirm shortly.</p><button className="btn-light mr-2" onClick={state.reload}>Check again</button>{back}</Empty>
    if (a.payment?.status === 'APPROVED') return <Empty><p>Your payment is approved. Waiting for the other side to complete payment.</p>{back}</Empty>
    if (a.expired || a.declined || !a.jobOpen) return <Empty><p>This applicant is not available.</p>{back}</Empty>
    return <><p className="mb-4 text-center"><b>{a.reference}</b> for {a.jobTitle}</p>{a.payment?.status === 'REJECTED' && <Alert>Payment not approved: {a.payment.rejectReason}</Alert>}
      <PaymentForm amount={meta.employerFee} endpoint={`/employer/applicants/${a.applicationId}/pay`} onDone={state.reload} gets={`The contact and CV of this one applicant for this job, for ${meta.unlockDays} days from unlock.`} /></>
  }}</Loaded></>
}

export function Unlocked() {
  const state = useLoad('/employer/unlocked')
  const form = useForm({})
  const download = (id) => form.submit(async () => { const { url } = await api(`/employer/applicants/${id}/cv`); window.location.assign(url) })
  return <><Title sub="Contact this person directly on phone / WhatsApp. KaziAgent does not provide chat.">Unlocked Contact</Title><Message form={form} />
    <Loaded state={state}>{(d) => d.contacts.length === 0 ? <Empty>No unlocked contacts yet.</Empty> : <div className="space-y-4">{d.contacts.map((c) => <div key={c.applicationId} className="card">
      <p className="text-sm text-neutral-600">{c.jobTitle} · Access until {date(c.expiresAt)}</p>
      <ContactCard contact={c.contact}><button className="btn-light" onClick={download(c.applicationId)}>Download CV</button></ContactCard>
      <p className="mt-2 text-sm">Town: {c.contact.town}</p><p className="text-sm">Skills: {c.contact.skills.join(', ')}</p>
      <p className="mt-2 text-sm font-medium">Contact this person directly on phone / WhatsApp. KaziAgent does not provide chat.</p>
      <ReportButton targetType="user" targetId={c.reportId} label="Report this person" /></div>)}</div>}</Loaded></>
}

const kenyaDay = (plus) => new Date(Date.now() + 3 * 3600_000 + plus * 86400_000).toISOString().slice(0, 10)
function JobForm({ initial, id }) {
  const { meta } = useApp()
  const nav = useNavigate()
  const form = useForm(initial)
  return <form className="card space-y-4" noValidate onSubmit={form.submit(async (v) => { const r = await api(id ? `/employer/jobs/${id}` : '/employer/jobs', { method: id ? 'PUT' : 'POST', body: v }); nav('/employer/jobs', { state: { message: r.message } }) })}>
    <Message form={form} />
    <Field label="Job Title" {...form.bind('title')} />
    <Field label="Description" as="textarea" rows={6} hint="Do not include company names, phone numbers, emails or links." {...form.bind('description')} />
    <SkillsInput label="Skills Needed" value={form.values.skills} error={form.fields.skills} onChange={(skills) => form.setValues((v) => ({ ...v, skills }))} />
    <Field label="Town / County" as="select" options={meta.counties} {...form.bind('town')} />
    <Field label="Salary (KES per month)" type="number" min="1" {...form.bind('salary')} />
    <Field label="Job Type" as="select" options={meta.jobTypes} {...form.bind('jobType')} />
    <Field label="Experience needed (years)" type="number" min="0" {...form.bind('minExperience')} />
    <Field label="Number of positions" type="number" min="1" {...form.bind('positions')} />
    <Field label="Closing date" type="date" min={kenyaDay(0)} max={kenyaDay(30)} {...form.bind('closesOn')} />
    <Message form={form} />
    <Submit form={form}>{id ? 'Save Job' : 'Post Job'}</Submit>
  </form>
}
export const PostJob = () => <div className="mx-auto max-w-lg"><Title>Post a Job</Title><JobForm initial={{ title: '', description: '', skills: [], town: '', salary: '', jobType: '', minExperience: 0, positions: 1, closesOn: kenyaDay(14) }} /></div>
export function EditJob() {
  const { id } = useParams()
  const state = useLoad(`/employer/jobs/${encodeURIComponent(id)}`)
  return <div className="mx-auto max-w-lg"><Title>Edit Job</Title><Loaded state={state}>{(d) => <JobForm id={id} initial={d.job} />}</Loaded></div>
}

const STATUS = { OPEN: ['Live', 'green'], PENDING_REVIEW: ['In review', 'amber'], CLOSED: ['Closed', 'gray'], HIDDEN: ['Removed', 'red'] }
export function Jobs() {
  const state = useLoad('/employer/jobs')
  const form = useForm({})
  const [flash] = useState(() => window.history.state?.usr?.message)
  return <><Title action={<Link className="btn-primary" to="/employer/post-job">Post a Job</Link>}>My Jobs</Title><Alert type="ok">{flash}</Alert><Message form={form} />
    <Loaded state={state}>{(d) => d.jobs.length === 0 ? <Empty>You have not posted any jobs yet.</Empty> : <div className="space-y-4">{d.jobs.map((j) => {
      const expired = j.status === 'OPEN' && j.closesOn < kenyaDay(0)
      return <div key={j.id} className="card"><div className="flex justify-between gap-2"><b className="text-lg">{j.title}</b><Badge tone={expired ? 'gray' : STATUS[j.status][1]}>{expired ? 'Expired' : STATUS[j.status][0]}</Badge></div>
        <p className="text-sm text-neutral-600">{j.town} · {kes(j.salary)} · {j.applicants} applicant(s) · Closes {j.closesOn}</p>
        {['OPEN', 'PENDING_REVIEW'].includes(j.status) && <div className="mt-3 flex gap-2"><Link className="btn-light" to={`/employer/jobs/${j.id}/edit`}>Edit</Link><button className="btn-danger" disabled={form.busy} onClick={form.submit(async () => { if (!confirm('Close this job? This cannot be undone.')) return; const r = await api(`/employer/jobs/${j.id}/close`, { method: 'POST' }); state.reload(); return r.message })}>Close job</button></div>}
      </div>
    })}</div>}</Loaded></>
}

export function Profile() {
  const state = useLoad('/employer/profile')
  return <div className="mx-auto max-w-lg"><Title sub="Changing the company name sends your account for review again.">Company Profile</Title><Loaded state={state}>{(d) => <ProfileForm initial={d.profile} />}</Loaded><AccountData /></div>
}
function ProfileForm({ initial }) {
  const { meta } = useApp()
  const form = useForm(initial)
  return <form className="card space-y-4" noValidate onSubmit={form.submit(async (v) => (await api('/employer/profile', { method: 'PUT', body: v })).message)}>
    <Message form={form} /><Field label="Company Name" {...form.bind('companyName')} /><Field label="Contact Person" {...form.bind('contactPerson')} /><Field label="Phone" type="tel" {...form.bind('phone')} /><Field label="Town / County" as="select" options={meta.counties} {...form.bind('town')} /><Submit form={form}>Save Profile</Submit></form>
}
