// Acceptance tests (prompt section 14). They run the real API against a real PostgreSQL database.
import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import JSZip from 'jszip'
import bcrypt from 'bcryptjs'

const { app } = await import('../src/app.js')
const { pool, q, one } = await import('../src/db.js')
const { outbox, flushQueue } = await import('../src/lib/mailer.js')
const { config } = await import('../src/config.js')
const { localDir } = await import('../src/lib/storage.js')

let server, base
before(async () => {
  if (!/_test(\?|$)/.test(config.databaseUrl)) throw new Error('Refusing to wipe a database whose name does not end in _test')
  await q('drop schema public cascade; create schema public')
  for (const f of fs.readdirSync(new URL('../migrations/', import.meta.url)).sort()) await q(fs.readFileSync(new URL('../migrations/' + f, import.meta.url), 'utf8'))
  await q("insert into users(role,email,password_hash,email_verified) values('admin','admin@test.co',$1,true)", [await bcrypt.hash('Admin1234', 10)])
  server = app.listen(0); base = `http://localhost:${server.address().port}/api`
})
after(async () => { server.close(); await pool.end(); fs.rmSync(localDir, { recursive: true, force: true }) })

async function api(method, url, { token, body, form } = {}) {
  const headers = { 'x-requested-with': 'kaziagent' }
  if (token) headers.authorization = `Bearer ${token}`
  if (body) headers['content-type'] = 'application/json'
  const res = await fetch(base + url, { method, headers, body: form || (body && JSON.stringify(body)) })
  return { status: res.status, cookie: res.headers.get('set-cookie'), ...(await res.json()) }
}
const codeFor = (email) => outbox.filter((m) => m.to === email && /Your code is/.test(m.body)).at(-1).body.match(/\d{6}/)[0]
const tick = () => new Promise((r) => setTimeout(r, 150))
async function verify(email, challenge) { await tick(); return api('POST', '/auth/otp/verify', { body: { challenge, code: codeFor(email) } }) }

export async function docx(text, extra = {}) {
  const zip = new JSZip()
  zip.file('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>')
  zip.file('word/document.xml', `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:body></w:document>`)
  for (const [k, v] of Object.entries(extra)) zip.file(k, v)
  return zip.generateAsync({ type: 'nodebuffer' })
}
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
async function employeeForm(email, file, name = 'cv.docx', type = DOCX, over = {}) {
  const f = new FormData()
  const data = { fullName: 'Jane Wanjiru', phone: '0712345678', email, password: 'Secret123', town: 'Vihiga', expectedSalary: '20000', skills: '["Networking","CCTV Installation"]', experienceYears: '3', education: 'Diploma', jobType: 'Full Time', acceptTerms: 'true', adult: 'true', ...over }
  for (const [k, v] of Object.entries(data)) f.set(k, v)
  f.set('cv', new Blob([file || await docx('Skills: networking, phone repair')], { type }), name)
  return f
}
async function newEmployee(email, over) {
  const r = await api('POST', '/auth/register/employee', { form: await employeeForm(email, undefined, 'cv.docx', DOCX, over) })
  assert.equal(r.status, 201, r.message)
  return (await verify(email, r.challenge)).token
}
async function newEmployer(email, companyName) {
  const r = await api('POST', '/auth/register/employer', { body: { companyName, contactPerson: 'Peter Otieno', phone: '0722000111', email, password: 'Secret123', town: 'Vihiga', acceptTerms: true } })
  assert.equal(r.status, 201, r.message)
  return (await verify(email, r.challenge)).token
}
const closing = () => new Date(Date.now() + 10 * 86400_000).toISOString().slice(0, 10)
const jobBody = (over = {}) => ({ title: 'ICT Technician', description: 'Install and maintain office networks and cameras. Salary 30,000 - 40,000.', skills: ['Networking', 'CCTV Installation'], town: 'Vihiga', salary: 35000, jobType: 'Full Time', minExperience: 2, positions: 1, closesOn: closing(), ...over })
let n = 0
const mpesa = () => 'QK7X' + String(++n).padStart(6, '0')
const pay = (amount, code = mpesa()) => ({ phone: '0712345678', mpesaCode: code, amount })
const pendingFor = async (admin, code) => (await api('GET', '/admin/payments?status=PENDING', { token: admin })).payments.find((p) => p.mpesaCode === code)
const approve = (admin, id) => api('POST', `/admin/payments/${id}/approve`, { token: admin, body: { checked: true } })
const count = async (sql, p) => Number((await one(`select count(*) c from ${sql}`, p)).c)

