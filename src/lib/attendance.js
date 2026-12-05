// Attendance for a range of weeks: export to CSV (one row per person per day)
// and import the same CSV back (mass upload / corrections with exact times).
import { store } from './store'

const DAY = 86400000
const pad = n => String(n).padStart(2, '0')
export const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const hm = ts => { const d = new Date(ts); return `${pad(d.getHours())}:${pad(d.getMinutes())}` }
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
export const IMPORT_DEVICE = 'Import'

/** Monday 00:00 of the week that contains dateStr (YYYY-MM-DD). */
export function weekStart(dateStr) {
  const d = new Date(dateStr + 'T00:00:00')
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7))
  return d
}

/** { from, to, label } for N weeks starting at the week of dateStr. */
export function weeksRange(dateStr, weeks) {
  const start = weekStart(dateStr)
  const end = new Date(start); end.setDate(end.getDate() + 7 * weeks)
  const last = new Date(end); last.setDate(last.getDate() - 1)
  return { from: start.getTime(), to: end.getTime(), label: `${ymd(start)} to ${ymd(last)}` }
}

/** All events in [from, to), fetched one day at a time (cloud returns max 1000 rows per request). */
async function eventsIn(from, to) {
  const out = []
  for (let t = from; t < to; ) {
    const d = new Date(t); d.setDate(d.getDate() + 1)
    const next = Math.min(d.getTime(), to)
    out.push(...await store.events.list({ from: t, to: next, limit: 5000 }))
    t = next
  }
  return out
}

/** One row per person per day: first seen = time in, last seen = time out. */
export async function attendanceRows(from, to, people) {
  const byId = new Map(people.map(p => [p.id, p]))
  const map = new Map()
  for (const e of await eventsIn(from, to)) {
    if (!e.person_id || e.status === 'ignored') continue
    const day = ymd(new Date(e.ts))
    const k = `${e.person_id}|${day}`
    const r = map.get(k) || { day, person_id: e.person_id, name: byId.get(e.person_id)?.name || e.name,
      role: byId.get(e.person_id)?.role || '', rate: Number(byId.get(e.person_id)?.rate) || 0,
      rate_type: byId.get(e.person_id)?.rate_type === 'hour' ? 'hour' : 'day', first: e.ts, last: e.last_ts || e.ts, n: 0, devices: new Set() }
    r.first = Math.min(r.first, e.ts); r.last = Math.max(r.last, e.last_ts || e.ts); r.n++
    if (e.camera) r.devices.add(e.camera)
    map.set(k, r)
  }
  return [...map.values()].sort((a, b) => a.day.localeCompare(b.day) || a.first - b.first)
}

export const CSV_HEADER = ['Date', 'Day', 'Name', 'Role', 'Time In', 'Time Out', 'Hours', 'Rate', 'Pay Basis', 'Salary', 'Sightings', 'Device']

export const hoursOf = r => (r.last - r.first) / 3600000
/** Per day = the day's rate if present that day. Per hour = rate × hours between time in and time out. */
export const salaryOf = r => (r.rate_type === 'hour' ? r.rate * hoursOf(r) : r.rate)
const money = n => (Math.round(n * 100) / 100).toFixed(2)

export function totals(rows) {
  return rows.reduce((t, r) => ({ hours: t.hours + hoursOf(r), salary: t.salary + salaryOf(r), days: t.days + 1 }), { hours: 0, salary: 0, days: 0 })
}

