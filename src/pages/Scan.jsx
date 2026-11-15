import { useEffect, useRef, useState } from 'react'
import { Btn, Card, EventRow, Header, Modal, Note, PersonPicker, Pill, Zoom, useApp } from '../components/ui'
import { Session, dayRange, score } from '../lib/engine'
import { cropFace, detectFaces, distance, faceQuality, toJpeg } from '../lib/face'
import { store } from '../lib/store'

export function useCamera(videoRef) {
  const [facing, setFacing] = useState('user')
  const [on, setOn] = useState(false)
  const [error, setError] = useState('')
  const streamRef = useRef(null)
  const stop = () => { streamRef.current?.getTracks().forEach(t => t.stop()); streamRef.current = null; setOn(false) }
  const start = async (face = facing) => {
    stop(); setError('')
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera needs HTTPS (works on Vercel or localhost)')
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: face, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false })
      streamRef.current = s
      videoRef.current.srcObject = s
      await videoRef.current.play()
      setFacing(face); setOn(true)
    } catch (e) {
      setError(e.name === 'NotAllowedError' ? 'Camera permission denied. Allow camera access in your browser settings.' : e.message)
    }
  }
  useEffect(() => stop, [])
  return { on, start, stop, facing, flip: () => start(facing === 'user' ? 'environment' : 'user'), error }
}

/** Draw face boxes + names on the overlay canvas. */
function draw(canvas, video, faces, mirror) {
  const W = video.videoWidth, H = video.videoHeight
  if (canvas.width !== W) canvas.width = W
  if (canvas.height !== H) canvas.height = H
  const ctx = canvas.getContext('2d')
  ctx.clearRect(0, 0, W, H)
  const lw = Math.max(2, W / 320), fs = Math.max(14, W / 40)
  for (const f of faces) {
    const { width: w, height: h, y } = f.box
    const x = mirror ? W - f.box.x - w : f.box.x
    const color = f.tooSmall ? '#8b98a6' : f.person ? '#2fbf71' : '#ef5050'
    const label = f.tooSmall ? 'Move closer' : f.person ? `${f.person.name} ${f.score.toFixed(2)}` : 'Unknown'
    ctx.strokeStyle = color; ctx.lineWidth = lw
    ctx.strokeRect(x, y, w, h)
    ctx.font = `600 ${fs}px system-ui, sans-serif`
    const tw = ctx.measureText(label).width
    ctx.fillStyle = color
    ctx.fillRect(x - lw / 2, y - fs * 1.45, tw + fs * 0.7, fs * 1.45)
    ctx.fillStyle = f.person ? '#06210f' : '#fff'
    ctx.fillText(label, x + fs * 0.3, y - fs * 0.38)
  }
}

