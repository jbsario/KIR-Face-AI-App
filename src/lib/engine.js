// Recognition + learning logic (shared by all pages).
import { cropFace, distance, faceQuality, toJpeg } from './face'
import { store } from './store'

const f32 = d => (d instanceof Float32Array ? d : Float32Array.from(d))
export const score = dist => Math.max(0, Math.round((1 - dist) * 1000) / 1000)

// ------------------------------------------------------------------ index of known faces
export class FaceIndex {
  constructor() { this.items = []; this.people = new Map() }
  async load() {
    const [people, samples] = await Promise.all([store.people.list(), store.samples.all()])
    this.people = new Map(people.map(p => [p.id, p]))
    this.items = samples
      .filter(s => this.people.get(s.person_id)?.active !== false && s.descriptor)
      .map(s => ({ id: s.id, person_id: s.person_id, source: s.source, created_at: s.created_at, d: f32(s.descriptor) }))
    return this
  }
  /** Best match -> { person, score } (person null if below threshold) */
  match(desc, threshold) {
    let best = null, bestD = 9
    for (const it of this.items) {
      const d = distance(desc, it.d)
      if (d < bestD) { bestD = d; best = it }
    }
    const sc = score(bestD)
    return best && sc >= threshold ? { person: this.people.get(best.person_id), score: sc } : { person: null, score: sc }
  }
  closestOwn(pid, desc) {
    let m = 9
    for (const it of this.items) if (it.person_id === pid) m = Math.min(m, distance(desc, it.d))
    return score(m)
  }
  add(sample) { this.items.push({ ...sample, d: f32(sample.descriptor) }) }
}

// ------------------------------------------------------------------ live session (Scan page)
export class Session {
  constructor(index, settings, onChange = () => {}) {
    this.index = index; this.s = settings; this.onChange = onChange
    this.lastLog = new Map(); this.lastAuto = new Map(); this.recentUnknown = []
  }

  /** Process one frame's detections. Returns overlay info for drawing. */
  handle(faces, source, camera = 'Phone') {
    const out = []
    const t = Date.now()
    for (const f of faces) {
      if (Math.min(f.box.width, f.box.height) < this.s.min_face_px) {
        out.push({ ...f, tooSmall: true }); continue
      }
      const m = this.index.match(f.descriptor, this.s.threshold)
      out.push({ ...f, person: m.person, score: m.score })
      if (m.person) this.#known(f, m, source, camera, t)
      else this.#unknown(f, source, camera, t)
    }
    return out
  }

  #snap(f, source) {
    const c = cropFace(source, f.box)
    return { image: toJpeg(c), quality: faceQuality(f, c) }
  }

  #known(f, m, source, camera, t) {
    const pid = m.person.id
    if (t - (this.lastLog.get(pid) || 0) >= this.s.log_every_sec * 1000) {
      this.lastLog.set(pid, t)
      const { image, quality } = this.#snap(f, source)
      store.events.add({ camera, person_id: pid, name: m.person.name, score: m.score, status: 'known',
        image, quality, descriptor: f.descriptor }).then(e => this.onChange({ type: 'known', event: e, person: m.person }))
    }
    // Self-learning: very confident match that shows a NEW look (angle, light, glasses, cap)
    if (!this.s.auto_learn || m.score < this.s.auto_learn_min) return
    if (Math.min(f.box.width, f.box.height) < 100 || t - (this.lastAuto.get(pid) || 0) < 300000) return
    if (this.index.closestOwn(pid, f.descriptor) >= this.s.auto_learn_max_sim) return
    const { image, quality } = this.#snap(f, source)
    if (quality < 0.6) return
    this.lastAuto.set(pid, t)
    learnAuto(pid, f.descriptor, image, quality, this.s.max_auto_samples).then(s => {
      this.index.add(s)
      this.onChange({ type: 'learned', person: m.person })
    })
  }

  #unknown(f, source, camera, t) {
    const win = this.s.unknown_merge_sec * 1000
    this.recentUnknown = this.recentUnknown.filter(u => t - u.t < win)
    const same = this.recentUnknown.find(u => score(distance(u.d, f.descriptor)) >= this.s.cluster_threshold)
    if (same) {
      same.t = t; same.seen++
      const { image, quality } = this.#snap(f, source)
      const patch = { seen: same.seen, last_ts: t }
      if (quality > same.q + 0.05) Object.assign(patch, { image, quality, descriptor: f.descriptor }), same.q = quality, same.d = f.descriptor
      same.p = same.p.then(id => id && store.events.update(id, patch).then(() => id))
      return
    }
    const { image, quality } = this.#snap(f, source)
    const u = { d: f.descriptor, t, q: quality, seen: 1 }
    u.p = store.events.add({ camera, person_id: null, name: 'Unknown', score: 0, status: 'unknown',
      image, quality, descriptor: f.descriptor, last_ts: t })
      .then(e => { this.onChange({ type: 'unknown', event: e }); return e.id })
      .catch(() => null)
    this.recentUnknown.push(u)
  }
}

