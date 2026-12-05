# KIR Face AI: phone-based face recognition that learns

A web app that turns any phone, tablet or laptop camera into a face recognition system. It doesn't need CCTV, a PC server or a paid AI service: **the AI runs inside the browser** on the device itself.

- 📷 **Scan:** live recognition with name boxes, front/back camera, **kiosk mode** (big "Welcome, Jade!" greeting for time-in at a shop or office entrance)
- 🧠 **Teach on the spot:** tap *Teach* on an unknown face, type a name, and it's recognized from then on
- 🎯 **Guided registration:** auto-captures 6 angles (straight, left, right, up, smile, glasses/cap)
- 🤖 **Self-learning:** saves new looks of people it's very sure about (lighting, angle, glasses)
- 🧠 **Review:** strangers grouped by look-alike faces. Name a group and the AI learns from it
- 📋 **Logs:** attendance (first/last seen per day), all events, CSV export, *Fix* wrong names
- 📈 **Training:** self-test accuracy %, per-person quality, look-alike warnings
- 💾 Works **on-device** (no setup) or with **Supabase cloud sync** (multi-device, login)

---

## 1. Deploy to Vercel (about 5 minutes)

1. Create a GitHub repo (e.g. `kir-face-ai`) and upload this folder. Don't include `node_modules`.
   ```bash
   git init && git add . && git commit -m "KIR Face AI"
   git remote add origin https://github.com/<you>/kir-face-ai.git
   git push -u origin main
   ```
2. **vercel.com → Add New → Project → Import** the repo. Vercel detects **Vite** automatically. Click **Deploy**.
3. Open the `https://….vercel.app` link on your phone → allow camera → **Start camera**.
   Phone browser menu → **Add to Home Screen**: it opens like an app.

> The camera only works on **HTTPS** (Vercel provides it) or `localhost`.

At this point everything is saved **on that device only** (browser storage). Use *Settings → Download backup* regularly, or add Supabase.

## 2. Optional: cloud sync with Supabase (multi-device + login)

1. **supabase.com → New project**
2. **SQL Editor → New query** → paste all of `supabase.sql` → **Run**
3. **Project Settings → API** → copy the **Project URL** and the **anon public** key
4. **Vercel → your project → Settings → Environment Variables**, add:
   - `VITE_SUPABASE_URL` = Project URL
   - `VITE_SUPABASE_ANON_KEY` = anon key
5. **Vercel → Deployments → ⋯ → Redeploy**
6. Open the app → **Create account** → log in on every device with the same account.

Tip: *Authentication → Providers → Email* → turn off "Confirm email" if you don't want confirmation emails.
Each account only sees its own data (Row Level Security), so one deployment can serve several clients, each with their own login.

Moving from device mode to cloud: *Settings → Download backup* (before adding Supabase) → after login, *Restore backup*.

## 3. Run locally (for development)

```bash
npm install
npm run dev        # http://localhost:5173
```
Put Supabase keys in `.env` (copy `.env.example`) to test cloud mode.

## 4. Getting good accuracy

| Do | Why |
|---|---|
| Register with **Guided capture** (6 angles) | Variety of angles matters more than number of photos |
| 5+ photos per person | Self-test shows "add more" below 5 |
| Good, even light on the face | Backlight (bright window behind) ruins recognition |
| Face fills ≥ 1/4 of the screen | Small faces show "Move closer" |
| Check **Training** weekly | Fix look-alike confusions early |

Settings → **Match threshold**: raise (0.55–0.60) if it mixes people up; lower (0.45) if registered people show as Unknown.
Older phones: Settings → Face detector → **Fast**, and lower *AI checks per second* to 2.

## 5. Weekly attendance: export and mass upload

**Logs → 📅 Weeks**
1. **Export:** pick a week (◀ Earlier / This week / Later ▶) and how many weeks (1–12) → **Export CSV**.
   One row per person per day: `Date, Day, Name, Role, Time In, Time Out, Hours, Rate, Pay Basis, Salary, Sightings, Device`, a **Total pay** line under each worker, and the overall **TOTAL** row (days, hours, salary).
   **🖨 Print timesheet** prints (or saves as PDF) a summary with **Total Pay per worker**, the **Grand Total**, signature lines, then the daily details per worker.
   - Set each person's pay rate in **People → person → Edit**: *per day* (paid the rate for each day present) or *per hour* (rate × hours from Time In to Time Out).
   - Cloud (Supabase) users: run `supabase.sql` again once in the SQL Editor to add the pay rate columns. It's safe to re-run.
2. Open it in Excel or Google Sheets. Fix wrong times, add missing days, add people (e.g. paper logbook entries). Save as **CSV**.
3. **Import:** *Choose CSV file*. The app shows a preview and lists any rows it can't read before saving anything.
   - Needed columns: `Date, Name, Time In`. `Time Out` and `Role` are optional. *Blank template* gives an empty file.
   - Dates: `2026-12-01` or `12/01/2026`. Times: `08:05`, `8:05 AM`, `5pm`. Time out earlier than time in = night shift (ends next day).
   - Names are matched to People (capital letters don't matter). New names can be added automatically.
   - **Use the file's times as correct** (on by default): older records of that person on that day are set aside, so the file's Time In/Out are the ones shown. Nothing is deleted. Uploading the same file twice doesn't create duplicates.

## 6. How it works

| Part | Tech |
|---|---|
| Face detection | SSD MobileNet v1 / Tiny Face Detector (TensorFlow.js, `@vladmandic/face-api`, MIT) |
| Face signature | 128-number descriptor (ResNet-34 based); same person ≈ close numbers |
| Matching | nearest training photo; match score = 1 − distance |
| Learning | every training photo adds a signature. No slow re-training: new faces work instantly |
| Storage | IndexedDB (device) or Supabase Postgres (cloud) |
| App | React 19 + Vite + Tailwind CSS 4, hosted on Vercel |

Models (≈12 MB) are in `public/models` and download once per device (cached).

## 7. Privacy (Philippines)

Face photos and signatures are **sensitive personal information** under the Data Privacy Act (RA 10173).
- Get consent from people you register (staff, members)
- Post a notice where kiosk mode is used ("Face recognition in use for attendance")
- Use *Delete* on a person to erase all their photos when they leave
- Faces are processed on the device. Nothing is sent to any AI service. With Supabase, data is stored in **your** project only.
