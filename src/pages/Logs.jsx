import { useEffect, useState } from 'react'
import { Btn, Card, Empty, EventRow, Header, Modal, PersonPicker, Zoom, useApp } from '../components/ui'
import { dayRange, learnFromEvents, todayStr } from '../lib/engine'
import { store } from '../lib/store'
import WeeksModal from '../components/WeeksModal'

const hhmm = ts => new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

export default function Logs() {
  const { people, refresh, toast, resolvePerson } = useApp()
  const [date, setDate] = useState(todayStr())
  const [tab, setTab] = useState('attendance')
  const [events, setEvents] = useState(null)
  const [fix, setFix] = useState(null)
  const [busy, setBusy] = useState(false)
  const [zoom, setZoom] = useState(null)
  const [weeks, setWeeks] = useState(false)

  const load = async () => { const { from, to } = dayRange(date); setEvents(await store.events.list({ from, to, limit: 2000 })) }
  useEffect(() => { load().catch(e => toast(e.message)) }, [date])

  const att = {}
  for (const e of events || []) {
    if (!e.person_id || e.status === 'ignored') continue
    const a = att[e.person_id] ||= { name: e.name, first: e.ts, last: e.ts, n: 0, cams: new Set() }
    a.first = Math.min(a.first, e.ts); a.last = Math.max(a.last, e.last_ts || e.ts); a.n++; a.cams.add(e.camera)
  }
  const rows = Object.entries(att).sort((a, b) => a[1].first - b[1].first)

  const csv = () => {
    const q = s => `"${String(s ?? '').replace(/"/g, '""')}"`
    const lines = tab === 'attendance'
      ? [['Name', 'Role', 'First seen', 'Last seen', 'Sightings'], ...rows.map(([id, a]) => [a.name, people.find(p => p.id === id)?.role, hhmm(a.first), hhmm(a.last), a.n])]
      : [['Time', 'Device', 'Name', 'Status', 'Score', 'Times seen'], ...(events || []).map(e => [new Date(e.ts).toLocaleString(), e.camera, e.name, e.status, Number(e.score).toFixed(2), e.seen])]
    const blob = new Blob([lines.map(l => l.map(q).join(',')).join('\n')], { type: 'text/csv' })
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `kir-face-${tab}-${date}.csv`; a.click()
  }

  const saveFix = async pick => {
    setBusy(true)
    try {
      const pid = await resolvePerson(pick)
      const name = people.find(p => p.id === pid)?.name || pick.new_name
      await store.events.update(fix.id, { status: 'labeled', person_id: pid, name })
      const n = await learnFromEvents([fix], pid, 'correction', 1)
      await refresh(); await load()
      toast(`✅ Saved as ${name}${n ? '. AI learned from it' : ''}`); setFix(null)
    } catch (e) { toast(e.message) }
    setBusy(false)
  }

  return (
    <div>
      <Header title="Logs" sub="Who was seen and when" />
      <div className="flex flex-wrap justify-between gap-2 mb-3">
        <div className="flex bg-panel border border-line rounded-[10px] p-1 gap-1">
          {[['attendance', 'Attendance'], ['events', 'All events']].map(([k, l]) =>
            <button key={k} onClick={() => setTab(k)} className={`px-3.5 py-1.5 rounded-lg text-sm ${tab === k ? 'bg-panel2 font-semibold' : 'text-muted'}`}>{l}</button>)}
        </div>
        <div className="flex gap-2"><input type="date" value={date} onChange={e => setDate(e.target.value)} /><Btn onClick={csv}>⬇ CSV</Btn><Btn onClick={() => setWeeks(true)}>📅 Weeks</Btn></div>
      </div>
      {events === null ? <Empty>Loading…</Empty> : tab === 'attendance' ? (
        rows.length ? (
          <Card className="!p-1.5 overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-muted text-xs uppercase text-left">{['Name', 'First seen', 'Last seen', 'Seen'].map(h => <th key={h} className="p-2.5 font-medium">{h}</th>)}</tr></thead>
              <tbody>{rows.map(([id, a]) => (
                <tr key={id} className="border-t border-line">
                  <td className="p-2.5"><a href={`#person/${id}`} className="font-semibold text-accent">{a.name}</a></td>
                  <td className="p-2.5">{hhmm(a.first)}{a.cams.has('Import') && <span className="text-muted text-[10px] ml-1">imported</span>}</td><td className="p-2.5">{hhmm(a.last)}</td><td className="p-2.5">{a.n}×</td>
                </tr>))}</tbody>
            </table>
          </Card>
        ) : <Card><Empty>No registered people seen on this day</Empty></Card>
      ) : (
        <div className="grid gap-1.5">
          <div className="text-muted text-xs">{events.length} event(s)</div>
          {events.length ? events.map(e => <EventRow key={e.id} e={e} onZoom={setZoom}
            action={e.status !== 'ignored' && <Btn sm onClick={() => setFix(e)}>{e.status === 'unknown' ? 'Name' : 'Fix'}</Btn>} />) : <Card><Empty>No events</Empty></Card>}
        </div>
      )}
      <Modal open={!!fix} onClose={() => setFix(null)} title="Who is this?">
        {fix && <>
          <img src={fix.image} className="w-24 h-24 rounded-xl object-cover mb-3" />
          <PersonPicker people={people} busy={busy} onPick={saveFix} />
          <Btn sm className="mt-2" onClick={async () => { await store.events.update(fix.id, { status: 'ignored' }); setFix(null); load() }}>Ignore this event</Btn>
        </>}
      </Modal>
      <WeeksModal open={weeks} onClose={() => setWeeks(false)} date={date} onImported={load} />
      <Zoom src={zoom} onClose={() => setZoom(null)} />
    </div>
  )
}
