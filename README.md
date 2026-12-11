# KaziAgent
"We find the job. We find the worker. You just hire."

React + Vite + Tailwind (client) and Node + Express + PostgreSQL (server).

## Run on your PC (Windows, macOS or Linux)
You need Node.js 22 or newer and a Supabase project.

1. `npm run setup`
2. Copy `server/.env.example` to `server/.env`. Fill in `JWT_SECRET`, `DATABASE_URL` and `DATABASE_CA_CERT`
   (Supabase > Project Settings > Database > SSL certificate). Leave `STORAGE_DRIVER=local`.
3. `npm run migrate`  (use a NEW, empty Supabase project)
4. Create the first admin (there is no default password).
   - PowerShell: `$env:ADMIN_EMAIL="you@example.com"; $env:ADMIN_PASSWORD="YourStrong1Password"; npm run create-admin`
   - Bash: `ADMIN_EMAIL=you@example.com ADMIN_PASSWORD='YourStrong1Password' npm run create-admin`
5. Terminal 1: `npm run dev --prefix server`
6. Terminal 2: `npm run dev --prefix client`, then open http://localhost:5173

Without SMTP, email codes appear in Terminal 1.

## Try the whole journey
1. Register an employer and post a job. 2. Log in as admin and approve the job.
3. In a private window, register a job seeker (with a CV), apply, and submit a KES 100 test code.
4. Admin approves it. 5. The employer opens Applicants and submits a KES 500 test code.
6. Admin approves it. Both sides now see the contact.
Test codes are any 10 letters/numbers. Delete test data before launch.

## Tests
Needs a local, disposable PostgreSQL database whose name ends in `_test`. IT IS WIPED on every run.
Never point it at Supabase production.
`TEST_DATABASE_URL=postgres://user:pass@localhost:5432/kazi_test npm test`

## Deploy on Render (code on GitHub, database and CV files on Supabase)
One Render web service runs both the backend and the built frontend.

### 1. Supabase (use a new project)
- Storage: create a **private** bucket named `cvs`. Add no public policies.
- Connect: copy the **Session pooler** connection string and put your database password in it.
- Database settings: download the SSL certificate.
- API keys: copy the project URL and the secret (service role) key.

### 2. Brevo (email codes)
Create an account, verify a sender address, and create an API key.
Send yourself a test signup before inviting users.

### 3. Render
New > Blueprint > connect this GitHub repository. Render reads `render.yaml`. Fill in:

| Variable | Value |
|---|---|
| DATABASE_URL | Session pooler string |
| DATABASE_CA_CERT | Contents of the certificate file |
| SUPABASE_URL | Project URL |
| SUPABASE_SERVICE_KEY | Secret key. Never commit it |
| BREVO_API_KEY | Brevo API key |
| MAIL_FROM | `KaziAgent <your-verified-sender@example.com>` |
| VITE_SUPPORT_CONTACT | Your support phone or email |

`JWT_SECRET` is generated for you. Database tables are created when the service starts.
If you use a custom domain, also add `APP_URL=https://your-domain`.

### 4. First admin (run once, on your PC)
Set `server/.env` with your Supabase `DATABASE_URL`, `DATABASE_SSL=true` and `DATABASE_CA_CERT`, then run
`npm run setup` and the `create-admin` command from the local steps above.

### Free plan limits
- The service sleeps after 15 minutes without traffic; the next visit takes about a minute.
  Queued emails wait while it sleeps.
- Files on Render's disk are lost, which is why CVs go to Supabase Storage.
- Render advises against the free plan for production. Upgrade before taking real payments.

## Automatic M-Pesa checking (SMS forwarding)
The phone that owns the Buy Goods till gets an SMS for every payment. An SMS-forwarding app on that phone sends each one
to the server. When the SMS and the code a user typed have the **same code and exactly the same amount** (KES 100 or 500),
the payment is approved on the spot. Anything else stays Pending for you. Payments are never approved on a guess.

1. In Render add `SMS_WEBHOOK_SECRET` (24+ random characters). Save and deploy. Never commit it.
2. On the till phone install an app that forwards SMS to a web address (search "SMS forwarder webhook"). Set:
   - URL: `https://YOUR-SITE.onrender.com/api/sms/mpesa`, method POST
   - Header `X-Webhook-Secret: YOUR_SECRET`. If the app cannot add headers, use the URL `...?key=YOUR_SECRET`
   - JSON body: `{"from":"<sender>","message":"<message text>"}` (use the app's own placeholders for sender and text)
   - Forward only messages from `MPESA`
   - Turn off battery saving for the app, or Android may stop it.
3. Test: send yourself a small payment and submit its code. The admin Payments page shows "Auto-approved".
   Pending rows show "No SMS yet" or "SMS says KES x" when the amount differs.
4. Free Render sleeps and may miss an SMS while asleep. Upgrade before real money. The forwarder app should retry on failure.
   A code that arrives before the user submits it is stored and matched later.

Limits: SMS sender names can be faked, so keep comparing your till statement with the Payments list (Approved + auto).
The server stores only the M-Pesa code and amount from each SMS, not names or phone numbers.

## XAMPP
XAMPP is made for PHP with MySQL/MariaDB. This app needs Node.js and PostgreSQL, so it cannot be hosted
in XAMPP's `htdocs`. For local use, follow "Run on your PC" above; XAMPP is not needed.

## Folder map
- `server/migrations` database schema (Row Level Security on, no client policies)
- `server/src/lib` rules: auth, CV checks, matching, contact filter, unlock
- `server/src/routes` API
- `server/tests` acceptance tests
- `client/src/pages` screens

## How some rules were decided
- KES 100 = 30 days of access. KES 500 = one applicant for one job, 30 days of contact access.
- Rejected M-Pesa codes can be resubmitted only by the same account.
- Employers cannot change title or town, or lower salary, once people have applied.
- No outside matching service is connected; matching is rule-based and runs on your server.
- Matching has an optional "experience needed" field on job posts.

## Known limits
- The contact filter catches common tricks, not every one. Review new jobs and act on reports.
  Skills and CVs are written by users; CVs are only released after unlock.
- Registration tells a visitor if an email is already used (login and password reset do not).
- Files are checked for type and structure but are NOT virus scanned. Add scanning before launch.
- In-app unlock notes omit the phone number; the email includes it, as specified.
- Records of deleted accounts' payments are kept. Set your own retention rules for them.
- Auto-approval trusts the forwarded SMS. A faked SMS from outside could confirm a payment that never happened, so reconcile with the till statement.
- Rate limits are held in memory, so they apply per server instance.

## Before launch
- Ask the National Employment Authority or a lawyer whether this service needs agency registration and
  whether either fee is allowed. `EMPLOYEE_FEE_ENABLED=false` makes applying free (it does not settle licensing).
- Complete a data protection impact assessment and check ODPC registration.
- Have the Terms, Privacy and Refund pages reviewed. They are drafts.
- Test with your real Supabase project and email provider.
