import { app } from './app.js'
import { config } from './config.js'
import { q } from './db.js'
import { flushQueue } from './lib/mailer.js'

app.listen(config.port, () => console.log(`KaziAgent running on http://localhost:${config.port}`))
setInterval(flushQueue, 10_000)

async function cleanup() {
  const days = [config.logRetentionDays]
  for (const t of ['system_logs', 'security_logs']) await q(`delete from ${t} where created_at < now() - make_interval(days => $1)`, days)
  await q("delete from otp_codes where created_at < now() - interval '1 day'")
  await q("delete from sessions where expires_at < now() - interval '7 days'")
  await q("delete from email_queue where sent_at < now() - interval '30 days' or attempts >= 8")
}
const safeCleanup = () => cleanup().catch((e) => console.error('cleanup failed', e.message))
safeCleanup()
setInterval(safeCleanup, 6 * 3600_000)
