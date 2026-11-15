import { useEffect, useState } from 'react'
import { Avatar, Btn, Card, Empty, Header, Pill, useApp } from '../components/ui'
import { dayRange, fmtDT } from '../lib/engine'
import { store } from '../lib/store'

export default function People() {
  const { people, index, refresh, toast } = useApp()
  const [name, setName] = useState('')
  const [role, setRole] = useState('')
  const [extra, setExtra] = useState({})

  useEffect(() => {
    (async () => {
      const { from, to } = dayRange()
      const [today, all, samples] = await Promise.all([
        store.events.list({ from, to, limit: 2000 }), store.events.list({ limit: 2000 }), store.samples.all()])
      const x = {}
      for (const p of people) x[p.id] = { today: 0, last: null, samples: 0, auto: 0, thumb: null }
      for (const e of today) if (x[e.person_id]) x[e.person_id].today++
      for (const e of all) if (x[e.person_id] && !x[e.person_id].last) x[e.person_id].last = e.ts
      for (const s of samples) if (x[s.person_id]) { x[s.person_id].samples++; if (s.source === 'auto') x[s.person_id].auto++ }
      await Promise.all(people.map(async p => { const s = await store.samples.byPerson(p.id); x[p.id].thumb = [...s].sort((a, b) => b.quality - a.quality)[0]?.image }))
      setExtra(x)
    })().catch(e => toast(e.message))
  }, [people])

  const add = async e => {
    e.preventDefault()
    if (!name.trim()) return toast('Enter a name')
    const p = await store.people.add({ name, role })
    await refresh()
    location.hash = 'person/' + p.id
  }

  return (
    <div>
      <Header title="People" sub={`${people.length} registered · ${index.items.length} training photos`} />
      <form onSubmit={add} className="bg-panel border border-line rounded-xl p-3 flex flex-wrap gap-2 mb-4">
        <input className="flex-[2] min-w-[140px]" placeholder="Full name" value={name} onChange={e => setName(e.target.value)} />
        <input className="flex-[2] min-w-[140px]" placeholder="Role (Staff, Family, Customer…)" value={role} onChange={e => setRole(e.target.value)} />
        <Btn v="primary">+ Add person</Btn>
      </form>
      {!people.length ? <Card><Empty>No people yet. Add someone above, or teach the AI from the Scan page.</Empty></Card> : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          {people.map(p => {
            const x = extra[p.id] || {}
            return (
              <a key={p.id} href={`#person/${p.id}`} className="bg-panel border border-line rounded-xl p-3.5 text-center hover:border-[#3a4857]">
                <div className="flex justify-center mb-2"><Avatar src={x.thumb} size={76} /></div>
                <div className="font-semibold truncate">{p.name}</div>
                <div className="text-muted text-xs truncate">{p.role || '—'}</div>
                <div className="text-muted text-xs mt-1">{x.samples ?? '…'} photo{x.samples === 1 ? '' : 's'}{x.auto ? ` (${x.auto} 🧠)` : ''}</div>
                <div className="mt-1.5">
                  {x.samples !== undefined && x.samples < 3 ? <Pill tone="warn">Needs photos</Pill>
                    : x.today ? <Pill tone="good">Seen today</Pill>
                      : <Pill>{x.last ? 'Last ' + fmtDT(x.last) : 'Not seen yet'}</Pill>}
                </div>
                {p.active === false && <div className="text-warn text-xs mt-1">Disabled</div>}
              </a>
            )
          })}
        </div>
      )}
    </div>
  )
}
