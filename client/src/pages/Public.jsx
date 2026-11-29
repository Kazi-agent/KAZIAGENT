import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useApp, useLoad, home } from '../lib/app'
import { Loaded, Empty, Field, Pager, Title, Alert, kes } from '../lib/ui'

export function Home() {
  const { meta, user } = useApp()
  const [params, setParams] = useSearchParams()
  const [form, setForm] = useState({ title: params.get('title') || '', town: params.get('town') || '', skill: params.get('skill') || '' })
  const page = Number(params.get('page')) || 1
  const jobs = useLoad(`/jobs?${new URLSearchParams({ title: params.get('title') || '', town: params.get('town') || '', skill: params.get('skill') || '', page })}`)
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })
  const view = (id) => user ? (user.role === 'employee' ? `/employee/job/${id}` : home(user)) : `/register/employee?job=${id}`
  return <>
    <section className="bg-gradient-to-br from-green-950 via-green-900 to-black text-white">
      <div className="mx-auto max-w-5xl px-4 py-12 sm:py-20">
        <p className="mb-3 text-sm font-semibold uppercase tracking-widest text-green-300">Jobs across Kenya</p>
        <h1 className="max-w-3xl text-3xl font-extrabold leading-tight sm:text-5xl">We find the job. We find the worker. <span className="text-green-400">You just hire.</span></h1>
        <form className="mt-8 grid gap-3 rounded-2xl bg-white p-4 text-neutral-900 shadow-xl sm:grid-cols-4 sm:items-end" onSubmit={(e) => { e.preventDefault(); setParams(Object.fromEntries(Object.entries(form).filter(([, v]) => v))); document.getElementById('jobs').scrollIntoView() }}>
          <Field label="Job Title" placeholder="e.g. Driver" value={form.title} onChange={set('title')} />
          <Field label="Town / County" as="select" options={meta.counties} value={form.town} onChange={set('town')} />
          <Field label="Skill" placeholder="e.g. Networking" value={form.skill} onChange={set('skill')} />
          <button className="btn-primary">Search Jobs</button>
        </form>
      </div>
    </section>
    <section id="jobs" className="mx-auto max-w-5xl scroll-mt-4 px-4 py-10">
      <h2 className="mb-4 text-2xl font-bold">Latest jobs</h2>
      <Loaded state={jobs}>{(d) => d.jobs.length === 0 ? <Empty>No jobs match your search yet. Try a different town or skill.</Empty> : <>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{d.jobs.map((j) => <article key={j.id} className="card flex flex-col">
          <h3 className="text-lg font-bold">{j.title}</h3>
          <p className="mt-1 text-neutral-600">{j.town} · {j.jobType}</p>
          <p className="mt-1 font-semibold text-green-800">{kes(j.salary)} / month</p>
          <div aria-hidden="true" className="my-3 space-y-2 blur-[3px]">{['w-full', 'w-5/6', 'w-2/3'].map((w) => <div key={w} className={`h-2.5 rounded bg-neutral-300 ${w}`} />)}</div>
          <Link className="btn-dark mt-auto" to={view(j.id)}>View This Job</Link>
        </article>)}</div>
        <Pager page={d.page} hasMore={d.hasMore} onPage={(p) => setParams({ ...Object.fromEntries(params), page: p })} />
      </>}</Loaded>
    </section>
    <section id="how" className="bg-white py-12"><div className="mx-auto max-w-5xl px-4">
      <h2 className="mb-6 text-2xl font-bold">How It Works</h2>
      <ol className="grid gap-4 sm:grid-cols-4">{[['Create your profile', 'Workers add skills and a CV. Employers add their company and post jobs.'], ['See the right matches', 'Jobs For You and Applicants Who Qualify appear automatically.'], ['Pay through the till', `Pay with M-Pesa to Till ${meta.till}. We confirm each payment.`], ['Call or WhatsApp', 'Once the match is unlocked, you talk directly. There is no in-app chat.']].map(([h, t], i) => <li key={h} className="card"><span className="flex size-9 items-center justify-center rounded-full bg-green-700 font-bold text-white">{i + 1}</span><h3 className="mt-3 font-bold">{h}</h3><p className="mt-1 text-sm text-neutral-600">{t}</p></li>)}</ol>
    </div></section>
    <section id="pricing" className="mx-auto max-w-5xl px-4 py-12">
      <h2 className="mb-6 text-2xl font-bold">Pricing</h2>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="card border-2 border-green-700"><h3 className="font-bold">Job Seeker</h3><p className="my-2 text-3xl font-extrabold">{meta.employeeFeeEnabled ? kes(meta.employeeFee) : 'Free'}</p><p className="text-neutral-600">{meta.employeeFeeEnabled ? `${meta.employeeDays} days of access. Apply to any open job.` : 'Apply to any open job.'}</p><Link className="btn-primary mt-4 w-full" to="/register/employee">Find a job</Link></div>
        <div className="card border-2 border-neutral-900"><h3 className="font-bold">Employer</h3><p className="my-2 text-3xl font-extrabold">{kes(meta.employerFee)}</p><p className="text-neutral-600">Unlock one applicant for one job, with {meta.unlockDays} days of contact access.</p><Link className="btn-dark mt-4 w-full" to="/register/employer">Hire a worker</Link></div>
      </div>
      <p className="mt-4 text-center">M-Pesa Buy Goods Till <b className="font-mono">{meta.till}</b> ({meta.businessName})</p>
      <div className="mt-4"><Alert type="info">Never pay an employer to get a job. Pay KaziAgent only through Till {meta.till}.</Alert></div>
    </section>
  </>
}