/** Rows grouped per worker (by name), each with its days and total pay. */
export function byWorker(rows) {
  const m = new Map()
  for (const r of rows) {
    const w = m.get(r.person_id) || { name: r.name, role: r.role, rate: r.rate, rate_type: r.rate_type, rows: [] }
    w.rows.push(r); m.set(r.person_id, w)
  }
  return [...m.values()].map(w => ({ ...w, rows: w.rows.sort((a, b) => a.day.localeCompare(b.day) || a.first - b.first), ...totals(w.rows) }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

const dayName = day => DAYS[new Date(day + 'T00:00:00').getDay()]
const basis = t => (t === 'hour' ? 'per hour' : 'per day')

/** CSV grouped per worker: their days, then a "Total pay" line per worker, then the overall TOTAL. */
export function rowsToCsv(rows) {
  const q = s => `"${String(s ?? '').replace(/"/g, '""')}"`
  const t = totals(rows), lines = [CSV_HEADER]
  for (const w of byWorker(rows)) {
    for (const r of w.rows) lines.push([r.day, dayName(r.day), r.name, r.role, hm(r.first), hm(r.last), hoursOf(r).toFixed(2),
      money(r.rate), basis(r.rate_type), money(salaryOf(r)), r.n, [...r.devices].join(' / ')])
    lines.push(['', '', `Total pay: ${w.name}`, `${w.days} day(s)`, '', '', w.hours.toFixed(2), '', '', money(w.salary), '', ''])
  }
  lines.push(['', '', 'TOTAL', `${t.days} day(s)`, '', '', t.hours.toFixed(2), '', '', money(t.salary), '', ''])
  // BOM so Excel opens names with ñ / accents correctly
  return '﻿' + lines.map(l => l.map(q).join(',')).join('\r\n')
}

// ------------------------------------------------------------------ print

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
const peso = n => Number(n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** Printable timesheet: summary (one line per worker with Total Pay + Grand Total), then daily details per worker. */
export function timesheetHtml(rows, label, title = 'Timesheet') {
  const ws = byWorker(rows), t = totals(rows)
  const summary = ws.map(w => `<tr><td>${esc(w.name)}</td><td>${esc(w.role)}</td><td class="n">${w.days}</td><td class="n">${w.hours.toFixed(2)}</td>
    <td class="n">${w.rate ? peso(w.rate) + ' ' + basis(w.rate_type) : '<i>no rate</i>'}</td><td class="n b">${peso(w.salary)}</td><td class="sig"></td></tr>`).join('')
  const details = ws.map(w => `<h3>${esc(w.name)}${w.role ? ` <small>· ${esc(w.role)}</small>` : ''}</h3>
    <table class="d"><thead><tr><th>Date</th><th>Day</th><th>Time In</th><th>Time Out</th><th class="n">Hours</th><th class="n">Pay</th></tr></thead><tbody>
    ${w.rows.map(r => `<tr><td>${r.day}</td><td>${dayName(r.day)}</td><td>${hm(r.first)}</td><td>${hm(r.last)}${new Date(r.last).getDate() !== new Date(r.first).getDate() ? ' (+1)' : ''}</td>
      <td class="n">${hoursOf(r).toFixed(2)}</td><td class="n">${peso(salaryOf(r))}</td></tr>`).join('')}
    </tbody><tfoot><tr><td colspan="4">Total pay: ${esc(w.name)} (${w.days} day${w.days === 1 ? '' : 's'})</td><td class="n">${w.hours.toFixed(2)}</td><td class="n">${peso(w.salary)}</td></tr></tfoot></table>`).join('')
  return `<div class="ts">
  <h1>${esc(title)}</h1><div class="sub">${esc(label)} · printed ${esc(new Date().toLocaleString())}</div>
  <h2>Summary</h2>
  <table><thead><tr><th>Worker</th><th>Role</th><th class="n">Days</th><th class="n">Hours</th><th class="n">Rate</th><th class="n">Total Pay</th><th>Signature</th></tr></thead>
  <tbody>${summary}</tbody>
  <tfoot><tr><td colspan="2">GRAND TOTAL (${ws.length} worker${ws.length === 1 ? '' : 's'})</td><td class="n">${t.days}</td><td class="n">${t.hours.toFixed(2)}</td><td></td><td class="n">${peso(t.salary)}</td><td></td></tr></tfoot></table>
  <div class="signs"><div>Prepared by</div><div>Approved by</div></div>
  <h2 class="pb">Daily details</h2>${details}
</div>`
}

/** Print using the page itself (works on phones, where pop-ups and iframes often don't print). */
export function printHtml(html) {
  let el = document.getElementById('print-root')
  if (!el) { el = document.createElement('div'); el.id = 'print-root'; document.body.appendChild(el) }
  el.innerHTML = html
  document.documentElement.classList.add('printing')
  const done = () => { document.documentElement.classList.remove('printing'); el.innerHTML = ''; window.removeEventListener('afterprint', done) }
  window.addEventListener('afterprint', done)
  setTimeout(() => window.print(), 50)
}

export function download(text, filename) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }))
  a.download = filename; a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}

/** Empty file with the right columns and an example row, for typing attendance by hand. */
export const TEMPLATE = '﻿' + [CSV_HEADER.join(','), `${ymd(new Date())},,Juan Dela Cruz,Staff,08:00,17:00,,,,,,`].join('\r\n')

// ------------------------------------------------------------------ import

/** Minimal CSV parser (quotes, commas or semicolons, CRLF). */
export function parseCsv(text) {
  text = text.replace(/^﻿/, '')
  const sep = (text.split(/\r?\n/)[0].match(/;/g) || []).length > (text.split(/\r?\n/)[0].match(/,/g) || []).length ? ';' : ','
  const rows = []; let row = [], cell = '', q = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++ }
      else if (c === '"') q = false
      else cell += c
    } else if (c === '"') q = true
    else if (c === sep) { row.push(cell); cell = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      row.push(cell); rows.push(row); row = []; cell = ''
    } else cell += c
  }
  row.push(cell); rows.push(row)
  return rows.filter(r => r.some(c => c.trim()))
}

/** "2026-12-01", "12/01/2026" (month/day/year, as Excel saves it) or "1-Dec-2026" → YYYY-MM-DD */
export function parseDate(s) {
  s = String(s || '').trim()
  let m
  if ((m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/))) return valid(+m[1], +m[2], +m[3])
  if ((m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/))) {
    const y = m[3].length === 2 ? 2000 + +m[3] : +m[3]
    return valid(y, +m[1], +m[2]) || valid(y, +m[2], +m[1]) // month/day first, then day/month
  }
  const d = new Date(s)
  return isNaN(d) ? null : ymd(d)
}
function valid(y, mo, d) {
  const x = new Date(y, mo - 1, d)
  return x.getFullYear() === y && x.getMonth() === mo - 1 && x.getDate() === d ? ymd(x) : null
}