let admin, boss, boss2, jane, john, jobId, job2Id, appId

test('setup: accounts and an approved job', async () => {
  const login = await api('POST', '/auth/login', { body: { email: 'admin@test.co', password: 'Admin1234' } })
  assert.equal(login.token, undefined, 'no session before OTP')
  admin = (await verify('admin@test.co', login.challenge)).token
  boss = await newEmployer('boss@test.co', 'Mbale Digital Ltd')
  boss2 = await newEmployer('other@test.co', 'Luanda Traders')
  jane = await newEmployee('jane@test.co')
  john = await newEmployee('john@test.co', { fullName: 'John Barasa' })
  await api('POST', '/employer/jobs', { token: boss, body: jobBody() })
  jobId = (await api('GET', '/employer/jobs', { token: boss })).jobs[0].id
  assert.equal((await api('GET', '/jobs')).jobs.length, 0, 'new employer job waits for review')
  assert.equal((await api('POST', `/admin/jobs/${jobId}/approve`, { token: admin, body: { reason: 'Checked' } })).status, 200)
  assert.equal((await api('GET', '/jobs?town=vihiga&skill=network&title=ict')).jobs.length, 1)
})

test('1. public and locked responses leak nothing', async () => {
  const pub = await api('GET', '/jobs')
  assert.deepEqual(Object.keys(pub.jobs[0]).sort(), ['id', 'jobType', 'salary', 'title', 'town'])
  const view = JSON.stringify(await api('GET', `/employee/jobs/${jobId}`, { token: jane }))
  for (const secret of ['Mbale Digital', 'Peter Otieno', '722000111', 'boss@test.co']) assert.ok(!view.includes(secret), secret)
  const dash = await api('GET', '/employee/dashboard', { token: jane })
  assert.equal(dash.jobs[0].badge, 'Best Fit')
  assert.ok(!/"(score|rank)"/.test(JSON.stringify(dash)))
  assert.equal((await api('POST', `/employee/jobs/${jobId}/apply`, { token: jane })).result, 'PAY')
  const code = mpesa()
  assert.equal((await api('POST', '/employee/payment', { token: jane, body: pay(100, code) })).message, 'Payment received. We will confirm shortly.')
  assert.equal((await api('GET', '/employer/applicants', { token: boss })).applicants.length, 0, 'not eligible until approved')
  await approve(admin, (await pendingFor(admin, code)).id)
  const list = await api('GET', '/employer/applicants', { token: boss })
  appId = list.applicants[0].applicationId
  const text = JSON.stringify(list)
  for (const secret of ['Jane', 'Wanjiru', '712345678', 'jane@test.co', '.docx', 'employee_id', 'employeeId']) assert.ok(!text.includes(secret), secret)
  assert.deepEqual((await api('GET', '/employer/unlocked', { token: boss })).contacts, [])
  assert.equal((await api('GET', `/employer/applicants/${appId}/cv`, { token: boss })).status, 403)
})

test('2. changing IDs and wrong roles are refused', async () => {
  for (const [m, u] of [['GET', `/employer/applicants/${appId}`], ['GET', `/employer/applicants/${appId}/cv`], ['GET', `/employer/jobs/${jobId}`]]) assert.equal((await api(m, u, { token: boss2 })).status, 404, u)
  assert.equal((await api('POST', `/employer/applicants/${appId}/pay`, { token: boss2, body: pay(500) })).status, 404)
  assert.equal((await api('GET', '/admin/stats', { token: jane })).status, 403)
  assert.equal((await api('GET', '/employer/applicants', { token: jane })).status, 403)
  assert.equal((await api('GET', '/employee/dashboard')).status, 401)
  assert.equal((await api('POST', '/auth/register/employer', { body: { role: 'admin' } })).status, 400)
})

