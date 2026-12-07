# CurrentShare: Everyone Gets a Fair Turn When the Lights Go Out

Operating System Lab project demonstrating **CPU Scheduling** applied to fair electrical power allocation in a single-zone power station.

## OS Concept Mapping

| Power Station Concept | OS CPU Scheduling Term |
|---|---|
| Consumer | Process |
| Zone's total kW pool | CPU capacity |
| kW a consumer needs | Size of the resource the process wants |
| Minutes a consumer needs | Burst time |
| One turn | Time quantum (30 minutes) |
| Waiting consumers | Ready queue |

---

## Tech Stack

- **Next.js (App Router)** + **TypeScript** + **Tailwind CSS**
- **Supabase** (PostgreSQL + Auth + Realtime)
- **Recharts** (Fairness Report charts)
- **Deploy Target**: Vercel

---

## Environment Variables (Supabase + Vercel)

Set these in `.env.local` for local development and in **Vercel → Project Settings → Environment Variables** for deployment:

```env
NEXT_PUBLIC_SUPABASE_URL=https://your-project-id.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-supabase-anon-key
```

> Only the public Supabase anon key is used in client code. No service-role key is exposed to the browser.

---

## Supabase Setup

1. Create a new Supabase project.
2. Open the **SQL Editor** in Supabase and run the entire contents of [`supabase/schema.sql`](supabase/schema.sql). This creates the 5 tables (`zones`, `consumers`, `runs`, `demands`, `turns`), enables Row Level Security (public read, authenticated admin write), and enables Supabase Realtime.
3. In **Authentication → Users**, create the single admin demo account:
   - **Email**: `admin@currentshare.local`
   - **Password**: `CurrentShareDemo2026!`
   *(Make sure "Auto Confirm User" is checked when creating the user in Supabase Auth.)*

---

## Running Locally

```bash
npm install
cp .env.example .env.local
# Fill in NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY in .env.local
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

### Running Automated Engine Tests

```bash
npm test
```

---

## Class Demo Script (Step-by-Step)

1. **Login as Admin**: Open `/login`, sign in with `admin@currentshare.local` / `CurrentShareDemo2026!`.
2. **Load Demo Scenario**: In the **Admin Panel** (`/admin`), click **Load Demo Scenario**. This creates `Zone 1` (150 kW pool) with 4 consumers (`Hospital` 60 kW Urgent, `School` 20 kW, `Housing` 90 kW, `Others` 10 kW) and a 30-minute quantum draft run.
3. **Start the Run at 300x**: In the **Run Console**, select speed **300x** and click **Start**.
4. **Show the Live Board**: Open `/` (**Live Board**) in a tab (or side-by-side) and point at:
   - The **Power Flow Diagram** (animated dashed lines flowing to active consumers)
   - The **Live Processing Table** (showing `Received`, `Waiting`, `Priority Level`, and `Status`)
   - The **Ready Queue** and **Turn Log** updating at turn boundaries.
5. **Pause**: Return to `/admin` and click **Pause** to inspect mid-run state, or let the run complete (or click **Stop**).
6. **Open the Fairness Report**: Navigate to `/report` (**Fairness Report**), select the completed/stopped run, and show:
   - Per-consumer energy share (`kWh` and `Share %`)
   - The Recharts bar chart of minutes received
   - The **CurrentShare Engine vs FCFS Comparison** and the computed fairness conclusion
   - The Gantt-style turn timeline.
