// Rule-based matching. The number never leaves the server.
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9+#]+/g, ' ').trim()

export function score(profile, job) {
  const mine = new Set([...(profile.skills || []), ...(profile.cv_skills || [])].map(norm))
  const wanted = [...new Set((job.skills || []).map(norm))].filter(Boolean)
  let total = wanted.length ? 50 * wanted.filter((s) => mine.has(s)).length / wanted.length : 0
  if (profile.town && norm(profile.town) === norm(job.town)) total += 20
  const years = Number(profile.experience_years ?? 0), need = Number(job.min_experience ?? 0)
  total += years >= need ? 15 : 15 * years / need
  const expected = Number(profile.expected_salary ?? 0)
  if (expected === 0 || job.salary >= expected) total += 15
  else if (job.salary >= expected * 0.8) total += 15 * (job.salary / expected - 0.8) / 0.2
  return Math.round(total)
}
export const badge = (n) => n >= 80 ? 'Best Fit' : n >= 65 ? 'You Qualify For This Job' : n >= 50 ? 'Good Fit' : null
