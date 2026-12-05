import { useEffect, useState } from 'react'
import { Btn, Modal, Note, useApp } from './ui'
import { TEMPLATE, attendanceRows, printHtml, timesheetHtml, totals, download, importAttendance, readAttendanceCsv, rowsToCsv, weeksRange, ymd } from '../lib/attendance'

const fmt = ts => new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

/** Export attendance for selected weeks, and import (mass upload) a corrected/typed CSV. */
export default function WeeksModal({ open, onClose, date, onImported }) {
  const { people, refresh, toast } = useApp()
  const [start, setStart] = useState(date)
  const [count, setCount] = useState(1)
  const [busy, setBusy] = useState('')
  const [file, setFile] = useState(null)        // { name, rows, errors }
  const [replace, setReplace] = useState(true)
  const [createMissing, setCreateMissing] = useState(true)
  const [result, setResult] = useState(null)
  const [summary, setSummary] = useState(null)

  useEffect(() => { if (open) { setStart(date); setResult(null); setSummary(null) } }, [open, date])

  const range = weeksRange(start, count)
  const shift = w => { setSummary(null); const d = new Date(start + 'T00:00:00'); d.setDate(d.getDate() + 7 * w); setStart(ymd(d)) }

  const exportCsv = async () => {
    setBusy('export')
    try {
      const rows = await attendanceRows(range.from, range.to, people)
      if (!rows.length) toast('No attendance in those weeks')
      else {
        download(rowsToCsv(rows), `kir-attendance-${range.label.replace(' to ', '_to_')}.csv`)
        const t = totals(rows); setSummary({ ...t, noRate: [...new Set(rows.filter(r => !r.rate).map(r => r.name))] })
        toast(`⬇ ${rows.length} record(s) exported`)
      }
    } catch (e) { toast(e.message) }
    setBusy('')
  }

  const print = async () => {
    setBusy('print')
    try {
      const rows = await attendanceRows(range.from, range.to, people)
      if (!rows.length) toast('No attendance in those weeks')
      else {
        const t = totals(rows); setSummary({ ...t, noRate: [...new Set(rows.filter(r => !r.rate).map(r => r.name))] })
        printHtml(timesheetHtml(rows, range.label))
      }
    } catch (e) { toast(e.message) }
    setBusy('')
  }

  const pick = async ev => {
    const f = ev.target.files?.[0]; ev.target.value = ''
    if (!f) return
    setResult(null)
    setFile({ name: f.name, ...readAttendanceCsv(await f.text(), people) })
  }

  const doImport = async () => {
    setBusy('import')
    try {
      const r = await importAttendance(file.rows, { people, replace, createMissing, onProgress: (i, n) => setBusy(`import ${i}/${n}`) })
      setResult(r); setFile(null)
      await refresh(); await onImported?.()
      toast(`✅ ${r.added} attendance record(s) imported`)
    } catch (e) { toast(e.message) }
    setBusy('')
  }

  const newNames = file ? [...new Set(file.rows.filter(r => !r.person).map(r => r.name))] : []

  return (
    <Modal open={open} onClose={onClose} title="📅 Attendance by week">
      <div className="grid gap-4 text-sm">
        <section className="grid gap-2">
          <b>1. Export</b>
          <div className="flex flex-wrap gap-2 items-center">
            <label className="text-muted text-xs">Week of</label>
            <input type="date" value={start} onChange={e => { if (e.target.value) { setStart(e.target.value); setSummary(null) } }} />
            <select value={count} onChange={e => { setCount(+e.target.value); setSummary(null) }}>
              {[1, 2, 3, 4, 5, 6, 8, 12].map(n => <option key={n} value={n}>{n} week{n > 1 ? 's' : ''}</option>)}
            </select>
          </div>
          <div className="flex flex-wrap gap-2">
            <Btn sm onClick={() => shift(-1)}>◀ Earlier</Btn>
            <Btn sm onClick={() => { setStart(ymd(new Date())); setSummary(null) }}>This week</Btn>
            <Btn sm onClick={() => shift(1)}>Later ▶</Btn>
          </div>
          <div className="text-muted text-xs">{range.label} (Mon–Sun)</div>
          <div className="grid grid-cols-2 gap-2">
            <Btn v="primary" disabled={!!busy} onClick={exportCsv}>{busy === 'export' ? 'Exporting…' : '⬇ Export CSV'}</Btn>
            <Btn v="primary" disabled={!!busy} onClick={print}>{busy === 'print' ? 'Preparing…' : '🖨 Print timesheet'}</Btn>
          </div>
          {summary && <Note>Total: <b>{summary.days}</b> day(s) · <b>{summary.hours.toFixed(2)}</b> hours · Salary <b>{summary.salary.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</b>
            {summary.noRate.length > 0 && <div className="mt-1 text-warn">No pay rate set for: {summary.noRate.join(', ')} (salary 0). Set it in People → person → Edit.</div>}</Note>}
          <div className="text-muted text-xs">One row per person per day: Date, Name, Role, Time In, Time Out, Hours, Rate, Salary, a Total pay line per worker, and the overall TOTAL. Print gives a summary with Total Pay per worker, Grand Total and signature lines.</div>
        </section>

        <section className="grid gap-2 border-t border-line pt-3">
          <b>2. Import (mass upload)</b>
          <div className="text-muted text-xs">Edit the exported file (fix times, add missing days or people), save it as CSV, then upload it here.
            Needed columns: <b>Date, Name, Time In</b>. Time Out and Role are optional.</div>
          <div className="flex flex-wrap gap-2">
            <label className={`border rounded-[10px] px-3.5 py-2 bg-panel2 border-line cursor-pointer ${busy ? 'opacity-50 pointer-events-none' : ''}`}>
              ⬆ Choose CSV file<input type="file" accept=".csv,text/csv" className="hidden" onChange={pick} />
            </label>
            <Btn onClick={() => download(TEMPLATE, 'kir-attendance-template.csv')}>Blank template</Btn>
          </div>

          {file && <>
            <div className="text-xs"><b>{file.name}</b>: {file.rows.length} record(s) ready{file.errors.length ? `, ${file.errors.length} problem(s)` : ''}</div>
            {file.errors.length > 0 && <Note warn>
              <div className="max-h-28 overflow-y-auto">{file.errors.slice(0, 50).map(e => <div key={e}>⚠ {e}</div>)}</div>
              <div className="mt-1">Rows with problems are skipped. Fix them in the file and upload again if needed.</div>
            </Note>}
            {file.rows.length > 0 && <>
              <div className="max-h-56 overflow-auto border border-line rounded-lg">
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-panel"><tr className="text-muted text-left">{['Date', 'Name', 'In', 'Out'].map(h => <th key={h} className="p-1.5 font-medium">{h}</th>)}</tr></thead>
                  <tbody>{file.rows.map(r => (
                    <tr key={r.line} className="border-t border-line">
                      <td className="p-1.5 whitespace-nowrap">{r.day}</td>
                      <td className="p-1.5">{r.name}{!r.person && <span className="text-warn"> (new)</span>}</td>
                      <td className="p-1.5">{fmt(r.ts)}</td>
                      <td className="p-1.5">{fmt(r.last_ts)}{new Date(r.last_ts).getDate() !== new Date(r.ts).getDate() ? ' (+1 day)' : ''}</td>
                    </tr>))}</tbody>
                </table>
              </div>
              {newNames.length > 0 && <label className="flex gap-2 items-start text-xs">
                <input type="checkbox" checked={createMissing} onChange={e => setCreateMissing(e.target.checked)} />
                <span>Add {newNames.length} name(s) not in People yet ({newNames.slice(0, 5).join(', ')}{newNames.length > 5 ? '…' : ''}). Unticked = skip their rows. Register their face later in People.</span>
              </label>}
              <label className="flex gap-2 items-start text-xs">
                <input type="checkbox" checked={replace} onChange={e => setReplace(e.target.checked)} />
                <span><b>Use the file's times as correct.</b> Existing records for the same person on the same day are set aside (kept as "ignored", not deleted). Untick to only add.</span>
              </label>
              <Btn v="good" disabled={!!busy} onClick={doImport}>{busy.startsWith('import') ? `Importing… ${busy.slice(7)}` : `Import ${file.rows.length} record(s)`}</Btn>
            </>}
          </>}

          {result && <Note>✅ Imported {result.added} record(s){result.created ? `, added ${result.created} new person(s)` : ''}
            {result.replaced ? `, set aside ${result.replaced} old record(s)` : ''}{result.skipped ? `, skipped ${result.skipped} (already imported or name not added)` : ''}.</Note>}
        </section>
      </div>
    </Modal>
  )
}
