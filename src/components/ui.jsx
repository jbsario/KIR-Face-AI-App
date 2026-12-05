import { createContext, useContext, useEffect, useState } from 'react'

export const AppCtx = createContext(null)
export const useApp = () => useContext(AppCtx)

export const Card = ({ className = '', ...p }) =>
  <div className={`bg-panel border border-line rounded-xl p-4 ${className}`} {...p} />

const BTN = {
  default: 'bg-panel2 border-line hover:border-[#3a4857]',
  primary: 'bg-accent border-accent text-white font-semibold',
  good: 'bg-good border-good text-[#06210f] font-semibold',
  danger: 'bg-panel2 border-line text-bad',
}
export const Btn = ({ v = 'default', sm, className = '', ...p }) =>
  <button className={`border rounded-[10px] cursor-pointer whitespace-nowrap disabled:opacity-50 disabled:cursor-default ${sm ? 'px-2.5 py-1.5 text-xs' : 'px-3.5 py-2 text-sm'} ${BTN[v]} ${className}`} {...p} />

export const Pill = ({ tone, children, className = '' }) => {
  const c = { good: 'text-good', bad: 'text-bad', warn: 'text-warn', accent: 'text-accent' }[tone] || 'text-muted'
  return <span className={`inline-flex items-center gap-1.5 text-xs px-2.5 py-0.5 rounded-full bg-panel2 ${c} ${className}`}>{children}</span>
}

export const Chip = ({ status }) => {
  const c = { known: 'bg-[#14361f] text-good', unknown: 'bg-[#3a1717] text-bad', labeled: 'bg-[#13304d] text-accent', ignored: 'bg-panel2 text-muted' }[status]
  return <span className={`text-[11px] px-2 py-0.5 rounded-full font-semibold ${c}`}>{status}</span>
}

export const Stat = ({ value, label, color }) => (
  <Card className="!p-3.5">
    <div className="text-[26px] font-bold leading-tight" style={{ color }}>{value}</div>
    <div className="text-muted text-[11px] uppercase tracking-wide">{label}</div>
  </Card>
)

export const Empty = ({ children }) => <div className="text-muted text-center py-10 px-3">{children}</div>

export const Header = ({ title, sub, right }) => (
  <div className="flex items-start justify-between gap-3 mb-4">
    <div><h1 className="text-xl font-bold">{title}</h1>{sub && <p className="text-muted text-sm mt-0.5">{sub}</p>}</div>
    {right}
  </div>
)

export const Note = ({ children, warn }) =>
  <div className={`rounded-xl px-3.5 py-3 text-[13px] border ${warn ? 'bg-[#3a2a10] border-[#6b4a12] text-[#f5d9a3]' : 'bg-[#13253a] border-[#1f3d5e] text-[#b9d7f5]'}`}>{children}</div>

export function Modal({ open, onClose, children, title }) {
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 bg-black/80 flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={onClose}>
      <div className="bg-panel border border-line w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl p-4 max-h-[92vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        <div className="flex justify-between items-center mb-3"><b className="text-base">{title}</b><button className="text-muted text-2xl leading-none px-2" onClick={onClose}>×</button></div>
        {children}
      </div>
    </div>
  )
}

export function Zoom({ src, onClose }) {
  if (!src) return null
  return <div className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4" onClick={onClose}><img src={src} className="max-w-full max-h-[85vh] rounded-xl" /></div>
}

export const Avatar = ({ src, size = 80 }) => src
  ? <img src={src} className="rounded-full object-cover border-2 border-line bg-panel2 shrink-0" style={{ width: size, height: size }} />
  : <div className="rounded-full bg-panel2 border-2 border-line flex items-center justify-center text-muted shrink-0" style={{ width: size, height: size, fontSize: size * 0.4 }}>👤</div>

/** Pick an existing person OR type a new name. */
export function PersonPicker({ people, onPick, busy, cta = 'Save' }) {
  const [pid, setPid] = useState('')
  const [name, setName] = useState('')
  const go = () => {
    if (!pid && !name.trim()) return
    onPick(pid ? { person_id: pid } : { new_name: name.trim() })
  }
  return (
    <div className="flex flex-wrap gap-2">
      <select className="flex-1 min-w-[140px]" value={pid} onChange={e => { setPid(e.target.value); setName('') }}>
        <option value="">— existing person —</option>
        {people.map(p => <option key={p.id} value={p.id}>{p.name}{p.role ? ` · ${p.role}` : ''}</option>)}
      </select>
      <input className="flex-1 min-w-[140px]" placeholder="…or new name" value={name} onChange={e => { setName(e.target.value); setPid('') }} />
      <Btn v="good" disabled={busy || (!pid && !name.trim())} onClick={go}>{busy ? 'Saving…' : cta}</Btn>
    </div>
  )
}

export function useToast() {
  const [msg, setMsg] = useState('')
  useEffect(() => { if (!msg) return; const t = setTimeout(() => setMsg(''), 2800); return () => clearTimeout(t) }, [msg])
  const el = <div className={`fixed left-1/2 -translate-x-1/2 bottom-24 z-[60] bg-[#22303d] border border-line px-4 py-2.5 rounded-xl text-sm transition-opacity max-w-[90vw] pointer-events-none ${msg ? 'opacity-100' : 'opacity-0'}`}>{msg}</div>
  return [el, setMsg]
}

export const EventRow = ({ e, onZoom, action }) => (
  <div className="flex items-center gap-2.5 bg-panel border border-line rounded-xl p-2">
    {e.image
      ? <img src={e.image} onClick={() => onZoom?.(e.image)} className="w-12 h-12 rounded-lg object-cover bg-black cursor-pointer shrink-0" loading="lazy" />
      : <div className="w-12 h-12 rounded-lg bg-panel2 flex items-center justify-center text-lg shrink-0">📄</div>}
    <div className="flex-1 min-w-0">
      <div className="font-semibold flex items-center gap-2 flex-wrap">{e.status === 'unknown' ? 'Unknown person' : e.name} <Chip status={e.status} /></div>
      <div className="text-muted text-xs">{e.camera} · {new Date(e.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
        {e.status === 'known' && ` · match ${Number(e.score).toFixed(2)}`}{e.seen > 1 && ` · seen ${e.seen}×`}</div>
    </div>
    {action}
  </div>
)
