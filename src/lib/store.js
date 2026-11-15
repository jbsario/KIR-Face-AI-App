// Storage: Supabase (cloud, multi-device) when configured, otherwise this device (IndexedDB).
// Same API for both, so the rest of the app doesn't care where data lives.
import { createClient } from '@supabase/supabase-js'

const SB_URL = import.meta.env.VITE_SUPABASE_URL
const SB_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY
export const supabase = SB_URL && SB_KEY ? createClient(SB_URL, SB_KEY) : null
export const MODE = supabase ? 'cloud' : 'device'

const now = () => Date.now()
const uid = () => crypto.randomUUID()
const toArr = d => (d ? Array.from(d) : null)
const toF32 = d => (d ? Float32Array.from(d) : null)

// ------------------------------------------------------------------ IndexedDB (device)
let dbp = null
function idb() {
  if (!dbp) dbp = new Promise((resolve, reject) => {
    const r = indexedDB.open('kir-face-ai', 1)
    r.onupgradeneeded = () => {
      const db = r.result
      db.createObjectStore('people', { keyPath: 'id' })
      db.createObjectStore('samples', { keyPath: 'id' }).createIndex('person_id', 'person_id')
      const ev = db.createObjectStore('events', { keyPath: 'id' })
      ev.createIndex('ts', 'ts'); ev.createIndex('status', 'status')
    }
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error)
  })
  return dbp
}
const reqP = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error) })
async function tx(store, mode, fn) {
  const db = await idb()
  const t = db.transaction(store, mode)
  const out = await fn(t.objectStore(store))
  await new Promise((res, rej) => { t.oncomplete = res; t.onerror = () => rej(t.error) })
  return out
}
const all = (store, index, range) => tx(store, 'readonly', s => reqP((index ? s.index(index) : s).getAll(range)))
const get = (store, id) => tx(store, 'readonly', s => reqP(s.get(id)))
const put = (store, obj) => tx(store, 'readwrite', s => reqP(s.put(obj)))
const del = (store, id) => tx(store, 'readwrite', s => reqP(s.delete(id)))

const device = {
  people: {
    list: async () => (await all('people')).sort((a, b) => a.name.localeCompare(b.name)),
    get: id => get('people', id),
    add: async ({ name, role = '' }) => { const p = { id: uid(), name: name.trim(), role, active: true, created_at: now() }; await put('people', p); return p },
    update: async (id, patch) => put('people', { ...(await get('people', id)), ...patch }),
    remove: async id => {
      for (const s of await all('samples', 'person_id', id)) await del('samples', s.id)
      for (const e of await all('events')) if (e.person_id === id) await put('events', { ...e, person_id: null, name: '(deleted)', status: 'ignored', image: null })
      await del('people', id)
    },
  },
  samples: {
    all: async () => (await all('samples')).map(({ image, ...s }) => s),
    byPerson: async pid => (await all('samples', 'person_id', pid)).sort((a, b) => b.created_at - a.created_at),
    add: async s => { const r = { id: uid(), created_at: now(), ...s, descriptor: toArr(s.descriptor) }; await put('samples', r); return r },
    remove: id => del('samples', id),
  },
  events: {
    add: async e => { const r = { id: uid(), ts: now(), seen: 1, ...e, descriptor: toArr(e.descriptor) }; await put('events', r); return r },
    update: async (id, patch) => { const e = await get('events', id); if (e) await put('events', { ...e, ...patch, ...(patch.descriptor ? { descriptor: toArr(patch.descriptor) } : {}) }) },
    list: async ({ from = 0, to = 9e15, status, person_id, limit = 500 } = {}) =>
      (await all('events', 'ts', IDBKeyRange.bound(from, to)))
        .filter(e => (!status || e.status === status) && (!person_id || e.person_id === person_id))
        .sort((a, b) => b.ts - a.ts).slice(0, limit),
    byIds: async ids => (await Promise.all(ids.map(id => get('events', id)))).filter(Boolean),
  },
  exportAll: async () => ({ app: 'kir-face-ai', version: 1, exported: now(),
    people: await all('people'), samples: await all('samples'), events: await all('events') }),
  importAll: async data => {
    for (const p of data.people || []) await put('people', p)
    for (const s of data.samples || []) await put('samples', s)
    for (const e of data.events || []) await put('events', e)
  },
  wipe: async () => { for (const s of ['people', 'samples', 'events']) await tx(s, 'readwrite', st => reqP(st.clear())) },
}

