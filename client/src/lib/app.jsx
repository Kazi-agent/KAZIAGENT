import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { api, refresh, setToken, setSignOutHandler } from './api'

const Ctx = createContext(null)
export const useApp = () => useContext(Ctx)
export const home = (user) => `/${user.role}/dashboard`

export function AppProvider({ children }) {
  const [user, setUser] = useState(undefined)
  const [meta, setMeta] = useState(null)
  const [error, setError] = useState('')
  const load = useCallback(() => {
    setError('')
    Promise.all([api('/meta'), refresh()]).then(([m, u]) => { setMeta(m); setUser(u) }).catch((e) => setError(e.message))
  }, [])
  useEffect(() => { setSignOutHandler(() => setUser(null)); load() }, [load])
  const signIn = (d) => { setToken(d.token); setUser(d.user) }
  const signOut = async () => { await api('/auth/logout', { method: 'POST' }).catch(() => {}); setToken(null); setUser(null) }
  if (error) return <div className="p-8 text-center"><p className="mb-4">{error}</p><button className="btn-primary" onClick={load}>Try again</button></div>
  if (!meta || user === undefined) return <p className="p-8 text-center text-neutral-500" role="status">Loading…</p>
  return <Ctx.Provider value={{ user, meta, signIn, signOut }}>{children}</Ctx.Provider>
}

// Loads data for a screen, with loading and error states.
export function useLoad(path) {
  const [state, setState] = useState({ loading: true })
  const [n, setN] = useState(0)
  useEffect(() => {
    let live = true
    setState((s) => (s.path === path ? s : { loading: true }))
    api(path).then((data) => live && setState({ data, path })).catch((e) => live && setState({ error: e.message, path }))
    return () => { live = false }
  }, [path, n])
  return { ...state, reload: useCallback(() => setN((x) => x + 1), []) }
}