/** "08:05", "8:05 AM", "08:05:30", "5pm", "0805" → minutes after midnight */
export function parseTime(s) {
  s = String(s || '').trim().toLowerCase().replace(/\s+/g, '')
  if (!s) return null
  const m = s.match(/^(\d{1,2})(?::?(\d{2}))?(?::(\d{2}))?(am|pm|a|p)?$/)
  if (!m) return null
  let h = +m[1]; const min = +(m[2] || 0)
  if (m[4]) { if (h < 1 || h > 12) return null; h = (h % 12) + (m[4][0] === 'p' ? 12 : 0) }
  if (h > 23 || min > 59) return null
  return h * 60 + min
}

const norm = s => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase()

/**
 * Read an attendance CSV. Needs columns Date, Name, Time In (Time Out, Role optional).
 * Returns { rows, errors } where each row has the exact start/end timestamps.
 */
export function readAttendanceCsv(text, people) {
  const table = parseCsv(text)
  if (!table.length) return { rows: [], errors: ['The file is empty'] }
  const head = table[0].map(norm)
  const col = (...names) => head.findIndex(h => names.includes(h))
  const ci = {
    date: col('date', 'petsa'), name: col('name', 'pangalan', 'employee', 'full name'), role: col('role', 'position'),
    in: col('time in', 'in', 'first seen', 'timein', 'time-in'), out: col('time out', 'out', 'last seen', 'timeout', 'time-out'),
  }
  const missing = [['date', 'Date'], ['name', 'Name'], ['in', 'Time In']].filter(([k]) => ci[k] < 0).map(([, l]) => l)
  if (missing.length) return { rows: [], errors: [`Missing column(s): ${missing.join(', ')}. First row must have: ${CSV_HEADER.join(', ')}`] }

  const byName = new Map(people.map(p => [norm(p.name), p]))
  const rows = [], errors = []
  table.slice(1).forEach((r, i) => {
    const line = i + 2, get = k => (ci[k] >= 0 ? r[ci[k]] ?? '' : '').trim()
    const name = get('name').replace(/\s+/g, ' '), day = parseDate(get('date'))
    const tin = parseTime(get('in')), tout = get('out') ? parseTime(get('out')) : tin
    if (!get('date') && /^(total|subtotal)\b/.test(norm(name))) return // total lines from an exported file
    if (!name) return errors.push(`Row ${line}: no name`)
    if (!day) return errors.push(`Row ${line} (${name}): can't read date "${get('date')}"`)
    if (tin == null) return errors.push(`Row ${line} (${name}): can't read Time In "${get('in')}"`)
    if (tout == null) return errors.push(`Row ${line} (${name}): can't read Time Out "${get('out')}"`)
    const base = new Date(day + 'T00:00:00').getTime()
    // Time out earlier than time in = night shift ending the next day
    const ts = base + tin * 60000, last_ts = base + tout * 60000 + (tout < tin ? DAY : 0)
    const person = byName.get(norm(name))
    rows.push({ line, day, name: person?.name || name, role: get('role'), person, ts, last_ts })
  })
  return { rows, errors }
}

/**
 * Save imported rows as attendance.
 * replace = for each person+day in the file, old records that day are set aside (status "ignored")
 * so the file's Time In / Time Out become the correct ones.
 */
export async function importAttendance(rows, { people, replace = true, createMissing = true, onProgress = () => {} }) {
  const byName = new Map(people.map(p => [norm(p.name), p]))
  let created = 0, added = 0, replaced = 0, skipped = 0
  const pidFor = async r => {
    const p = byName.get(norm(r.name))
    if (p) return p
    if (!createMissing) return null
    const np = await store.people.add({ name: r.name, role: r.role || '' })
    byName.set(norm(np.name), np); created++
    return np
  }

  // existing events for the days in the file, loaded once per day
  const cache = new Map()
  const dayEvents = async day => {
    if (!cache.has(day)) { const f = new Date(day + 'T00:00:00').getTime(); cache.set(day, await eventsIn(f, f + DAY)) }
    return cache.get(day)
  }

  let i = 0
  for (const r of rows) {
    onProgress(++i, rows.length)
    const p = await pidFor(r)
    if (!p) { skipped++; continue }
    const evs = (await dayEvents(r.day)).filter(e => e.person_id === p.id && e.status !== 'ignored')
    if (evs.some(e => e.camera === IMPORT_DEVICE && e.ts === r.ts && (e.last_ts || e.ts) === r.last_ts)) { skipped++; continue } // already imported
    if (replace) for (const e of evs) { await store.events.update(e.id, { status: 'ignored' }); e.status = 'ignored'; replaced++ }
    const ev = await store.events.add({ ts: r.ts, last_ts: r.last_ts, camera: IMPORT_DEVICE, person_id: p.id, name: p.name,
      score: 1, status: 'labeled', image: null, quality: 0, descriptor: null, seen: 1 })
    cache.get(r.day).push(ev); added++
  }
  return { added, created, replaced, skipped }
}
