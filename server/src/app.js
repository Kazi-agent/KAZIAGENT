import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import express from 'express'
import helmet from 'helmet'
import cors from 'cors'
import cookieParser from 'cookie-parser'
import { config } from './config.js'
import { q } from './db.js'
import { AppError } from './lib/errors.js'
import { limit } from './lib/auth.js'
import publicRoutes from './routes/public.js'
import authRoutes from './routes/auth.js'
import employeeRoutes from './routes/employee.js'
import employerRoutes from './routes/employer.js'
import accountRoutes from './routes/account.js'
import adminRoutes from './routes/admin.js'
import smsRoutes from './routes/sms.js'

export const redact = (s) => String(s).replace(/(?:\+?254|0)[17]\d{8}/g, '[phone]').replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[email]').replace(/\b(?=[A-Z0-9]*\d)(?=[A-Z0-9]*[A-Z])[A-Z0-9]{10}\b/g, '[code]').replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, '[token]')

export const app = express()
app.set('trust proxy', config.trustProxy)
app.disable('x-powered-by')
app.use(helmet({ contentSecurityPolicy: { directives: { defaultSrc: ["'self'"], imgSrc: ["'self'", 'data:'], styleSrc: ["'self'", "'unsafe-inline'"], connectSrc: ["'self'"], upgradeInsecureRequests: config.isProd ? [] : null } } }))
app.use((req, _res, next) => { req.id = crypto.randomUUID().slice(0, 8); next() })
app.use('/api', cors({ origin: config.appUrl, credentials: true }), limit(600), express.json({ limit: '50kb' }), cookieParser(), (req, res, next) => {
  res.set('Cache-Control', 'no-store')
  // CSRF: another website cannot add this header without passing CORS (/sms uses a secret instead)
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.get('x-requested-with') !== 'kaziagent' && !req.path.startsWith('/sms/')) return res.status(403).json({ success: false, message: 'Request not allowed.' })
  next()
})
app.use('/api', publicRoutes)
app.use('/api/auth', authRoutes)
app.use('/api/employee', employeeRoutes)
app.use('/api/employer', employerRoutes)
app.use('/api/account', accountRoutes)
app.use('/api/admin', adminRoutes)
app.use('/api/sms', smsRoutes)
app.use('/api', (_req, res) => res.status(404).json({ success: false, message: 'Not found.' }))

const dist = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../client/dist')
if (fs.existsSync(dist)) {
  app.use(express.static(dist))
  app.get('/{*page}', (_req, res) => res.sendFile(path.join(dist, 'index.html')))
}

app.use(async (err, req, res, _next) => {
  if (err instanceof AppError && err.status < 500) return res.status(err.status).json({ success: false, message: err.message, fields: err.fields, ...err.extra })
  if (err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ success: false, message: 'Your CV is too large. The limit is 5MB.', fields: { cv: 'The limit is 5MB.' } })
  if (err.type === 'entity.parse.failed' || err.type === 'entity.too.large' || err.name === 'MulterError') return res.status(400).json({ success: false, message: 'We could not submit. Please try again.' })
  const detail = redact(err.stack || err.message).slice(0, 4000)
  console.error(req.id, detail)
  await q('insert into system_logs(request_id,route,message) values($1,$2,$3)', [req.id, `${req.method} ${req.path}`, detail]).catch((e) => console.error('could not save log', e.message))
  res.status(err instanceof AppError ? err.status : 500).json({ success: false, message: err instanceof AppError ? err.message : 'Something went wrong. Please try again later.' })
})
