import { lazy, Suspense, useEffect, useState } from 'react'
import { Link, NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { api } from './lib/api'
import { useApp, home } from './lib/app'
import { ErrorBoundary, NotFound, date } from './lib/ui'
import { Home, Policy } from './pages/Public'
import { Register, RegisterForm, Login, VerifyOtp, Forgot } from './pages/Auth'

const area = (load) => (name) => lazy(() => load().then((m) => ({ default: m[name] })))
const worker = area(() => import('./pages/Employee'))
const boss = area(() => import('./pages/Employer'))
const admin = area(() => import('./pages/Admin'))
const ROUTES = {
  employee: { dashboard: worker('Dashboard'), jobs: worker('Browse'), 'job/:id': worker('JobDetails'), pay: worker('Pay'), unlocked: worker('Matches'), profile: worker('Profile') },
  employer: { dashboard: boss('Dashboard'), 'post-job': boss('PostJob'), jobs: boss('Jobs'), 'jobs/:id/edit': boss('EditJob'), applicants: boss('Applicants'), 'pay/:applicantId': boss('PayApplicant'), unlocked: boss('Unlocked'), profile: boss('Profile') },
  admin: { dashboard: admin('Dashboard'), payments: admin('Payments'), users: admin('Users'), jobs: admin('Jobs'), reports: admin('Reports'), logs: admin('Logs') },
}
const MENU = {
  employee: [['dashboard', 'Home'], ['jobs', 'Browse'], ['unlocked', 'Applications'], ['pay', 'Payment'], ['profile', 'Profile']],
  employer: [['dashboard', 'Home'], ['jobs', 'My Jobs'], ['applicants', 'Applicants'], ['unlocked', 'Unlocked'], ['profile', 'Profile']],
  admin: [['dashboard', 'Home'], ['payments', 'Payments'], ['users', 'Users'], ['jobs', 'Jobs'], ['reports', 'Reports'], ['logs', 'Logs']],
}

function Notifications() {
  const [items, setItems] = useState([])
  const [open, setOpen] = useState(false)
  const { pathname } = useLocation()
  useEffect(() => { api('/account/notifications').then((d) => setItems(d.notifications)).catch(() => {}); setOpen(false) }, [pathname])
  const unread = items.filter((n) => !n.readAt).length
  const toggle = () => {
    setOpen(!open)
    if (!open && unread) api('/account/notifications/read', { method: 'POST' }).then(() => setTimeout(() => setItems((x) => x.map((n) => ({ ...n, readAt: n.readAt || new Date().toISOString() }))), 3000)).catch(() => {})
  }
  return <div className="relative">
    <button className="relative min-h-11 cursor-pointer rounded-lg px-2 text-sm font-semibold" aria-expanded={open} onClick={toggle}>Alerts{unread > 0 && <span className="ml-1 rounded-full bg-green-500 px-1.5 text-xs text-black">{unread}</span>}</button>
    {open && <div className="fixed inset-x-3 top-16 z-30 max-h-[70vh] overflow-y-auto rounded-xl border border-neutral-200 bg-white p-2 text-neutral-900 shadow-xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-12 sm:w-80">
      {items.length === 0 ? <p className="p-3 text-sm">No notifications yet.</p> : items.map((n) => <div key={n.id} className={`border-b border-neutral-100 p-2 text-sm ${n.readAt ? '' : 'bg-green-50'}`}><p>{n.message}</p><p className="text-xs text-neutral-500">{date(n.createdAt)}</p></div>)}
    </div>}
  </div>
}

function Layout({ children }) {
  const { user, meta, signOut } = useApp()
  const { pathname, hash } = useLocation()
  useEffect(() => { if (hash) document.querySelector(hash)?.scrollIntoView(); else window.scrollTo(0, 0) }, [pathname, hash])
  return <div className="flex min-h-screen flex-col">
    <header className="bg-black text-white">
      <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-2 px-4">
        <Link to={user ? home(user) : '/'} className="text-xl font-extrabold">Kazi<span className="text-green-400">Agent</span></Link>
        <nav className="flex items-center gap-1 text-sm font-semibold sm:gap-3">
          {user ? <><Notifications /><button className="min-h-11 cursor-pointer px-2" onClick={signOut}>Log out</button></> : <><a className="hidden px-2 sm:block" href="/#how">How It Works</a><a className="hidden px-2 sm:block" href="/#pricing">Pricing</a><Link className="flex min-h-11 items-center px-2" to="/login">Log in</Link><Link className="btn-primary" to="/register">Sign up</Link></>}
        </nav>
      </div>
      {user && <nav aria-label="Sections" className="bg-green-950"><div className="mx-auto flex max-w-5xl overflow-x-auto px-2">{MENU[user.role].map(([to, label]) => <NavLink key={to} to={`/${user.role}/${to}`} end className={({ isActive }) => `flex min-h-11 items-center whitespace-nowrap border-b-2 px-3 text-sm font-semibold ${isActive ? 'border-green-400 text-white' : 'border-transparent text-green-200'}`}>{label}</NavLink>)}</div></nav>}
    </header>
    <main className={pathname === '/' ? 'flex-1' : 'mx-auto w-full max-w-5xl flex-1 px-4 py-6'}>{children}</main>
    <footer className="bg-black px-4 py-8 text-center text-sm text-neutral-400">
      <div className="mb-3 flex flex-wrap justify-center gap-5">{[['/terms', 'Terms'], ['/privacy', 'Privacy'], ['/refunds', 'Refunds'], ['/support', 'Support']].map(([to, l]) => <Link key={to} className="hover:text-white" to={to}>{l}</Link>)}</div>
      <p>KaziAgent · Buy Goods Till {meta.till} · Never pay an employer to get a job.</p>
    </footer>
  </div>
}

function Guard({ role, children }) {
  const { user } = useApp()
  if (!user) return <Navigate to="/login" replace />
  return user.role === role ? children : <Navigate to={home(user)} replace />
}

export default function App() {
  const { pathname } = useLocation()
  return <Layout>
    <ErrorBoundary key={pathname}><Suspense fallback={<p className="py-10 text-center text-neutral-500" role="status">Loading…</p>}>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/register" element={<Register />} />
        <Route path="/register/employee" element={<RegisterForm key="w" role="employee" />} />
        <Route path="/register/employer" element={<RegisterForm key="b" role="employer" />} />
        <Route path="/login" element={<Login />} />
        <Route path="/verify-email-otp" element={<VerifyOtp />} />
        <Route path="/forgot-password" element={<Forgot />} />
        {['terms', 'privacy', 'refunds', 'support'].map((p) => <Route key={p} path={`/${p}`} element={<Policy page={p} />} />)}
        {Object.entries(ROUTES).flatMap(([role, pages]) => Object.entries(pages).map(([path, Page]) => <Route key={role + path} path={`/${role}/${path}`} element={<Guard role={role}><Page /></Guard>} />))}
        <Route path="*" element={<NotFound />} />
      </Routes>
    </Suspense></ErrorBoundary>
  </Layout>
}
