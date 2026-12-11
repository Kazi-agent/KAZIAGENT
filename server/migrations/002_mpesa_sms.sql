-- Incoming M-Pesa payment confirmations, forwarded from the till phone's SMS.
-- Only the code and amount are kept (the SMS also holds a name and phone number).
create table mpesa_sms (
  id bigserial primary key,
  mpesa_code text not null unique check (mpesa_code ~ '^[A-Z0-9]{10}$'),
  amount numeric(12,2) not null check (amount > 0),
  payment_id uuid references payments on delete set null,
  created_at timestamptz not null default now()
);
alter table mpesa_sms enable row level security;
alter table payments add column auto_approved boolean not null default false;