// ------------------------------------------------------------------ Supabase (cloud)
const check = ({ data, error }) => { if (error) throw new Error(error.message); return data }
const sbSample = s => s && { ...s, descriptor: toF32(s.descriptor) }

const cloud = {
  people: {
    list: async () => check(await supabase.from('people').select('*').order('name')),
    get: async id => check(await supabase.from('people').select('*').eq('id', id).maybeSingle()),
    add: async ({ name, role = '' }) => check(await supabase.from('people').insert({ name: name.trim(), role }).select().single()),
    update: async (id, patch) => check(await supabase.from('people').update(patch).eq('id', id)),
    remove: async id => {
      check(await supabase.from('samples').delete().eq('person_id', id))
      check(await supabase.from('events').update({ person_id: null, name: '(deleted)', status: 'ignored', image: null }).eq('person_id', id))
      check(await supabase.from('people').delete().eq('id', id))
    },
  },
  samples: {
    all: async () => {
      const out = []
      for (let from = 0; ; from += 1000) {
        const rows = check(await supabase.from('samples').select('id, person_id, descriptor, source, quality, created_at').range(from, from + 999))
        out.push(...rows.map(sbSample))
        if (rows.length < 1000) return out
      }
    },
    byPerson: async pid => check(await supabase.from('samples').select('*').eq('person_id', pid).order('created_at', { ascending: false })).map(sbSample),
    add: async s => sbSample(check(await supabase.from('samples').insert({ ...s, descriptor: toArr(s.descriptor) }).select().single())),
    remove: async id => check(await supabase.from('samples').delete().eq('id', id)),
  },
  events: {
    add: async e => check(await supabase.from('events').insert({ ts: now(), seen: 1, ...e, descriptor: toArr(e.descriptor) }).select().single()),
    update: async (id, patch) => check(await supabase.from('events').update(patch.descriptor ? { ...patch, descriptor: toArr(patch.descriptor) } : patch).eq('id', id)),
    list: async ({ from = 0, to = 9e15, status, person_id, limit = 500 } = {}) => {
      let q = supabase.from('events').select('*').gte('ts', from).lt('ts', to).order('ts', { ascending: false }).limit(limit)
      if (status) q = q.eq('status', status)
      if (person_id) q = q.eq('person_id', person_id)
      return check(await q)
    },
    byIds: async ids => check(await supabase.from('events').select('*').in('id', ids)),
  },
  exportAll: async () => ({ app: 'kir-face-ai', version: 1, exported: now(),
    people: check(await supabase.from('people').select('*')),
    samples: check(await supabase.from('samples').select('*')),
    events: check(await supabase.from('events').select('*')) }),
  importAll: async data => {
    const strip = r => { const { user_id, ...x } = r; return x }
    if (data.people?.length) check(await supabase.from('people').upsert(data.people.map(strip)))
    if (data.samples?.length) check(await supabase.from('samples').upsert(data.samples.map(strip)))
    for (let i = 0; i < (data.events || []).length; i += 500)
      check(await supabase.from('events').upsert(data.events.slice(i, i + 500).map(strip)))
  },
  wipe: async () => {
    check(await supabase.from('events').delete().gte('ts', 0))
    check(await supabase.from('samples').delete().not('id', 'is', null))
    check(await supabase.from('people').delete().not('id', 'is', null))
  },
}

export const store = supabase ? cloud : device

// ------------------------------------------------------------------ settings (per device)
export const DEFAULTS = {
  threshold: 0.50,          // min match score (1 - distance) to call someone by name
  min_face_px: 80,          // ignore smaller faces
  scan_fps: 4,              // AI checks per second
  detector: 'ssd',          // ssd = accurate, tiny = fast (older phones)
  log_every_sec: 60,        // log the same person at most once per this
  unknown_merge_sec: 60,    // same stranger within this time = one event
  auto_learn: true,
  auto_learn_min: 0.62,     // learn only from very confident matches
  auto_learn_max_sim: 0.80, // ...that look different from existing photos
  max_auto_samples: 20,
  cluster_threshold: 0.45,  // grouping strangers in Review
  kiosk_message: 'Welcome',
  device_name: 'Phone',
}
export function loadSettings() {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem('kir-face-settings') || '{}') } }
  catch { return { ...DEFAULTS } }
}
export function saveSettings(s) { localStorage.setItem('kir-face-settings', JSON.stringify(s)); return s }
