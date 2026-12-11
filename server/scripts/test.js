// Runs the tests on any operating system. The test database is wiped on every run.
import { spawnSync } from 'node:child_process'
import os from 'node:os'
import path from 'node:path'
const env = { ...process.env, NODE_ENV: 'test', DATABASE_SSL: 'false', EMPLOYEE_FEE_ENABLED: 'true', STORAGE_DRIVER: 'local', SMTP_HOST: '', BREVO_API_KEY: '', SMS_WEBHOOK_SECRET: 'test-sms-secret-0123456789abcdef',
  DATABASE_URL: process.env.TEST_DATABASE_URL || 'postgres://kazi:kazi@localhost:5432/kazi_test', LOCAL_STORAGE_DIR: path.join(os.tmpdir(), 'kz-test-uploads') }
process.exit(spawnSync(process.execPath, ['--test', 'tests/api.test.js'], { stdio: 'inherit', env }).status ?? 1)
