import { useCallback, useEffect, useRef, useState } from 'react'
import { AppCtx, Btn, Card, useToast } from './components/ui'
import { FaceIndex } from './lib/engine'
import { loadModels } from './lib/face'
import { MODE, loadSettings, saveSettings, store, supabase } from './lib/store'
import Scan from './pages/Scan'
import Review from './pages/Review'
import People from './pages/People'
import Person from './pages/Person'
import Logs from './pages/Logs'
import Training from './pages/Training'
import Settings from './pages/Settings'

const NAV = [
  ['scan', '📷', 'Scan'],
  ['review', '🧠', 'Review'],
  ['people', '👥', 'People'],
  ['logs', '📋', 'Logs'],
  ['training', '📈', 'Training'],
  ['settings', '⚙️', 'Settings'],
]

function useHash() {
  const [h, setH] = useState(location.hash.slice(1) || 'scan')
  useEffect(() => { const f = () => setH(location.hash.slice(1) || 'scan'); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f) }, [])
  return h.split('/')
}

function Login() {
  const [email, setEmail] = useState('')
  const [pw, setPw] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const go = async signup => {
    setBusy(true); setMsg('')
    const { error } = signup
      ? await supabase.auth.signUp({ email, password: pw })
      : await supabase.auth.signInWithPassword({ email, password: pw })
    setBusy(false)
    if (error) setMsg(error.message)
    else if (signup) setMsg('Account created. If email confirmation is on, check your inbox, then log in.')
  }
  return (
    <Card className="max-w-sm mx-auto mt-[14vh] !p-6">
      <div className="flex items-center gap-2 font-bold text-lg"><span className="w-2.5 h-2.5 rounded-full bg-good" />KIR Face AI</div>
      <p className="text-muted text-sm mb-4">Log in to sync faces across your devices</p>
      <form className="grid gap-2.5" onSubmit={e => { e.preventDefault(); go(false) }}>
        <input type="email" placeholder="Email" value={email} onChange={e => setEmail(e.target.value)} autoComplete="email" />
        <input type="password" placeholder="Password" value={pw} onChange={e => setPw(e.target.value)} autoComplete="current-password" />
        <Btn v="primary" disabled={busy}>Log in</Btn>
        <Btn type="button" disabled={busy} onClick={() => go(true)}>Create account</Btn>
      </form>
      {msg && <p className="text-sm text-warn mt-3">{msg}</p>}
    </Card>
  )
}

export default function App() {
  const [page, arg] = useHash()
  const [session, setSession] = useState(MODE === 'device' ? 'device' : undefined)
  const [settings, setSettingsState] = useState(loadSettings)
  const [ai, setAi] = useState({ ready: false, status: 'Loading…', backend: '' })
  const [people, setPeople] = useState([])
  const [version, setVersion] = useState(0)
  const index = useRef(new FaceIndex())
  const [toastEl, toast] = useToast()

  useEffect(() => {
    if (!supabase) return
    supabase.auth.getSession().then(({ data }) => setSession(data.session || null))
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s || null))
    return () => data.subscription.unsubscribe()
  }, [])

  useEffect(() => {
    loadModels(status => setAi(a => ({ ...a, status })))
      .then(backend => setAi({ ready: true, status: '', backend }))
      .catch(e => setAi({ ready: false, status: 'AI failed to load: ' + e.message, backend: '' }))
  }, [])

  /** Reload people + face index after any change (photos, names, labels). */
  const refresh = useCallback(async () => {
    const [p] = await Promise.all([store.people.list(), index.current.load()])
    setPeople(p); setVersion(v => v + 1)
    return p
  }, [])

  useEffect(() => { if (session) refresh().catch(e => toast(e.message)) }, [session, refresh])

  const setSettings = s => setSettingsState(saveSettings(s))

  /** {person_id} or {new_name} -> person id (creates the person if new). */
  const resolvePerson = async ({ person_id, new_name }) => {
    if (person_id) return person_id
    const ex = people.find(p => p.name.toLowerCase() === new_name.toLowerCase())
    return ex ? ex.id : (await store.people.add({ name: new_name })).id
  }

  if (session === undefined) return null
  if (session === null) return <Login />

  const ctx = { settings, setSettings, ai, people, refresh, index: index.current, version, toast, resolvePerson, session }
  const Page = { scan: Scan, review: Review, people: People, person: Person, logs: Logs, training: Training, settings: Settings }[page] || Scan
  const active = page === 'person' ? 'people' : page

  const links = NAV.map(([k, ic, label]) => (
    <a key={k} href={`#${k}`}
      className={`flex items-center gap-2.5 rounded-lg px-3 py-2.5 max-md:flex-col max-md:flex-1 max-md:gap-0.5 max-md:px-0.5 max-md:py-2 max-md:rounded-none max-md:text-[10.5px] ${active === k ? 'bg-panel2 text-white font-semibold' : 'text-muted hover:text-white'}`}>
      <span className="text-base max-md:text-[19px]">{ic}</span><span>{label}</span>
    </a>
  ))

  return (
    <AppCtx.Provider value={ctx}>
      <div className="flex min-h-screen">
        <nav className="hidden md:block w-52 shrink-0 bg-panel border-r border-line p-3 sticky top-0 h-screen">
          <div className="flex items-center gap-2 font-bold px-2.5 pt-1 pb-5"><span className={`w-2.5 h-2.5 rounded-full ${ai.ready ? 'bg-good' : 'bg-warn'}`} />KIR Face AI</div>
          {links}
          <div className="absolute bottom-4 left-4 right-4 text-[11px] text-muted">
            {MODE === 'cloud' ? '☁️ Cloud sync' : '📱 Saved on this device'}{ai.backend && ` · ${ai.backend.toUpperCase()}`}
          </div>
        </nav>
        <main className="flex-1 min-w-0 max-w-6xl px-3.5 md:px-7 pt-4 md:pt-6 pb-28">
          {!ai.ready && <div className="mb-3 text-sm text-warn">{ai.status}</div>}
          <Page arg={arg} key={page + (arg || '')} />
        </main>
        <nav className="md:hidden fixed bottom-0 inset-x-0 z-40 flex bg-panel border-t border-line pb-[env(safe-area-inset-bottom)]">{links}</nav>
      </div>
      {toastEl}
    </AppCtx.Provider>
  )
}