async function learnAuto(pid, descriptor, image, quality, max) {
  const autos = (await store.samples.byPerson(pid)).filter(s => s.source === 'auto').sort((a, b) => a.created_at - b.created_at)
  while (autos.length >= max) await store.samples.remove(autos.shift().id)
  return store.samples.add({ person_id: pid, descriptor, image, source: 'auto', quality })
}

// ------------------------------------------------------------------ teaching
/** Add training samples from events (best quality first, skip near-duplicates). */
export async function learnFromEvents(events, pid, source = 'review', maxNew = 5) {
  const kept = []
  for (const e of [...events].sort((a, b) => (b.quality || 0) - (a.quality || 0))) {
    if (!e.descriptor || !e.image) continue
    const d = f32(e.descriptor)
    if (kept.some(k => distance(k, d) < 0.15)) continue
    await store.samples.add({ person_id: pid, descriptor: d, image: e.image, source, quality: e.quality || 0 })
    kept.push(d)
    if (kept.length >= maxNew) break
  }
  return kept.length
}

/** Group strangers that look alike (Review page). */
export function clusterUnknowns(events, threshold) {
  const clusters = []
  for (const e of [...events].sort((a, b) => (b.quality || 0) - (a.quality || 0))) {
    if (!e.descriptor) continue
    const d = f32(e.descriptor)
    const c = clusters.find(c => score(distance(c.rep, d)) >= threshold)
    if (c) c.items.push(e)
    else clusters.push({ rep: d, items: [e] })
  }
  return clusters.sort((a, b) => b.items.reduce((n, e) => n + (e.seen || 1), 0) - a.items.reduce((n, e) => n + (e.seen || 1), 0))
}

/** Self-test: match every photo against all OTHER photos (leave-one-out). */
export function selfTest(people, samples, threshold) {
  const names = new Map(people.map(p => [p.id, p.name]))
  const items = samples.filter(s => s.descriptor && names.has(s.person_id)).map(s => ({ ...s, d: f32(s.descriptor) }))
  const per = new Map(), conf = new Map()
  let ok = 0, tested = 0
  for (const a of items) {
    if (items.filter(b => b.person_id === a.person_id).length < 2) continue
    let best = null, bd = 9, ownSum = 0, ownN = 0
    for (const b of items) {
      if (b === a) continue
      const d = distance(a.d, b.d)
      if (d < bd) { bd = d; best = b }
      if (b.person_id === a.person_id) { ownSum += score(d); ownN++ }
    }
    const good = best.person_id === a.person_id && score(bd) >= threshold
    tested++; ok += good
    const p = per.get(a.person_id) || { n: 0, ok: 0, cons: [] }
    p.n++; p.ok += good; p.cons.push(ownN ? ownSum / ownN : 0); per.set(a.person_id, p)
    if (best.person_id !== a.person_id && score(bd) >= threshold) {
      const k = [names.get(a.person_id), names.get(best.person_id)].sort().join(' ↔ ')
      conf.set(k, (conf.get(k) || 0) + 1)
    }
  }
  const counts = new Map()
  items.forEach(s => counts.set(s.person_id, (counts.get(s.person_id) || 0) + 1))
  const perPerson = people.map(p => {
    const r = per.get(p.id)
    return { id: p.id, name: p.name, photos: counts.get(p.id) || 0,
      accuracy: r ? Math.round(100 * r.ok / r.n) : null,
      consistency: r ? Math.round(100 * r.cons.reduce((x, y) => x + y, 0) / r.cons.length) / 100 : null }
  }).sort((a, b) => (a.accuracy ?? 101) - (b.accuracy ?? 101))
  const bySource = {}
  items.forEach(s => { bySource[s.source] = (bySource[s.source] || 0) + 1 })
  return { accuracy: tested ? Math.round(1000 * ok / tested) / 10 : null, tested, samples: items.length,
    people: counts.size, perPerson, bySource, confusions: [...conf].map(([k, n]) => ({ pair: k, count: n })) }
}

// ------------------------------------------------------------------ misc
export const dayRange = (dateStr) => {
  const d = dateStr ? new Date(dateStr + 'T00:00:00') : new Date()
  const from = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  return { from, to: from + 86400000 }
}
export const todayStr = () => {
  const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
export const fmtTime = ts => new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
export const fmtDT = ts => new Date(ts).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
