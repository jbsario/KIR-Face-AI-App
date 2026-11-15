import { useEffect, useState } from 'react'
import { Card, Empty, Header, Note, Pill, Stat, useApp } from '../components/ui'
import { selfTest } from '../lib/engine'
import { store } from '../lib/store'

const SRC = { capture: '🎯 Guided capture', upload: '📁 Uploaded', scan: '📷 Taught on Scan', review: '🧠 From review', correction: '✏️ Corrections', auto: '🤖 Self-learned' }

export default function Training() {
  const { people, settings, version, toast } = useApp()
  const [t, setT] = useState(null)
  useEffect(() => { store.samples.all().then(s => setT(selfTest(people, s, settings.threshold))).catch(e => toast(e.message)) }, [version])
  if (!t) return <Empty>Running self-test…</Empty>
  const color = t.accuracy == null ? undefined : t.accuracy >= 95 ? '#2fbf71' : t.accuracy >= 85 ? '#f0a92e' : '#ef5050'

  return (
    <div>
      <Header title="AI training" sub="How well the AI can currently tell your people apart" />
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Stat value={t.accuracy == null ? '—' : t.accuracy + '%'} label="Self-test accuracy" color={color} />
        <Stat value={t.people} label="People trained" />
        <Stat value={t.samples} label="Training photos" />
        <Stat value={t.bySource.auto || 0} label="Self-learned" />
      </div>
      <div className="mt-4"><Note>
        <b>How the AI learns</b><br />
        1. <b>You teach it</b>: guided capture or uploads in People, <b>Teach</b> on the Scan page, names in Review.<br />
        2. <b>It teaches itself</b>: when it's very sure (match ≥ {settings.auto_learn_min}) but the face looks new (angle, light, glasses), it saves that photo automatically.<br />
        3. <b>You correct it</b>: "Wrong?" on Scan or "Fix" in Logs. Each correction becomes a training photo.<br />
        <span className="opacity-80">Self-test = every photo is matched against all the others. Under 90%? Add more varied photos or check the confusions.</span>
      </Note></div>
      <h2 className="font-semibold mt-5 mb-2">Photos by source</h2>
      <div className="flex flex-wrap gap-2">{Object.entries(SRC).map(([k, l]) => <Pill key={k}>{l}: <b className="text-white">{t.bySource[k] || 0}</b></Pill>)}</div>
      {t.confusions.length > 0 && <>
        <h2 className="font-semibold mt-5 mb-2">⚠️ Look-alike confusions</h2>
        <Card>{t.confusions.map(c => <div key={c.pair} className="text-sm py-0.5">{c.pair}: {c.count} mix-up(s). Add clearer photos of both, or raise the match threshold.</div>)}</Card>
      </>}
      <h2 className="font-semibold mt-5 mb-2">Per person</h2>
      {!t.perPerson.length ? <Card><Empty>No training data yet</Empty></Card> : (
        <Card className="!p-1.5 overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-muted text-xs uppercase text-left">{['Name', 'Photos', 'Self-test', 'Consistency'].map(h => <th key={h} className="p-2.5 font-medium">{h}</th>)}</tr></thead>
            <tbody>{t.perPerson.map(p => (
              <tr key={p.id} className="border-t border-line">
                <td className="p-2.5"><a href={`#person/${p.id}`} className="text-accent">{p.name}</a></td>
                <td className="p-2.5">{p.photos} {p.photos < 5 && <Pill tone="warn">add more</Pill>}</td>
                <td className="p-2.5">{p.accuracy == null ? <span className="text-muted">needs 2+ photos</span> : (
                  <div className="flex items-center gap-2"><div className="w-16 h-1.5 rounded bg-panel2 overflow-hidden"><div className="h-full" style={{ width: p.accuracy + '%', background: p.accuracy >= 90 ? '#2fbf71' : '#f0a92e' }} /></div>{p.accuracy}%</div>)}</td>
                <td className="p-2.5">{p.consistency ?? '—'}</td>
              </tr>))}</tbody>
          </table>
        </Card>
      )}
    </div>
  )
}
