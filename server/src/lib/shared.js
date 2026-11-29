import { z } from 'zod'

export const COUNTIES = ['Baringo','Bomet','Bungoma','Busia','Elgeyo-Marakwet','Embu','Garissa','Homa Bay','Isiolo','Kajiado','Kakamega','Kericho','Kiambu','Kilifi','Kirinyaga','Kisii','Kisumu','Kitui','Kwale','Laikipia','Lamu','Machakos','Makueni','Mandera','Marsabit','Meru','Migori','Mombasa',"Murang'a",'Nairobi','Nakuru','Nandi','Narok','Nyamira','Nyandarua','Nyeri','Samburu','Siaya','Taita-Taveta','Tana River','Tharaka-Nithi','Trans Nzoia','Turkana','Uasin Gishu','Vihiga','Wajir','West Pokot']
export const JOB_TYPES = ['Full Time', 'Part Time', 'Contract', 'Casual', 'Internship']
export const EDUCATION = ['Primary', 'Secondary (KCSE)', 'Certificate', 'Diploma', "Bachelor's Degree", "Master's or higher", 'Other']

const text = (label, min = 2, max = 100) => z.string({ error: `Enter ${label}.` }).trim().min(min, `Enter ${label}.`).max(max, 'This is too long.')
const choice = (list, label) => z.enum(list, { error: `Choose ${label}.` })
const int = (label, min, max) => z.coerce.number({ error: `Enter ${label}.` }).int('Use a whole number.').min(min, `Enter ${label}.`).max(max, 'This number is too big.')

export const phone = z.string({ error: 'Enter a phone number.' }).transform((v) => v.replace(/[\s-]/g, ''))
  .pipe(z.string().regex(/^(?:\+?254|0)[17]\d{8}$/, 'Enter a Kenyan phone number, like 0712345678.'))
  .transform((v) => '+254' + v.slice(-9))
export const email = z.string({ error: 'Enter your email.' }).trim().toLowerCase().pipe(z.email('Enter a valid email.').max(200))
export const password = z.string({ error: 'Enter a password.' }).min(8, 'Use at least 8 characters with at least 1 number.').max(72, 'This is too long.').regex(/\d/, 'Use at least 8 characters with at least 1 number.')
const skills = z.preprocess((v) => {
  if (typeof v === 'string') { try { return JSON.parse(v) } catch { return v.split(',') } }
  return v
}, z.array(z.string().trim().min(1).max(40), { error: 'Add at least one skill.' }).min(1, 'Add at least one skill.').max(25, 'Add up to 25 skills.'))
const agreed = (msg) => z.preprocess((v) => v === true || v === 'true', z.literal(true, { error: msg }))

export const employeeProfile = z.object({
  fullName: text('your full name'), phone, town: choice(COUNTIES, 'your county'),
  expectedSalary: int('your expected salary', 0, 10_000_000), skills,
  experienceYears: int('your years of experience', 0, 60),
  education: choice(EDUCATION, 'your education'), jobType: choice(JOB_TYPES, 'a job type'),
})
export const employeeRegister = employeeProfile.extend({
  email, password, acceptTerms: agreed('Please accept the Terms and Privacy Policy.'), adult: agreed('You must be 18 or older.'),
})
export const employerProfile = z.object({
  companyName: text('your company name'), contactPerson: text('a contact person'), phone, town: choice(COUNTIES, 'your county'),
})
export const employerRegister = employerProfile.extend({ email, password, acceptTerms: agreed('Please accept the Terms and Privacy Policy.') })
export const jobInput = z.object({
  title: text('a job title', 3), description: text('a description of at least 20 characters', 20, 4000), skills,
  town: choice(COUNTIES, 'a county'), salary: int('the monthly salary', 1, 10_000_000), jobType: choice(JOB_TYPES, 'a job type'),
  minExperience: int('the experience needed (0 if none)', 0, 60), positions: int('the number of positions', 1, 500),
  closesOn: z.string({ error: 'Choose a closing date.' }).regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose a closing date.'),
})
export const uuid = z.uuid()
export const kenyaToday = () => new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10)
// SQL fragment: is this job (alias j) open to new activity?
export const OPEN_SQL = `j.status='OPEN' and j.closes_on >= (now() at time zone 'Africa/Nairobi')::date`
