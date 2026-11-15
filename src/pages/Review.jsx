import { useEffect, useState } from 'react'
import { Btn, Card, Empty, Header, PersonPicker, Pill, Zoom, useApp } from '../components/ui'
import { clusterUnknowns, fmtDT, learnFromEvents } from '../lib/engine'
import { store } from '../lib/store'

export default function Review() {
  const { settings, people, refresh, toast, resolvePerson } = useApp()
  const [clusters, setClusters] = useState(null)
  const [busy, setBusy] = useState(-1)
  const [zoom, setZoom] = useState(null)

  const load = async () => {
    const evs = await store.events.list({ status: 'unknown', limit: 600 })
    setClusters(clusterUnknowns(evs, settings.cluster_threshold))
  }
  useEffect(() => { load().catch(e => toast(e.message)) }, [])

  const assign = async (i, pick) => {
    setBusy(i)
    try {
      const pid = await resolvePerson(pick)
      const name = people.find(p => p.id === pid)?.name || pick.new_name
      const items = clusters[i].items
      for (const e of items) await store.events.update(e.id, { status: 'labeled', person_id: pid, name })
      const n = await learnFromEvents(items, pid, 'review', 5)
      await refresh()
      toast(`✅ ${name}: AI learned ${n} new photo${n === 1 ? '' : 's'}`)
      setClusters(c => c.filter((_, j) => j !== i))
    } catch (e) { toast(e.message) }
    setBusy(-1)
  }
  const ignore = async i => {
    for (const e of clusters[i].items) await store.events.update(e.id, { status: 'ignored' })
    setClusters(c => c.filter((_, j) => j !== i))
  }

  return (
    <div>
      <Header title="Review & teach" sub="Strangers the AI couldn't name, grouped by look-alike faces. Tell it who they are: it learns from every answer." />
      {clusters === null ? <Empty>Loading…</Empty> : !clusters.length ? <Card><Empty>🎉 Nothing to review</Empty></Card> : (
        <div className="grid gap-3">
          {clusters.map((c, i) => {
            const seen = c.items.reduce((n, e) => n + (e.seen || 1), 0)
            const ts = c.items.map(e => e.ts)
            return (
              <Card key={c.items[0].id}>
                <div className="flex justify-between items-center gap-2 mb-2 flex-wrap">
                  <b>Group {i + 1}</b>
                  <Pill>{c.items.length} photo{c.items.length > 1 ? 's' : ''} · seen {seen}×</Pill>
                </div>
                <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1">
                  {c.items.slice(0, 10).map(e => <img key={e.id} src={e.image} onClick={() => setZoom(e.image)} className="w-[76px] h-[76px] rounded-lg object-cover shrink-0 bg-black cursor-pointer" />)}
                </div>
                <div className="text-muted text-xs mt-1.5 mb-2.5">{fmtDT(Math.min(...ts))} → {fmtDT(Math.max(...ts))} · {[...new Set(c.items.map(e => e.camera))].join(', ')}</div>
                <PersonPicker people={people} busy={busy === i} onPick={p => assign(i, p)} />
                <Btn sm className="mt-2" onClick={() => ignore(i)}>Ignore</Btn>
              </Card>
            )
          })}
        </div>
      )}
      <Zoom src={zoom} onClose={() => setZoom(null)} />
    </div>
  )
}
