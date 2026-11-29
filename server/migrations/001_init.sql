create table users (
  id uuid primary key default gen_random_uuid(),
  role text not null check (role in ('employee','employer','admin')),
  email text not null unique check (email = lower(email)),
  password_hash text not null,
  email_verified boolean not null default false,
  status text not null default 'ACTIVE' check (status in ('ACTIVE','SUSPENDED','DELETED')),
  created_at timestamptz not null default now()
);
create table employee_profiles (
  user_id uuid primary key references users on delete cascade,
  full_name text not null, phone text not null, town text not null,
  expected_salary int not null check (expected_salary >= 0),
  skills text[] not null, experience_years int not null check (experience_years between 0 and 60),
  education text not null, job_type text not null,
  cv_skills text[] not null default '{}', updated_at timestamptz not null default now()
);
create table employer_profiles (
  user_id uuid primary key references users on delete cascade,
  company_name text not null, contact_person text not null, phone text not null, town text not null,
  approved boolean not null default false
);
create table cvs (
  user_id uuid primary key references users on delete cascade,
  path text not null, ext text not null check (ext in ('pdf','docx')), size int not null,
  created_at timestamptz not null default now()
);
create table jobs (
  id uuid primary key default gen_random_uuid(),
  employer_id uuid not null references users on delete cascade,
  title text not null, description text not null, skills text[] not null, town text not null,
  salary int not null check (salary > 0), job_type text not null,
  min_experience int not null default 0, positions int not null check (positions > 0),
  closes_on date not null,
  status text not null check (status in ('PENDING_REVIEW','OPEN','CLOSED','HIDDEN')),
  created_at timestamptz not null default now()
);
create index jobs_open_idx on jobs (status, closes_on);
create table payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users on delete cascade,
  purpose text not null check (purpose in ('SUBSCRIPTION','UNLOCK')),
  application_id uuid,
  amount int not null check (amount > 0), phone text not null,
  mpesa_code text not null check (mpesa_code ~ '^[A-Z0-9]{10}$'),
  status text not null default 'PENDING' check (status in ('PENDING','APPROVED','REJECTED','REFUNDED')),
  reject_reason text, refund_reference text, needs_refund boolean not null default false,
  created_at timestamptz not null default now(), reviewed_at timestamptz, reviewed_by uuid references users,
  check ((purpose = 'UNLOCK') = (application_id is not null))
);
-- a code can only be live once; rejected rows are kept as history
create unique index payments_code_uq on payments (mpesa_code) where status <> 'REJECTED';
create unique index payments_pending_uq on payments
  (user_id, purpose, coalesce(application_id, '00000000-0000-0000-0000-000000000000'::uuid)) where status = 'PENDING';
create table subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users on delete cascade,
  payment_id uuid not null unique references payments,
  starts_at timestamptz not null, ends_at timestamptz not null, revoked_at timestamptz
);
create table apply_intents (
  employee_id uuid not null references users on delete cascade,
  job_id uuid not null references jobs on delete cascade,
  created_at timestamptz not null default now(), primary key (employee_id, job_id)
);
create table applications (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references users on delete cascade,
  job_id uuid not null references jobs on delete cascade,
  source_payment_id uuid references payments,
  rejected_by_employer boolean not null default false,
  created_at timestamptz not null default now(), unique (employee_id, job_id)
);
alter table payments add foreign key (application_id) references applications on delete cascade;
create table unlocks (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null unique references applications on delete cascade,
  payment_id uuid not null unique references payments,
  created_at timestamptz not null default now(), expires_at timestamptz not null, revoked_at timestamptz
);
create table otp_codes (
  id bigserial primary key, user_id uuid not null references users on delete cascade,
  purpose text not null check (purpose in ('VERIFY','LOGIN','RESET')),
  code_hash text not null, attempts int not null default 0,
  expires_at timestamptz not null, used_at timestamptz, created_at timestamptz not null default now()
);
create table login_attempts (email text primary key, failed_count int not null default 0, locked_until timestamptz);
create table sessions (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references users on delete cascade,
  token_hash text not null, expires_at timestamptz not null, revoked_at timestamptz,
  created_at timestamptz not null default now()
);
create table notifications (
  id bigserial primary key, user_id uuid not null references users on delete cascade,
  message text not null, dedupe_key text unique, read_at timestamptz, created_at timestamptz not null default now()
);
create table email_queue (
  id bigserial primary key, to_email text not null, subject text not null, body text not null,
  dedupe_key text unique, attempts int not null default 0, sent_at timestamptz,
  next_try_at timestamptz not null default now()
);
create table consents (
  id bigserial primary key, user_id uuid not null references users on delete cascade,
  policy_version text not null, accepted_at timestamptz not null default now()
);
create table reports (
  id bigserial primary key, reporter_id uuid not null references users on delete cascade,
  target_type text not null check (target_type in ('job','user','match')), target_id uuid not null,
  reason text not null, resolved_at timestamptz, created_at timestamptz not null default now()
);
create table audit_logs (
  id bigserial primary key, admin_id uuid references users, action text not null, target text,
  reason text, created_at timestamptz not null default now()
);
create table security_logs (
  id bigserial primary key, event text not null, email text, ip text, created_at timestamptz not null default now()
);
create table system_logs (
  id bigserial primary key, request_id text, route text, message text not null,
  created_at timestamptz not null default now()
);
-- Supabase: deny all anonymous/client access. The backend connects as the table owner.
do $$ declare t text; begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table %I enable row level security', t);
  end loop;
end $$;
