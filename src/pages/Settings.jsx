import { useState } from 'react'
import { Btn, Card, Header, Note, useApp } from '../components/ui'
import { DEFAULTS, MODE, store, supabase } from '../lib/store'

const FIELDS = [
  ['Recognition', [
    ['device_name', 'Device name', 'Shown in logs (e.g. "Front desk tablet")', 'text'],
    ['threshold', 'Match threshold', 'Higher = stricter. Fewer wrong names, more "Unknown". 0.45–0.60', 0.01],
    ['min_face_px', 'Minimum face size (px)', 'Smaller faces show "Move closer"', 1],
    ['scan_fps', 'AI checks per second', 'Lower on older phones to save battery', 0.5],
    ['detector', 'Face detector', 'Accurate (SSD) or Fast (Tiny) for older phones', ['ssd', 'tiny']],
    ['log_every_sec', 'Log same person every (sec)', 'Avoids repeated log entries', 1],
    ['unknown_merge_sec', 'Merge same stranger within (sec)', 'One stranger = one event', 1],
  ]],
  ['Self-learning', [
    ['auto_learn', 'Self-learning', 'AI saves new looks of people it is very sure about', 'bool'],
    ['auto_learn_min', 'Learn only above match', 'Confidence needed before it learns by itself', 0.01],
    ['auto_learn_max_sim', 'Skip if this similar to an existing photo', 'Only keeps NEW looks', 0.01],
    ['max_auto_samples', 'Max self-learned photos per person', 'Oldest replaced first', 1],
    ['cluster_threshold', 'Review grouping', 'How alike strangers must be to group together', 0.01],
  ]],
  ['Kiosk', [['kiosk_message', 'Greeting', 'Shown when someone is recognized, e.g. "Welcome" or "Good morning"', 'text']]],
]

export default function Settings() {
  const { settings, setSettings, toast, refresh, ai, session } = useApp()
  const [s, setS] = useState(settings)
  const set = (k, v) => setS(x => ({ ...x, [k]: v }))
  const save = () => { setSettings(s); toast('✅ Settings saved') }

  const backup = async () => {
    const data = await store.exportAll()
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }))
    a.download = `kir-face-backup-${new Date().toISOString().slice(0, 10)}.json`; a.click()
  }
  const restore = async file => {
    try {
      const data = JSON.parse(await file.text())
      if (data.app !== 'kir-face-ai') throw new Error('Not a KIR Face AI backup')
      await store.importAll(data); await refresh()
      toast(`✅ Restored ${data.people.length} people, ${data.samples.length} photos`)
    } catch (e) { toast(e.message) }
  }
  const wipe = async () => {
    if (prompt('Type DELETE to erase ALL people, photos and logs') !== 'DELETE') return
    await store.wipe(); await refresh(); toast('All data erased')
  }

  return (
    <div>
      <Header title="Settings" sub="Saved on this device" />
      <Card className="mb-3 text-sm">
        <div><b>Storage:</b> {MODE === 'cloud' ? `☁️ Cloud (Supabase), synced across devices · ${session?.user?.email}` : '📱 This device only (browser storage)'}</div>
        <div className="text-muted mt-1">AI engine: {ai.backend ? ai.backend.toUpperCase() : 'loading'} · runs 100% on this device, faces are never sent to an AI service</div>
        {MODE === 'device' && <div className="mt-2"><Note warn>Clearing browser data deletes everything. Download a backup regularly, or connect Supabase for cloud sync (see README).</Note></div>}
      </Card>
      {FIELDS.map(([title, rows]) => (
        <Card key={title} className="mb-3">
          <h2 className="font-semibold mb-1">{title}</h2>
          {rows.map(([k, label, desc, type]) => (
            <div key={k} className="grid grid-cols-[1fr_130px] gap-3 items-center py-2.5 border-b border-line last:border-0">
              <div><div className="text-sm">{label}</div><div className="text-muted text-xs">{desc}</div></div>
              {type === 'bool' ? <select value={s[k] ? '1' : '0'} onChange={e => set(k, e.target.value === '1')}><option value="1">On</option><option value="0">Off</option></select>
                : Array.isArray(type) ? <select value={s[k]} onChange={e => set(k, e.target.value)}>{type.map(o => <option key={o} value={o}>{o === 'ssd' ? 'Accurate' : 'Fast'}</option>)}</select>
                  : type === 'text' ? <input value={s[k] ?? ''} onChange={e => set(k, e.target.value)} />
                    : <input type="number" step={type} value={s[k]} onChange={e => set(k, Number(e.target.value))} />}
            </div>
          ))}
        </Card>
      ))}
      <div className="flex flex-wrap gap-2 mb-6">
        <Btn v="primary" onClick={save}>Save settings</Btn>
        <Btn onClick={() => { setS({ ...DEFAULTS }) }}>Reset to defaults</Btn>
      </div>
      <Card>
        <h2 className="font-semibold mb-2">Data</h2>
        <div className="flex flex-wrap gap-2">
          <Btn onClick={backup}>⬇ Download backup</Btn>
          <label className="border rounded-[10px] px-3.5 py-2 text-sm bg-panel2 border-line cursor-pointer">⬆ Restore backup
            <input type="file" accept=".json,application/json" hidden onChange={e => e.target.files[0] && restore(e.target.files[0])} /></label>
          <Btn v="danger" onClick={wipe}>Erase all data</Btn>
          {supabase && <Btn onClick={() => supabase.auth.signOut()}>Log out</Btn>}
        </div>
      </Card>
    </div>
  )
}
