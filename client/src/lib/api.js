let token = null
let onSignOut = () => {}
export const setToken = (t) => { token = t }
export const setSignOutHandler = (fn) => { onSignOut = fn }

export class ApiError extends Error {
  constructor(message, status, data = {}) { super(message); this.status = status; this.fields = data.fields; this.data = data }
}
async function send(path, { method = 'GET', body } = {}) {
  const headers = { 'X-Requested-With': 'kaziagent' }
  if (token) headers.Authorization = `Bearer ${token}`
  const isForm = body instanceof FormData
  if (body && !isForm) headers['Content-Type'] = 'application/json'
  let res
  try {
    res = await fetch('/api' + path, { method, headers, credentials: 'same-origin', body: isForm ? body : body && JSON.stringify(body) })
  } catch {
    throw new ApiError(navigator.onLine ? 'We could not connect. Please try again.' : 'No internet. Please try again.', 0)
  }
  const data = await res.json().catch(() => null)
  if (!data) throw new ApiError('Something went wrong. Please try again later.', res.status)
  if (!data.success) throw new ApiError(data.message, res.status, data)
  return data
}

let refreshing = null
export function refresh() {
  // one refresh at a time, also across tabs, because each use replaces the cookie
  const run = () => send('/auth/refresh', { method: 'POST' }).then((d) => { token = d.token || null; return d.user })
  refreshing ??= (navigator.locks ? navigator.locks.request('kz-refresh', run) : run()).finally(() => { refreshing = null })
  return refreshing
}
export async function api(path, options) {
  try { return await send(path, options) } catch (e) {
    if (e.status !== 401 || path.startsWith('/auth/')) throw e
    const user = await refresh()
    if (!user) { onSignOut(); throw e }
    return send(path, options)
  }
}
