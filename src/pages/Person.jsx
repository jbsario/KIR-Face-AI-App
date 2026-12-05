import { useEffect, useRef, useState } from 'react'
import { Avatar, Btn, Card, Empty, EventRow, Modal, Note, Zoom, useApp } from '../components/ui'
import { cropFace, detectFaces, distance, faceQuality, fileToImage, shrink, toJpeg } from '../lib/face'
import { store } from '../lib/store'
import { useCamera } from './Scan'

const STEPS = ['Look straight at the camera', 'Turn your head slightly LEFT', 'Turn your head slightly RIGHT',
  'Tilt your chin slightly UP', 'Big smile 😀', 'Glasses or cap on (if you wear them), or look straight again']

/** Guided registration: auto-captures one good, DIFFERENT photo per step. */
function GuidedCapture({ person, onDone, onClose }) {
  const { settings, ai, toast } = useApp()
  const videoRef = useRef(null)
  const cam = useCamera(videoRef)
  const [step, setStep] = useState(0)
  const [shots, setShots] = useState([])
  const [hint, setHint] = useState('')
  const state = useRef({ stepStart: Date.now(), shots: [] })

  useEffect(() => { cam.start('user') }, [])
  useEffect(() => {
    if (!cam.on || !ai.ready || step >= STEPS.length) return
    let stopped = false, timer
    state.current.stepStart = Date.now()
    const tick = async () => {
      if (stopped) return
      const v = videoRef.current
      if (v?.videoWidth) {
        const faces = await detectFaces(v, settings)
        if (stopped) return
        const f = faces[0]
        if (!faces.length) setHint('No face found. Face the camera')
        else if (faces.length > 1 && faces[1].box.width > f.box.width * 0.6) setHint('Only one person in view, please')
        else if (Math.min(f.box.width, f.box.height) < 110) setHint('Move closer')
        else {
          const crop = cropFace(v, f.box), q = faceQuality(f, crop)
          const tooSimilar = state.current.shots.some(s => distance(s.descriptor, f.descriptor) < 0.12)
          if (q < 0.55) setHint('Hold still, needs a sharper photo')
          else if (Date.now() - state.current.stepStart < 1200) setHint('Hold…')
          else if (tooSimilar && step > 0) setHint('Move your head a bit more')
          else {
            const shot = { descriptor: f.descriptor, image: toJpeg(crop), quality: q }
            state.current.shots.push(shot)
            setShots([...state.current.shots]); setHint('✓ Captured'); setStep(s => s + 1)
            return
          }
        }
      }
      timer = setTimeout(tick, 250)
    }
    tick()
    return () => { stopped = true; clearTimeout(timer) }
  }, [cam.on, ai.ready, step])

  const save = async () => {
    for (const s of shots) await store.samples.add({ person_id: person.id, ...s, source: 'capture' })
    cam.stop(); toast(`✅ Saved ${shots.length} training photos`); onDone()
  }
  const done = step >= STEPS.length

  return (
    <Modal open onClose={() => { cam.stop(); onClose() }} title={`Register ${person.name}`}>
      <div className="relative rounded-xl overflow-hidden bg-black">
        <video ref={videoRef} playsInline muted className="w-full block -scale-x-100" />
        {!done && <div className="absolute inset-x-0 top-0 bg-black/65 text-white text-center py-2.5 px-3 font-semibold">{STEPS[step]}</div>}
        {!done && hint && <div className="absolute inset-x-0 bottom-0 bg-black/65 text-warn text-center py-1.5 text-sm">{hint}</div>}
        {cam.error && <div className="p-4 text-bad text-sm">{cam.error}</div>}
      </div>
      <div className="flex gap-1.5 mt-3">
        {STEPS.map((_, i) => <div key={i} className={`h-1.5 flex-1 rounded ${i < step ? 'bg-good' : i === step ? 'bg-accent' : 'bg-panel2'}`} />)}
      </div>
      <div className="flex gap-1.5 mt-3 overflow-x-auto no-scrollbar">{shots.map((s, i) => <img key={i} src={s.image} className="w-14 h-14 rounded-lg object-cover" />)}</div>
      <div className="flex gap-2 mt-3">
        <Btn v="good" disabled={!shots.length} onClick={save}>Save {shots.length} photo{shots.length === 1 ? '' : 's'}</Btn>
        {!done && shots.length > 0 && <Btn onClick={() => setStep(STEPS.length)}>Finish early</Btn>}
      </div>
    </Modal>
  )
}