test('3-5. one payment never unlocks; approval unlocks once, even if repeated at the same time', async () => {
  assert.equal(await count('unlocks'), 0, 'employee approval alone')
  const code = mpesa()
  assert.equal((await api('POST', `/employer/applicants/${appId}/pay`, { token: boss, body: pay(500, code) })).status, 201)
  assert.equal(await count('unlocks'), 0, 'pending employer payment')
  const id = (await pendingFor(admin, code)).id
  const results = await Promise.all([approve(admin, id), approve(admin, id), approve(admin, id)])
  assert.ok(results.every((r) => r.status === 200))
  assert.equal(await count('unlocks'), 1)
  assert.equal(await count("notifications where message like 'Good news%'"), 2)
  await flushQueue(); await flushQueue()
  assert.equal(outbox.filter((m) => /Good news/.test(m.body)).length, 2)
  const seen = (await api('GET', '/employer/unlocked', { token: boss })).contacts[0].contact
  assert.equal(seen.name, 'Jane Wanjiru'); assert.equal(seen.phone, '+254712345678')
  assert.equal((await api('GET', '/employee/matches', { token: jane })).matches[0].contact.name, 'Mbale Digital Ltd')
  const cv = await api('GET', `/employer/applicants/${appId}/cv`, { token: boss })
  const file = await fetch(base.replace('/api', '') + cv.url)
  assert.equal(file.status, 200)
})

test('4b. other approval order: employer first (employee fee re-approval)', async () => {
  // John applies while the fee is off, so only the employer payment is needed.
  config.employeeFeeEnabled = false
  assert.equal((await api('POST', `/employee/jobs/${jobId}/apply`, { token: john })).result, 'APPLIED')
  config.employeeFeeEnabled = true
  const a = await one("select a.id, a.employee_id from applications a join users u on u.id=a.employee_id where u.email='john@test.co'")
  // now give the application a PENDING source payment and approve the employer first
  const src = await one("insert into payments(user_id,purpose,amount,phone,mpesa_code) values($1,'SUBSCRIPTION',100,'+254712345678',$2) returning id", [a.employee_id, mpesa()])
  await q('update applications set source_payment_id=$2 where id=$1', [a.id, src.id])
  const boot = await one("insert into payments(user_id,purpose,application_id,amount,phone,mpesa_code) select j.employer_id,'UNLOCK',$1,500,'+254722000111',$2 from applications a join jobs j on j.id=a.job_id where a.id=$1 returning id", [a.id, mpesa()])
  await approve(admin, boot.id)
  assert.equal(await count('unlocks where application_id=$1', [a.id]), 0, 'employer approval alone')
  await approve(admin, src.id)
  assert.equal(await count('unlocks where application_id=$1', [a.id]), 1)
})

test('6. reused codes and wrong amounts are blocked', async () => {
  const mary = await newEmployee('mary@test.co')
  assert.equal((await api('POST', '/employee/payment', { token: mary, body: pay(100, 'QK7X000001') })).status, 409)
  assert.equal((await api('POST', '/employee/payment', { token: mary, body: pay(50) })).status, 400)
  assert.equal((await api('POST', '/employee/payment', { token: mary, body: pay(100, 'SHORT') })).status, 400)
  const both = await Promise.all([api('POST', '/employee/payment', { token: mary, body: pay(100) }), api('POST', '/employee/payment', { token: mary, body: pay(100) })])
  assert.deepEqual(both.map((r) => r.status).sort(), [201, 409])
})

test('7. third wrong password locks for 6 hours, including reset', async () => {
  await newEmployee('lock@test.co')
  const login = (password, email = 'lock@test.co') => api('POST', '/auth/login', { body: { email, password } })
  assert.equal((await login('nope')).message, 'Wrong password. You have 2 tries left.')
  assert.equal((await login('nope')).message, 'Wrong password. You have 1 try left.')
  const third = await login('nope')
  assert.equal(third.message, 'Too many attempts. Please come back in 6 hours.')
  const hours = (new Date(third.lockedUntil) - Date.now()) / 3600_000
  assert.ok(hours > 5.9 && hours <= 6.01)
  assert.equal((await login('Secret123')).status, 423)
  assert.equal((await api('POST', '/auth/forgot', { body: { email: 'lock@test.co' } })).status, 423)
  for (const left of [1, 2]) assert.equal((await login('x', 'ghost@test.co')).status, 401, `unknown ${left}`)
  assert.equal((await login('x', 'ghost@test.co')).status, 423, 'unknown emails behave the same')
  const u = await one("select id from users where email='lock@test.co'")
  await api('POST', `/admin/users/${u.id}/unlock`, { token: admin, body: { reason: 'Owner confirmed' } })
  assert.equal((await login('Secret123')).status, 200)
})