export default function Scan() {
  const { ai, settings, index, refresh, toast, people, resolvePerson } = useApp()
  const videoRef = useRef(null)
  const canvasRef = useRef(null)
  const boxRef = useRef(null)
  const cam = useCamera(videoRef)
  const [live, setLive] = useState([])
  const [ms, setMs] = useState(0)
  const [feed, setFeed] = useState([])
  const [kiosk, setKiosk] = useState(false)
  const [greet, setGreet] = useState(null)
  const [teach, setTeach] = useState(null)
  const [busy, setBusy] = useState(false)
  const [zoom, setZoom] = useState(null)
  const sessionRef = useRef(null)

  if (!sessionRef.current) {
    sessionRef.current = new Session(index, settings, ev => {
      if (ev.event) setFeed(f => [ev.event, ...f].slice(0, 8))
      if (ev.type === 'known') { setGreet({ name: ev.person.name, role: ev.person.role, t: Date.now() }) }
      if (ev.type === 'learned') toast(`🧠 Learned a new look of ${ev.person.name}`)
    })
  }
  sessionRef.current.s = settings

  useEffect(() => { if (!greet) return; const t = setTimeout(() => setGreet(null), 5000); return () => clearTimeout(t) }, [greet])

  // ---------------------------------------------------------------- detection loop
  useEffect(() => {
    if (!cam.on || !ai.ready) return
    let stopped = false, timer
    const tick = async () => {
      if (stopped) return
      const v = videoRef.current, t0 = performance.now()
      if (v && v.readyState >= 2 && v.videoWidth) {
        try {
          const faces = await detectFaces(v, settings)
          if (stopped) return
          const ov = sessionRef.current.handle(faces, v, settings.device_name || 'Phone')
          draw(canvasRef.current, v, ov, cam.facing === 'user')
          setLive(ov)
          setMs(Math.round(performance.now() - t0))
        } catch (e) { console.error(e) }
      }
      timer = setTimeout(tick, Math.max(10, 1000 / settings.scan_fps - (performance.now() - t0)))
    }
    tick()
    return () => { stopped = true; clearTimeout(timer) }
  }, [cam.on, ai.ready, settings, cam.facing])

  // ---------------------------------------------------------------- teach from live view
  const openTeach = f => {
    const v = videoRef.current
    const crop = cropFace(v, f.box)
    setTeach({ image: toJpeg(crop), quality: faceQuality(f, crop), descriptor: f.descriptor, wrong: f.person })
  }
  const saveTeach = async pick => {
    setBusy(true)
    try {
      const pid = await resolvePerson(pick)
      await store.samples.add({ person_id: pid, descriptor: teach.descriptor, image: teach.image, source: teach.wrong ? 'correction' : 'scan', quality: teach.quality })
      // mark today's matching stranger events as this person
      const { from, to } = dayRange()
      const unk = await store.events.list({ from, to, status: 'unknown', limit: 300 })
      const name = (people.find(p => p.id === pid) || { name: pick.new_name }).name
      for (const e of unk)
        if (e.descriptor && score(distance(Float32Array.from(e.descriptor), teach.descriptor)) >= settings.cluster_threshold)
          await store.events.update(e.id, { status: 'labeled', person_id: pid, name })
      await refresh()
      setFeed(f => f.map(e => e.status === 'unknown' && e.descriptor &&
        score(distance(Float32Array.from(e.descriptor), teach.descriptor)) >= settings.cluster_threshold
        ? { ...e, status: 'labeled', person_id: pid, name } : e))
      toast(`✅ Learned! I'll recognize ${name} from now on`)
      setTeach(null)
    } catch (e) { toast(e.message) }
    setBusy(false)
  }

  const goKiosk = async () => {
    const k = !kiosk
    setKiosk(k)
    try { if (k) await boxRef.current.requestFullscreen?.(); else if (document.fullscreenElement) await document.exitFullscreen() } catch { /* not supported */ }
  }
  useEffect(() => { const f = () => { if (!document.fullscreenElement) setKiosk(false) }; document.addEventListener('fullscreenchange', f); return () => document.removeEventListener('fullscreenchange', f) }, [])

  const known = live.filter(f => f.person), unknown = live.filter(f => !f.person && !f.tooSmall)

  return (
    <div>
      {!kiosk && <Header title="Scan" sub="Point the camera at faces. The AI recognizes and learns in real time." />}
      {!people.length && !kiosk && <div className="mb-3"><Note>No one registered yet. Scan someone, tap <b>Teach</b> and type their name, or add people in <a href="#people" className="text-accent">People</a>.</Note></div>}

      <div ref={boxRef} className={kiosk ? 'fixed inset-0 z-50 bg-black flex flex-col' : ''}>
        <div className={`relative bg-black overflow-hidden ${kiosk ? 'flex-1 flex items-center justify-center' : 'rounded-xl border border-line'}`}>
          <div className="relative w-full">
            <video ref={videoRef} playsInline muted className={`w-full block ${cam.facing === 'user' ? '-scale-x-100' : ''} ${cam.on ? '' : 'hidden'}`} />
            <canvas ref={canvasRef} className={`absolute inset-0 w-full h-full pointer-events-none ${cam.on ? '' : 'hidden'}`} />
          </div>
          {!cam.on && (
            <div className="aspect-video flex flex-col items-center justify-center gap-3 text-muted p-6 text-center">
              <div className="text-5xl">📷</div>
              <Btn v="primary" disabled={!ai.ready} onClick={() => cam.start()}>{ai.ready ? 'Start camera' : 'Loading AI…'}</Btn>
              {cam.error && <div className="text-bad text-sm max-w-sm">{cam.error}</div>}
            </div>
          )}
          {greet && (
            <div className="absolute inset-x-3 bottom-3 rounded-2xl bg-good/95 text-[#06210f] px-5 py-4 text-center shadow-2xl">
              <div className={`${kiosk ? 'text-4xl' : 'text-2xl'} font-extrabold`}>{settings.kiosk_message || 'Welcome'}, {greet.name}!</div>
              <div className="font-semibold opacity-80">{greet.role && `${greet.role} · `}{new Date(greet.t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · logged ✓</div>
            </div>
          )}
          {kiosk && <button onClick={goKiosk} className="absolute top-3 right-3 bg-black/60 text-white rounded-lg px-3 py-1.5 text-sm">Exit kiosk</button>}
        </div>

        {cam.on && !kiosk && (
          <div className="flex flex-wrap items-center gap-2 mt-2.5">
            <Btn sm onClick={cam.flip}>🔄 Flip camera</Btn>
            <Btn sm onClick={goKiosk}>🖥 Kiosk mode</Btn>
            <Btn sm v="danger" onClick={() => { cam.stop(); setLive([]) }}>Stop</Btn>
            <span className="ml-auto flex gap-1.5">
              <Pill tone="good">● Live</Pill>
              <Pill>{live.length} face{live.length === 1 ? '' : 's'}</Pill>
              <Pill>{ms} ms</Pill>
            </span>
          </div>
        )}
      </div>

      {cam.on && live.length > 0 && (
        <div className="grid gap-2 mt-3">
          {known.map((f, i) => (
            <Card key={'k' + i} className="!p-3 flex items-center justify-between gap-2">
              <div><b className="text-good">{f.person.name}</b> <span className="text-muted text-sm">· match {f.score.toFixed(2)}{f.person.role && ` · ${f.person.role}`}</span></div>
              <Btn sm onClick={() => openTeach(f)}>Wrong?</Btn>
            </Card>
          ))}
          {unknown.map((f, i) => (
            <Card key={'u' + i} className="!p-3 flex items-center justify-between gap-2">
              <div><b className="text-bad">Unknown person</b> <span className="text-muted text-sm">· closest {f.score.toFixed(2)}</span></div>
              <Btn sm v="good" onClick={() => openTeach(f)}>🧠 Teach</Btn>
            </Card>
          ))}
        </div>
      )}

      {feed.length > 0 && (
        <div className="mt-5">
          <div className="flex justify-between items-center mb-2"><h2 className="font-semibold">This session</h2><a href="#logs" className="text-accent text-sm">All logs →</a></div>
          <div className="grid gap-1.5">{feed.map(e => <EventRow key={e.id} e={e} onZoom={setZoom} />)}</div>
        </div>
      )}

      <Modal open={!!teach} onClose={() => setTeach(null)} title={teach?.wrong ? `Not ${teach.wrong.name}? Who is it?` : 'Who is this?'}>
        {teach && <>
          <div className="flex gap-3 items-center mb-3">
            <img src={teach.image} className="w-24 h-24 rounded-xl object-cover" />
            <div className="text-sm text-muted">The AI saves this face as a training photo. Teach it a few angles for best results. Photo quality: {teach.quality}</div>
          </div>
          <PersonPicker people={people} busy={busy} onPick={saveTeach} cta="Teach AI" />
        </>}
      </Modal>
      <Zoom src={zoom} onClose={() => setZoom(null)} />
    </div>
  )
}