export default function Person({ arg }) {
  const { refresh, toast, settings } = useApp()
  const [p, setP] = useState(null)
  const [samples, setSamples] = useState([])
  const [events, setEvents] = useState([])
  const [guided, setGuided] = useState(false)
  const [upMsg, setUpMsg] = useState('')
  const [zoom, setZoom] = useState(null)
  const [form, setForm] = useState(null)

  const load = async () => {
    const [pp, s, e] = await Promise.all([store.people.get(arg), store.samples.byPerson(arg), store.events.list({ person_id: arg, limit: 30 })])
    setP(pp); setSamples(s); setEvents(e)
  }
  useEffect(() => { load().catch(e => toast(e.message)) }, [arg])

  const upload = async files => {
    const res = []
    for (const file of files) {
      setUpMsg(`Checking ${file.name}…`)
      try {
        const img = shrink(await fileToImage(file))
        const faces = await detectFaces(img, settings)
        if (!faces.length) { res.push(`❌ ${file.name}: no face found`); continue }
        const f = faces[0], crop = cropFace(img, f.box)
        await store.samples.add({ person_id: arg, descriptor: f.descriptor, image: toJpeg(crop), quality: faceQuality(f, crop), source: 'upload' })
        res.push(`✅ ${file.name}${faces.length > 1 ? ` (${faces.length} faces, used the biggest)` : ''}`)
      } catch (e) { res.push(`❌ ${file.name}: ${e.message}`) }
    }
    setUpMsg(res.join('\n')); await load(); await refresh()
  }

  if (!p) return <Empty>Loading…</Empty>
  const saveEdit = async () => {
    const rate = Math.max(0, Number(String(form.rate).replace(/[^0-9.]/g, '')) || 0)
    try {
      await store.people.update(p.id, { name: form.name.trim() || p.name, role: form.role.trim(), rate, rate_type: form.rate_type })
      setForm(null); await load(); await refresh(); toast('✅ Saved')
    } catch (e) { toast(/rate/.test(e.message) ? 'Cloud database needs updating: run supabase.sql again in Supabase SQL Editor' : e.message) }
  }
  const toggle = async () => { await store.people.update(p.id, { active: p.active === false }); await load(); await refresh() }
  const remove = async () => {
    if (!confirm(`Delete ${p.name} and ALL their face photos? This cannot be undone.`)) return
    await store.people.remove(p.id); await refresh(); location.hash = 'people'
  }
  const delSample = async id => { await store.samples.remove(id); await load(); await refresh() }

  return (
    <div>
      <a href="#people" className="text-accent text-sm">← People</a>
      <div className="flex items-center justify-between gap-3 flex-wrap my-3">
        <div className="flex items-center gap-3">
          <Avatar src={[...samples].sort((a, b) => b.quality - a.quality)[0]?.image} size={64} />
          <div><h1 className="text-xl font-bold">{p.name}</h1><div className="text-muted text-sm">{p.role || 'No role'} · {p.rate ? `${Number(p.rate).toFixed(2)} per ${p.rate_type === 'hour' ? 'hour' : 'day'} · ` : ''}{samples.length} training photo{samples.length === 1 ? '' : 's'}{p.active === false && ' · disabled'}</div></div>
        </div>
        <div className="flex gap-2"><Btn sm onClick={() => setForm({ name: p.name, role: p.role || '', rate: p.rate || '', rate_type: p.rate_type === 'hour' ? 'hour' : 'day' })}>Edit</Btn><Btn sm onClick={toggle}>{p.active === false ? 'Enable' : 'Disable'}</Btn><Btn sm v="danger" onClick={remove}>Delete</Btn></div>
      </div>
      {samples.length < 5 && <div className="mb-3"><Note>Add <b>{5 - samples.length}+ more photos</b> for reliable recognition. <b>Guided capture</b> takes 6 different angles automatically.</Note></div>}
      <Card>
        <h2 className="font-semibold mb-2.5">Add training photos</h2>
        <div className="flex flex-wrap gap-2">
          <Btn v="primary" onClick={() => setGuided(true)}>🎯 Guided capture (6 angles)</Btn>
          <label className="border rounded-[10px] px-3.5 py-2 text-sm bg-panel2 border-line cursor-pointer">📁 Upload photos
            <input type="file" accept="image/*" multiple hidden onChange={e => upload([...e.target.files])} /></label>
        </div>
        {upMsg && <pre className="text-muted text-xs mt-2 whitespace-pre-wrap font-sans">{upMsg}</pre>}
      </Card>
      <h2 className="font-semibold mt-5 mb-2">Training photos ({samples.length})</h2>
      {!samples.length ? <Empty>No photos yet</Empty> : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(92px,1fr))] gap-2">
          {samples.map(s => (
            <div key={s.id} className="relative aspect-square rounded-lg overflow-hidden bg-black">
              <img src={s.image} onClick={() => setZoom(s.image)} className="w-full h-full object-cover" />
              <span className={`absolute left-1 bottom-1 text-[10px] bg-black/70 px-1.5 rounded ${s.source === 'auto' ? 'text-warn' : ''}`}>{s.source === 'auto' ? '🧠 self-learned' : s.source} · {Number(s.quality).toFixed(2)}</span>
              <button onClick={() => delSample(s.id)} className="absolute right-1 top-1 bg-black/70 rounded w-6 h-6 text-white">×</button>
            </div>
          ))}
        </div>
      )}
      <h2 className="font-semibold mt-5 mb-2">Recent sightings</h2>
      <div className="grid gap-1.5">{events.length ? events.map(e => <EventRow key={e.id} e={e} onZoom={setZoom} />) : <Empty>Not seen yet</Empty>}</div>
      {guided && <GuidedCapture person={p} onClose={() => setGuided(false)} onDone={async () => { setGuided(false); await load(); await refresh() }} />}
      <Modal open={!!form} onClose={() => setForm(null)} title={`Edit ${p.name}`}>
        {form && <div className="grid gap-2.5 text-sm">
          <label className="grid gap-1"><span className="text-muted text-xs">Name</span>
            <input value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} /></label>
          <label className="grid gap-1"><span className="text-muted text-xs">Role</span>
            <input value={form.role} placeholder="Staff, Cashier…" onChange={e => setForm({ ...form, role: e.target.value })} /></label>
          <div className="grid gap-1"><span className="text-muted text-xs">Pay rate (used for Salary in the weekly time sheet)</span>
            <div className="flex gap-2">
              <input className="flex-1 min-w-0" inputMode="decimal" placeholder="e.g. 610" value={form.rate} onChange={e => setForm({ ...form, rate: e.target.value })} />
              <select value={form.rate_type} onChange={e => setForm({ ...form, rate_type: e.target.value })}>
                <option value="day">per day</option><option value="hour">per hour</option>
              </select>
            </div>
            <span className="text-muted text-xs">Per day: paid the rate for each day present. Per hour: rate × hours from Time In to Time Out.</span>
          </div>
          <Btn v="good" onClick={saveEdit}>Save</Btn>
        </div>}
      </Modal>
      <Zoom src={zoom} onClose={() => setZoom(null)} />
    </div>
  )
}