test('8. OTP expiry, reuse, attempt and resend limits; password reset ends sessions', async () => {
  const r = await api('POST', '/auth/register/employer', { body: { companyName: 'OTP Co', contactPerson: 'Ann', phone: '0722000222', email: 'otp@test.co', password: 'Secret123', town: 'Nairobi', acceptTerms: true } })
  await tick()
  const good = codeFor('otp@test.co'), wrong = good === '000000' ? '111111' : '000000'
  const check = (code, challenge = r.challenge) => api('POST', '/auth/otp/verify', { body: { challenge, code } })
  assert.equal((await api('POST', '/auth/otp/resend', { body: { challenge: r.challenge } })).status, 429, '60 second wait')
  for (let i = 0; i < 5; i++) assert.equal((await check(wrong)).status, 400)
  assert.equal((await check(good)).status, 400, 'blocked after 5 wrong tries')
  const age = () => q("update otp_codes set created_at=created_at - interval '2 minutes'")
  await age(); await api('POST', '/auth/otp/resend', { body: { challenge: r.challenge } })
  await q('update otp_codes set expires_at=now() - interval \'1 second\'')
  assert.equal((await check(codeFor('otp@test.co'))).status, 400, 'expired')
  await age(); await api('POST', '/auth/otp/resend', { body: { challenge: r.challenge } })
  const code = codeFor('otp@test.co')
  const ok = await check(code); assert.equal(ok.status, 200)
  assert.match(ok.cookie, /HttpOnly/); assert.match(ok.cookie, /SameSite=Strict/)
  assert.equal((await check(code)).status, 400, 'single use')
  for (let i = 0; i < 2; i++) { await age(); await api('POST', '/auth/otp/resend', { body: { challenge: r.challenge } }) }
  await age(); assert.equal((await api('POST', '/auth/otp/resend', { body: { challenge: r.challenge } })).status, 429, '5 per hour')
  await q('delete from otp_codes')
  const f = await api('POST', '/auth/forgot', { body: { email: 'otp@test.co' } })
  const unknown = await api('POST', '/auth/forgot', { body: { email: 'nobody@test.co' } })
  assert.equal(f.message, unknown.message)
  await tick()
  assert.equal((await api('POST', '/auth/reset', { body: { challenge: f.challenge, code: codeFor('otp@test.co'), password: 'weak' } })).status, 400)
  assert.equal((await api('POST', '/auth/reset', { body: { challenge: f.challenge, code: codeFor('otp@test.co'), password: 'NewSecret9' } })).status, 200)
  assert.equal((await api('GET', '/employer/dashboard', { token: ok.token })).status, 401, 'old session ended')
})

test('9. expired access cannot create new applications', async () => {
  await api('POST', '/employer/jobs', { token: boss, body: jobBody({ title: 'Network Assistant' }) })
  job2Id = (await api('GET', '/employer/jobs', { token: boss })).jobs.find((j) => j.title === 'Network Assistant').id
  await q("update subscriptions set starts_at=now()-interval '40 days', ends_at=now()-interval '10 days'")
  assert.equal((await api('GET', '/employee/payment', { token: jane })).access.status, 'EXPIRED')
  assert.equal((await api('POST', `/employee/jobs/${job2Id}/apply`, { token: jane })).result, 'PAY')
  assert.equal(await count('applications where job_id=$1', [job2Id]), 0)
})

test('10. bad CVs fail and leave nothing behind', async () => {
  const files = () => fs.readdirSync(localDir).length
  const before = files()
  const cases = [
    [Buffer.from('hello'), 'cv.pdf', 'application/pdf'], [Buffer.from('hello'), 'cv.exe', 'application/octet-stream'],
    [Buffer.from('%PDF-1.7 /Encrypt'), 'cv.pdf', 'application/pdf'], [await docx('x', { 'word/vbaProject.bin': 'x' }), 'cv.docx', DOCX],
    [Buffer.alloc(5 * 1024 * 1024 + 10), 'cv.pdf', 'application/pdf'],
  ]
  for (const [buf, name, type] of cases) {
    const r = await api('POST', '/auth/register/employee', { form: await employeeForm('bad@test.co', buf, name, type) })
    assert.ok([400, 413].includes(r.status), `${name} ${r.status}`)
  }
  // database failure after the upload: the file must be removed
  await q("create function boom() returns trigger language plpgsql as 'begin raise exception ''boom''; end'; create trigger boom before insert on cvs for each row execute function boom()")
  const r = await api('POST', '/auth/register/employee', { form: await employeeForm('bad@test.co') })
  assert.equal(r.message, 'Something went wrong. Please try again later.')
  await q('drop trigger boom on cvs; drop function boom()')
  assert.equal(await count("users where email='bad@test.co'"), 0)
  assert.equal(files(), before)
  assert.ok(await count('system_logs') >= 1)
})