const POLICIES = {
  terms: ['Terms of Use', [['Using KaziAgent', 'You must be 18 or older and give true information. Job seekers and employers contact each other outside the app after a match is unlocked.'], ['No guarantee', 'KaziAgent does not guarantee a job, interview, reply or the quality of any worker or employer. Check each other carefully before agreeing to work.'], ['Fair use', 'Fake jobs, asking workers for money, discrimination, and hiding contact details in posts or profiles are not allowed. Accounts that do this may be suspended.']]],
  privacy: ['Privacy Policy', [['What we collect', 'Your name, phone, email, location, work details, CV (job seekers), company details (employers), payment phone and M-Pesa code, and security records.'], ['Automated processing', 'Your profile and the words in your CV are processed automatically by KaziAgent to suggest jobs and to order and label applicants. Skills, county, experience and salary are used. This version does not send your CV to an outside matching provider. Suggestions never permanently reject you, and you can ask for a person to review a result through the Support page.'], ['Who sees your details', 'An employer sees your skills, county, experience and education before unlock. Your name, contact and CV are shown only after the required payments are approved. Our hosting, storage and email providers process data to run the service. Authorised administrators can see data needed to run it.'], ['Your choices', 'You can view and correct your profile, download your data, and delete your account from your Profile page. Payment records may be kept where the law requires.'], ['Retention', 'Security and system logs are removed after a set period (90 days by default).']]],
  refunds: ['Refund Policy', [['When we refund', 'A confirmed payment is flagged for refund when a job closes or is removed before an applicant you paid for is unlocked. Payments made in error can be reviewed by Support.'], ['What is not refunded', 'Job seeker access that is active but did not lead to a job, and unlocked contacts that did not lead to a hire.'], ['How', 'Refunds are sent manually. Access bought by a refunded payment ends.']]],
  support: ['Contact and Support', [['Need help?', 'For payment problems, locked accounts, refunds, a review of a job suggestion, or to report abuse, contact the KaziAgent team using the details below. You can also use the Report links inside the app.']]],
}
export function Policy({ page }) {
  const [title, sections] = POLICIES[page]
  const support = import.meta.env.VITE_SUPPORT_CONTACT
  return <div className="mx-auto max-w-2xl"><Title>{title}</Title>
    <Alert type="info">Draft text. It needs review by a qualified professional before launch.</Alert>
    <div className="card space-y-4">{sections.map(([h, t]) => <section key={h}><h2 className="font-bold">{h}</h2><p className="mt-1 text-neutral-700">{t}</p></section>)}
      {page === 'support' && <p className="font-semibold">{support || 'Support contact has not been set up yet.'}</p>}</div>
  </div>
}
