import bcrypt from 'bcryptjs'
import { pool, q, one } from '../src/db.js'

const email = (process.env.ADMIN_EMAIL || '').trim().toLowerCase()
const password = process.env.ADMIN_PASSWORD || ''
if (!email.includes('@') || password.length < 8 || !/\d/.test(password)) {
  console.error('Set ADMIN_EMAIL and ADMIN_PASSWORD (8+ characters with a number).'); process.exit(1)
}
if (await one("select 1 from users where role='admin'")) console.error('An admin already exists. Nothing changed.')
else {
  await q("insert into users(role,email,password_hash,email_verified) values('admin',$1,$2,true)", [email, await bcrypt.hash(password, 12)])
  console.log('Admin created:', email)
}
await pool.end()