test('11. matching works from the form and CV text with no outside service', async () => {
  const p = await one("select cv_skills from employee_profiles where full_name='John Barasa'")
  assert.ok(p.cv_skills.includes('phone repair'))
})

test('12. hidden contact details are blocked', async () => {
  const tries = ['Call 0712 345 678 today for this job opening', 'Reach us on +254-7-1-2-3-4-5-6-7-8 for details', 'Send CV to hr (at) company (dot) com please', 'Apply at www.example.co.ke before Friday please', 'Phone zero seven one two three four five six seven eight', 'Join Mbale Digital Ltd as our new technician', 'Find us on instagram: mbaletech for more info']
  for (const description of tries) assert.equal((await api('POST', '/employer/jobs', { token: boss, body: jobBody({ description }) })).status, 400, description)
  assert.equal((await api('POST', '/auth/register/employee', { form: await employeeForm('sneaky@test.co', undefined, 'cv.docx', DOCX, { skills: '["0712345678"]' }) })).status, 400)
})

test('13. rejected and refunded payments give no access', async () => {
  const code = mpesa()
  assert.equal((await api('POST', '/employee/payment', { token: jane, body: pay(100, code) })).status, 201)
  const p = await pendingFor(admin, code)
  await api('POST', `/admin/payments/${p.id}/reject`, { token: admin, body: { reason: 'Code not on statement' } })
  assert.equal((await api('GET', '/employee/payment', { token: jane })).access.status, 'EXPIRED')
  assert.equal((await api('POST', '/employee/payment', { token: john, body: pay(100, code) })).status, 409, 'another user cannot take the code')
  assert.equal((await api('POST', '/employee/payment', { token: jane, body: pay(100, code) })).status, 201, 'owner can resubmit')
  const unlockPay = await one("select p.id from payments p join unlocks u on u.payment_id=p.id where u.application_id=$1", [appId])
  await api('POST', `/admin/payments/${unlockPay.id}/refund`, { token: admin, body: { reference: 'REFUND123' } })
  assert.deepEqual((await api('GET', '/employer/unlocked', { token: boss })).contacts.filter((c) => c.applicationId === appId), [])
  assert.equal((await api('GET', `/employer/applicants/${appId}/cv`, { token: boss })).status, 403)
})

test('extra: CSRF header, delete account', async () => {
  const res = await fetch(base + '/auth/logout', { method: 'POST' })
  assert.equal(res.status, 403)
  const temp = await newEmployee('temp@test.co')
  assert.equal((await api('POST', '/account/delete', { token: temp, body: { password: 'wrong' } })).status, 400)
  assert.equal((await api('POST', '/account/delete', { token: temp, body: { password: 'Secret123' } })).status, 200)
  assert.equal(await count("users where email='temp@test.co'"), 0)
  assert.equal((await api('GET', '/employee/dashboard', { token: temp })).status, 401)
})

// ---- M-Pesa SMS forwarding ----
const { parseMpesaSms } = await import('../src/lib/mpesa-sms.js')
const SECRET = 'test-sms-secret-0123456789abcdef'
const smsText = (code, amount, who = 'JANE WANJIRU 254712345678') => `${code} Confirmed. You have received Ksh${Number(amount).toLocaleString('en-US', { minimumFractionDigits: 2 })} from ${who} on 11/12/26 at 9:15 PM. New Account balance is Ksh1,234.00. Transaction cost, Ksh0.00.`
const sms = (body, headers = { 'x-webhook-secret': SECRET }) => fetch(base + '/sms/mpesa', { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, ...(await r.json()) }))
const statusOf = async (code) => (await one('select status, auto_approved from payments where mpesa_code=$1 order by created_at desc limit 1', [code]))

