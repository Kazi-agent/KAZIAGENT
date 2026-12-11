import 'dotenv/config'

const env = process.env
const isProd = env.NODE_ENV === 'production'
const required = (name, devDefault) => {
  const v = env[name] || (isProd ? '' : devDefault)
  if (!v) throw new Error(`Missing environment variable ${name}`)
  return v
}

export const config = {
  isProd,
  isTest: env.NODE_ENV === 'test',
  port: Number(env.PORT || 4000),
  databaseUrl: required('DATABASE_URL', 'postgres://kazi:kazi@localhost:5432/kazi_dev'),
  databaseSsl: env.DATABASE_SSL === 'true',
  databaseCa: env.DATABASE_CA_CERT || '',
  jwtSecret: required('JWT_SECRET', 'dev-only-secret-change-me-dev-only-secret'),
  appUrl: env.APP_URL || env.RENDER_EXTERNAL_URL || 'http://localhost:5173',
  storage: env.STORAGE_DRIVER || (isProd ? 'supabase' : 'local'),
  supabaseUrl: env.SUPABASE_URL || '',
  supabaseKey: env.SUPABASE_SERVICE_KEY || '',
  bucket: env.SUPABASE_BUCKET || 'cvs',
  smtp: env.SMTP_HOST ? {
    host: env.SMTP_HOST, port: Number(env.SMTP_PORT || 587), secure: env.SMTP_SECURE === 'true',
    auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
  } : null,
  brevoKey: env.BREVO_API_KEY || '',
  smsSecret: env.SMS_WEBHOOK_SECRET || '',
  mailFrom: env.MAIL_FROM || 'KaziAgent <no-reply@example.com>',
  trustProxy: Number(env.TRUST_PROXY || 0),
  till: '8334030',
  businessName: 'KaziAgent',
  employeeFee: 100,
  employerFee: 500,
  employeeDays: 30,
  unlockDays: 30,
  employeeFeeEnabled: env.EMPLOYEE_FEE_ENABLED !== 'false',
  policyVersion: '2026-11-draft',
  logRetentionDays: Number(env.LOG_RETENTION_DAYS || 90),
}
if (isProd) {
  if (config.jwtSecret.length < 32) throw new Error('JWT_SECRET must be at least 32 characters')
  if (!config.smtp && !config.brevoKey) throw new Error('Email settings are required in production: BREVO_API_KEY or SMTP_HOST')
  if (config.smsSecret && config.smsSecret.length < 24) throw new Error('SMS_WEBHOOK_SECRET must be at least 24 characters')
  if (config.storage !== 'supabase' || !config.supabaseUrl || !config.supabaseKey) throw new Error('Supabase Storage settings are required in production')
}
