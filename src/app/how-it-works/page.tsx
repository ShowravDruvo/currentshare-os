import { Cpu, Zap, ArrowRight, CheckCircle2 } from 'lucide-react';

export default function HowItWorksPage() {
  const osMappings = [
    { power: 'Consumer', os: 'Process' },
    { power: "Zone's total kW pool", os: 'CPU capacity' },
    {
      power: 'kW a consumer needs',
      os: 'Size of the resource the process wants',
    },
    { power: 'Minutes a consumer needs', os: 'Burst time' },
    { power: 'One turn', os: 'Time quantum (30 minutes)' },
    { power: 'Waiting consumers', os: 'Ready queue' },
  ];

  const rules = [
    'Time moves in 1-minute simulated ticks. Scheduling decisions happen only at turn boundaries (at minute 0 or when a running turn ends).',
    'Each turn lasts at most one time quantum (default 30 minutes), and ends early if the consumer receives all the minutes it needed.',
    'Capacity is strictly respected: at any minute, the sum of kW of all running consumers never exceeds the zone’s total kW pool.',
    'Aging prevents starvation: Priority Level = (Urgent ? 1 : 0) + floor(total_waited_min / 30). Waiting time accumulates and never resets.',
    'Decision order sorts the ready queue by: (1) highest Priority Level, (2) fewest minutes received so far, (3) earliest arrival order.',
    'Backfilling: the scheduler walks the sorted ready queue and starts every consumer that fits into the remaining free kW capacity.',
  ];

  return (
    <div className="mx-auto max-w-5xl space-y-8 px-4 py-8 sm:px-6">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
            <Cpu className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-slate-900">
              How CurrentShare Works
            </h1>
            <p className="text-sm text-slate-600">
              Operating System CPU Scheduling applied to fair electrical power allocation
            </p>
          </div>
        </div>
      </div>

      {/* OS Mapping Table */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="mb-4 text-lg font-bold text-slate-900">
          Power Grid &rarr; Operating System Mapping
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <th className="py-2.5 pr-4">Power Station Concept</th>
                <th className="py-2.5 pl-4">OS CPU Scheduling Term</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {osMappings.map((row) => (
                <tr key={row.power}>
                  <td className="py-3 pr-4 font-medium text-slate-900">
                    {row.power}
                  </td>
                  <td className="py-3 pl-4 font-semibold text-indigo-700">
                    {row.os}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Engine Rules */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="mb-4 text-lg font-bold text-slate-900">
          Scheduling Engine Rules
        </h2>
        <ol className="space-y-3">
          {rules.map((rule, idx) => (
            <li key={idx} className="flex items-start gap-3 text-sm text-slate-700">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-900 text-xs font-bold text-white">
                {idx + 1}
              </span>
              <span className="pt-0.5">{rule}</span>
            </li>
          ))}
        </ol>
      </section>

      {/* Worked Zone Example */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="mb-4 flex items-center gap-2">
          <Zap className="h-5 w-5 text-amber-500" />
          <h2 className="text-lg font-bold text-slate-900">
            Worked Example: Zone 1 (150 kW Pool vs 180 kW Demand)
          </h2>
        </div>

        <p className="mb-4 text-sm text-slate-600">
          Suppose Zone 1 has a <strong className="text-slate-900">150 kW</strong>{' '}
          pool (CPU capacity) and four consumers with a combined demand of{' '}
          <strong className="text-slate-900">180 kW</strong> (60 + 20 + 90 + 10).
          Because 180 kW &gt; 150 kW, everyone cannot be served at once — turns
          (time quantum = 30 min) are required:
        </p>

        <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { name: 'Hospital', kw: 60, min: 60, tag: 'Urgent' },
            { name: 'School', kw: 20, min: 30, tag: 'Normal' },
            { name: 'Housing', kw: 90, min: 90, tag: 'Normal' },
            { name: 'Others', kw: 10, min: 30, tag: 'Normal' },
          ].map((c) => (
            <div
              key={c.name}
              className="rounded-xl border border-slate-200 bg-slate-50 p-3"
            >
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-900">{c.name}</span>
                <span
                  className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                    c.tag === 'Urgent'
                      ? 'bg-rose-100 text-rose-700'
                      : 'bg-slate-200 text-slate-700'
                  }`}
                >
                  {c.tag}
                </span>
              </div>
              <div className="mt-1 font-mono text-xs text-slate-600">
                {c.kw} kW &bull; {c.min} min
              </div>
            </div>
          ))}
        </div>

        <div className="space-y-2.5 rounded-xl border border-amber-200 bg-amber-50/60 p-4 text-sm text-slate-800">
          <div className="flex items-center gap-2 font-semibold text-slate-900">
            <ArrowRight className="h-4 w-4 text-amber-600" />
            Minute 0 (Initial Turn Boundary):
          </div>
          <p className="pl-6 text-slate-700">
            Hospital (Urgent, P1, 60 kW) starts first, leaving 90 kW free. Next in
            order is School (P0, 20 kW) &rarr; fits (70 kW free). Housing (90 kW)
            does not fit in 70 kW, so backfilling skips it and starts Others (10 kW)
            &rarr; 60 kW free.
          </p>
          <div className="flex items-center gap-2 font-semibold text-slate-900">
            <ArrowRight className="h-4 w-4 text-amber-600" />
            Minute 30 (Next Turn Boundary):
          </div>
          <p className="pl-6 text-slate-700">
            School and Others finish! Hospital has 30 min left (waited 0 min &rarr;
            P1). Housing waited 30 min &rarr; aged to P1, with 0 min received, so
            Housing (90 kW) starts first, and Hospital (60 kW) backfills right
            alongside it (90 + 60 = 150 kW)!
          </p>
          <div className="flex items-center gap-2 font-semibold text-emerald-800">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            Minute 60 &amp; 120:
          </div>
          <p className="pl-6 text-slate-700">
            Hospital finishes at minute 60, and Housing completes its remaining turns
            by minute 120 — everyone gets a fair turn without overloading the 150 kW
            station.
          </p>
        </div>
      </section>
    </div>
  );
}