test('14. SMS parser accepts incoming payments only', () => {
  assert.deepEqual(parseMpesaSms(smsText('UL4A1B2C3D', 100)), { code: 'UL4A1B2C3D', amount: 100 })
  assert.deepEqual(parseMpesaSms('SK12ABC345 Confirmed. Ksh1,500.50 received from JOHN 0712345678 on 1/1/26.'), { code: 'SK12ABC345', amount: 1500.5 })
  for (const bad of ['UL4A1B2C3D Confirmed. Ksh100.00 sent to SHOP on 1/1/26.', 'UL4A1B2C3D Confirmed. Ksh100.00 paid to SHOP.', 'Hello received Ksh100', 'UL4A1B2C3D Confirmed. Reversal of Ksh100.00 received', '', undefined]) assert.equal(parseMpesaSms(bad), null, String(bad))
})

test('15. SMS webhook needs the secret and ignores messages that are not payments', async () => {
  assert.equal((await sms({ message: smsText('ZZ00000001', 100) }, {})).status, 401)
  assert.equal((await sms({ message: smsText('ZZ00000001', 100) }, { 'x-webhook-secret': 'wrong-wrong-wrong-wrong-wrong' })).status, 401)
  assert.equal((await sms({ message: smsText('ZZ00000001', 100), from: '0700111222' })).ignored, 'sender')
  assert.equal((await sms({ message: 'Your airtime balance is Ksh10', from: 'MPESA' })).ignored, 'not a payment message')
  assert.equal(await one("select 1 from mpesa_sms where mpesa_code='ZZ00000001'"), null)
})

test('16. payment is approved at once when the SMS arrives after the code is submitted', async () => {
  const email = 'sms1@test.co', t = await newEmployee(email)
  const code = mpesa()
  assert.equal((await api('POST', '/employee/payment', { token: t, body: pay(100, code) })).message, 'Payment received. We will confirm shortly.')
  assert.equal((await statusOf(code)).status, 'PENDING')
  assert.equal((await sms({ message: smsText(code, 100), from: 'MPESA' })).status, 'APPROVED')
  assert.deepEqual(await statusOf(code), { status: 'APPROVED', auto_approved: true })
  assert.equal((await api('GET', '/employee/payment', { token: t })).access.status, 'ACTIVE')
  assert.equal((await sms({ message: smsText(code, 100) })).status, 'DUPLICATE')
  assert.equal(await count("subscriptions s join payments p on p.id=s.payment_id where p.mpesa_code='" + code + "'"), 1, 'approved once')
})

test('17. payment is approved at once when the SMS arrived before the code was submitted', async () => {
  const t = await newEmployee('sms2@test.co')
  const code = mpesa()
  assert.equal((await sms({ message: smsText(code, 100) })).status, 'STORED')
  const r = await api('POST', '/employee/payment', { token: t, body: pay(100, code) })
  assert.equal(r.confirmed, true)
  assert.equal(r.message, 'Payment confirmed. Thank you!')
  assert.equal((await statusOf(code)).auto_approved, true)
})

test('18. wrong amount, wrong code or no SMS never auto-approves', async () => {
  const t = await newEmployee('sms3@test.co')
  const code = mpesa()
  await sms({ message: smsText(code, 50) })
  assert.equal((await api('POST', '/employee/payment', { token: t, body: pay(100, code) })).confirmed, false)
  assert.equal((await statusOf(code)).status, 'PENDING', 'SMS said 50, user said 100')
  const row = (await api('GET', '/admin/payments?status=PENDING', { token: admin })).payments.find((p) => p.mpesaCode === code)
  assert.equal(row.smsAmount, 50, 'admin sees the SMS amount')
  assert.equal((await sms({ message: smsText(mpesa(), 100) })).status, 'STORED')
  assert.equal((await statusOf(code)).status, 'PENDING')
})

test('19. an employer unlock payment is approved from the SMS too', async () => {
  const code = mpesa()
  await q("insert into payments(user_id,purpose,application_id,amount,phone,mpesa_code) select j.employer_id,'UNLOCK',$1,500,'+254722000111',$2 from applications a join jobs j on j.id=a.job_id where a.id=$1", [appId, code])
  assert.equal((await sms({ message: smsText(code, 500) })).status, 'APPROVED')
  assert.deepEqual(await statusOf(code), { status: 'APPROVED', auto_approved: true })
})
