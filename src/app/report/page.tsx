'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import { BarChart3, Scale, Clock } from 'lucide-react';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/client';
import {
  localGetAllRuns,
  localGetDemandsWithConsumers,
  localGetTurns,
  localGetZones,
} from '@/lib/localStore';
import {
  buildScheduleResult,
  runFcfsInstant,
  type DemandInput,
  type ScheduleResult,
} from '@/lib/scheduler';
import type { Consumer, Demand, Run, Turn, Zone } from '@/types/database';

interface RunWithZone extends Run {
  zones?: Zone;
}

interface DemandWithConsumer extends Demand {
  consumers?: Consumer;
}

function computeHonestConclusion(
  actual: ScheduleResult,
  fcfs: ScheduleResult
): string {
  const csZeroAll = actual.zero_supply_count;
  const csZero60 = actual.zero_supply_first_60_count;
  const fcfsZero60 = fcfs.zero_supply_first_60_count;

  if (csZeroAll === 0 && fcfsZero60 > 0 && csZero60 < fcfsZero60) {
    return `With CurrentShare every consumer received supply (and ${
      actual.metrics.length - csZero60
    }/${actual.metrics.length} within the first 60 minutes); under FCFS, ${fcfsZero60} consumer(s) would have received nothing in the first 60 minutes.`;
  }

  if (actual.avg_waiting_min < fcfs.avg_waiting_min) {
    return `CurrentShare reduced average waiting time to ${actual.avg_waiting_min} min (vs ${fcfs.avg_waiting_min} min under FCFS) while serving ${
      actual.metrics.length - csZeroAll
    }/${actual.metrics.length} consumers.`;
  }

  if (actual.avg_waiting_min > fcfs.avg_waiting_min) {
    return `For this run, FCFS had a lower average waiting time (${fcfs.avg_waiting_min} min vs ${actual.avg_waiting_min} min) because CurrentShare rotated turns every quantum to prevent starvation.`;
  }

  return `Both CurrentShare and FCFS achieved an average waiting time of ${actual.avg_waiting_min} min across ${actual.metrics.length} consumers.`;
}

export default function FairnessReportPage() {
  const [runs, setRuns] = useState<RunWithZone[]>([]);
  const [selectedRunId, setSelectedRunId] = useState<string>('');
  const [demands, setDemands] = useState<DemandWithConsumer[]>([]);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [loading, setLoading] = useState(true);

  const loadRuns = useCallback(async () => {
    if (!isSupabaseConfigured()) {
      const zonesMap = new Map(localGetZones().map((z) => [z.id, z]));
      const list: RunWithZone[] = localGetAllRuns()
        .filter((r) => r.status === 'completed' || r.status === 'stopped')
        .reverse()
        .map((r) => ({ ...r, zones: zonesMap.get(r.zone_id) }));
      setRuns(list);
      if (list.length > 0 && !selectedRunId) {
        setSelectedRunId(list[0].id);
      }
      setLoading(false);
      return;
    }
    const supabase = createClient();
    const { data } = await supabase
      .from('runs')
      .select('*, zones(*)')
      .in('status', ['completed', 'stopped'])
      .order('ended_at', { ascending: false, nullsFirst: false });

    const list = (data as RunWithZone[]) ?? [];
    setRuns(list);
    if (list.length > 0 && !selectedRunId) {
      setSelectedRunId(list[0].id);
    }
    setLoading(false);
  }, [selectedRunId]);

  useEffect(() => {
    loadRuns();
  }, [loadRuns]);

  useEffect(() => {
    if (!selectedRunId) return;
    if (!isSupabaseConfigured()) {
      setDemands(localGetDemandsWithConsumers(selectedRunId));
      setTurns(localGetTurns(selectedRunId));
      return;
    }
    const supabase = createClient();

    Promise.all([
      supabase
        .from('demands')
        .select('*, consumers(*)')
        .eq('run_id', selectedRunId)
        .order('arrival_order', { ascending: true }),
      supabase
        .from('turns')
        .select('*')
        .eq('run_id', selectedRunId)
        .order('start_min', { ascending: true }),
    ]).then(([demRes, turnRes]) => {
      setDemands((demRes.data as DemandWithConsumer[]) ?? []);
      setTurns(turnRes.data ?? []);
    });
  }, [selectedRunId]);

  const selectedRun = useMemo(
    () => runs.find((r) => r.id === selectedRunId) ?? null,
    [runs, selectedRunId]
  );

  const reportData = useMemo(() => {
    if (!selectedRun || demands.length === 0) return null;

    const capacityKw = selectedRun.zones?.capacity_kw ?? 150;
    const budgetKwh = Number(selectedRun.energy_budget_kwh ?? 210);
    const demandNameMap = new Map<string, string>();
    for (const d of demands) {
      demandNameMap.set(d.id, d.consumers?.name ?? 'Consumer');
    }

    const mappedTurns = turns.map((t) => ({
      demand_id: t.demand_id,
      consumer: demandNameMap.get(t.demand_id) ?? 'Consumer',
      start_min: t.start_min,
      end_min: t.end_min,
    }));

    const actualResult = buildScheduleResult(
      demands.map((d) => ({
        id: d.id,
        consumer: d.consumers?.name ?? 'Consumer',
        kw_needed: d.kw_needed,
        minutes_needed: d.minutes_needed,
        minutes_received: d.minutes_received,
        total_waited_min: d.total_waited_min,
        finished_at_min: d.finished_at_min,
      })),
      mappedTurns,
      selectedRun.sim_minute,
      budgetKwh,
      selectedRun.end_reason
    );

    const fcfsInputs: DemandInput[] = demands.map((d) => ({
      id: d.id,
      consumer: d.consumers?.name ?? 'Consumer',
      kw_needed: d.kw_needed,
      minutes_needed: d.minutes_needed,
      urgent: d.urgent,
      arrival_order: d.arrival_order,
    }));

    const fcfsResult = runFcfsInstant(capacityKw, fcfsInputs, budgetKwh);
    const conclusion = computeHonestConclusion(actualResult, fcfsResult);

    const unmetDescriptions = actualResult.metrics
      .filter((m) => m.minutes_received < m.minutes_needed)
      .map(
        (m) =>
          `${m.consumer} still needed ${m.minutes_needed - m.minutes_received} more minutes.`
      );

    let endReasonText = 'All demands were completed.';
    if (selectedRun.end_reason === 'budget_exhausted') {
      endReasonText = `The run stopped because the energy budget finished.${
        unmetDescriptions.length > 0 ? ' ' + unmetDescriptions.join(' ') : ''
      }`;
    } else if (selectedRun.status === 'stopped') {
      endReasonText = `The run was stopped early.${
        unmetDescriptions.length > 0 ? ' ' + unmetDescriptions.join(' ') : ''
      }`;
    } else if (unmetDescriptions.length > 0) {
      endReasonText = unmetDescriptions.join(' ');
    }

    const consumedKwh = actualResult.total_energy_kwh;
    const remainingKwh = Math.max(0, budgetKwh - consumedKwh);

    return {
      actualResult,
      fcfsResult,
      conclusion,
      mappedTurns,
      budgetKwh,
      consumedKwh,
      remainingKwh,
      endReasonText,
    };
  }, [selectedRun, demands, turns]);

  if (loading) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
          Loading Fairness Report...
        </div>
      </div>
    );
  }

  if (runs.length === 0) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
          <BarChart3 className="mx-auto h-10 w-10 text-slate-400" />
          <h1 className="mt-3 text-lg font-bold text-slate-900">
            No Completed or Stopped Runs Yet
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Once an admin runs a power allocation and it finishes (or is stopped), its
            fairness metrics and FCFS comparison will appear here.
          </p>
        </div>
      </div>
    );
  }

  const totalKwh = reportData?.actualResult.total_energy_kwh || 0;
  const maxTurnEnd = Math.max(
    1,
    ...(reportData?.mappedTurns.map((t) => t.end_min) ?? [1])
  );

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6">
      {/* Header + Run Selector */}
      <div className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">
            Fairness Report
          </h1>
          <p className="text-sm text-slate-500">
            Energy distribution, turnaround metrics, and CurrentShare vs FCFS comparison
          </p>
        </div>

        <div className="sm:w-80">
          <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500">
            Select Completed / Stopped Run
          </label>
          <select
            value={selectedRunId}
            onChange={(e) => setSelectedRunId(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-amber-500 focus:outline-none"
          >
            {runs.map((r) => (
              <option key={r.id} value={r.id}>
                {r.zones?.name ?? 'Zone'} — {r.status.toUpperCase()} ({r.sim_minute} min, q={r.quantum_min}m)
              </option>
            ))}
          </select>
        </div>
      </div>

      {reportData && (
        <>
          {/* Energy Budget Summary */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="mb-3 text-xs font-bold uppercase tracking-wide text-slate-500">
              Energy Budget Summary
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
                <div className="text-xs text-slate-500">Total Budget</div>
                <div className="mt-0.5 font-mono text-lg font-bold text-slate-900">
                  {Number(reportData.budgetKwh.toFixed(2))} kWh
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
                <div className="text-xs text-slate-500">Total Consumed</div>
                <div className="mt-0.5 font-mono text-lg font-bold text-amber-700">
                  {Number(reportData.consumedKwh.toFixed(2))} kWh
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
                <div className="text-xs text-slate-500">Remaining</div>
                <div className="mt-0.5 font-mono text-lg font-bold text-emerald-700">
                  {Number(reportData.remainingKwh.toFixed(2))} kWh
                </div>
              </div>
            </div>
            <p className="mt-3 text-sm font-medium text-slate-800">
              {reportData.endReasonText}
            </p>
          </div>

          {/* Honest Conclusion Banner */}
          <div className="flex items-start gap-3 rounded-2xl border border-indigo-200 bg-indigo-50 p-4 text-indigo-950">
            <Scale className="mt-0.5 h-5 w-5 shrink-0 text-indigo-600" />
            <div>
              <div className="text-xs font-bold uppercase tracking-wide text-indigo-700">
                Fairness Conclusion
              </div>
              <p className="mt-0.5 text-sm font-medium">{reportData.conclusion}</p>
            </div>
          </div>

          {/* Per-Consumer Table */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="mb-3 text-base font-bold text-slate-900">
              Per-Consumer Breakdown
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs font-semibold uppercase tracking-wide text-slate-500">
                    <th className="py-2 pr-3">Consumer</th>
                    <th className="py-2 px-2 text-right">kW</th>
                    <th className="py-2 px-2 text-right">Needed (min)</th>
                    <th className="py-2 px-2 text-right">Received (min)</th>
                    <th className="py-2 px-2 text-right">Waiting (min)</th>
                    <th className="py-2 px-2 text-right">Turnaround (min)</th>
                    <th className="py-2 px-2 text-right">Energy (kWh)</th>
                    <th className="py-2 pl-2 text-right">Share %</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {reportData.actualResult.metrics.map((m) => {
                    const sharePct =
                      totalKwh > 0
                        ? ((m.energy_kwh / totalKwh) * 100).toFixed(1)
                        : '0.0';
                    return (
                      <tr key={m.demand_id}>
                        <td className="py-2.5 pr-3 font-medium text-slate-900">
                          {m.consumer}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono text-slate-700">
                          {m.kw_needed}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono text-slate-700">
                          {m.minutes_needed}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono font-semibold text-slate-900">
                          {m.minutes_received}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono text-slate-700">
                          {m.total_waited_min}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono text-slate-700">
                          {m.turnaround_min ?? '—'}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono text-slate-700">
                          {m.energy_kwh.toFixed(2)}
                        </td>
                        <td className="py-2.5 pl-2 text-right font-mono font-semibold text-amber-700">
                          {sharePct}%
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Chart + FCFS Comparison */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* Bar Chart */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="mb-3 text-base font-bold text-slate-900">
                Minutes Received per Consumer
              </h2>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={reportData.actualResult.metrics}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="consumer" tick={{ fontSize: 12 }} />
                    <YAxis tick={{ fontSize: 12 }} />
                    <Tooltip />
                    <Bar
                      dataKey="minutes_received"
                      name="Minutes Received"
                      fill="#f59e0b"
                      radius={[6, 6, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Engine vs FCFS Table */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="mb-3 text-base font-bold text-slate-900">
                CurrentShare Engine vs FCFS Comparison
              </h2>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs font-semibold uppercase tracking-wide text-slate-500">
                      <th className="py-2 pr-3">Metric</th>
                      <th className="py-2 px-2 text-right">CurrentShare</th>
                      <th className="py-2 pl-2 text-right">FCFS</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    <tr>
                      <td className="py-3 pr-3 font-medium text-slate-700">
                        Average Waiting Time
                      </td>
                      <td className="py-3 px-2 text-right font-mono font-semibold text-emerald-700">
                        {reportData.actualResult.avg_waiting_min} min
                      </td>
                      <td className="py-3 pl-2 text-right font-mono text-slate-700">
                        {reportData.fcfsResult.avg_waiting_min} min
                      </td>
                    </tr>
                    <tr>
                      <td className="py-3 pr-3 font-medium text-slate-700">
                        Average Turnaround Time
                      </td>
                      <td className="py-3 px-2 text-right font-mono font-semibold text-emerald-700">
                        {reportData.actualResult.avg_turnaround_min} min
                      </td>
                      <td className="py-3 pl-2 text-right font-mono text-slate-700">
                        {reportData.fcfsResult.avg_turnaround_min} min
                      </td>
                    </tr>
                    <tr>
                      <td className="py-3 pr-3 font-medium text-slate-700">
                        Consumers with Zero Supply (Total)
                      </td>
                      <td className="py-3 px-2 text-right font-mono font-semibold text-slate-900">
                        {reportData.actualResult.zero_supply_count}
                      </td>
                      <td className="py-3 pl-2 text-right font-mono text-slate-700">
                        {reportData.fcfsResult.zero_supply_count}
                      </td>
                    </tr>
                    <tr>
                      <td className="py-3 pr-3 font-medium text-slate-700">
                        Zero Supply in First 60 Minutes
                      </td>
                      <td className="py-3 px-2 text-right font-mono font-semibold text-slate-900">
                        {reportData.actualResult.zero_supply_first_60_count}
                      </td>
                      <td className="py-3 pl-2 text-right font-mono text-slate-700">
                        {reportData.fcfsResult.zero_supply_first_60_count}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* Gantt-style Turn Timeline */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
                <Clock className="h-4 w-4 text-amber-500" />
                Gantt-Style Turn Timeline
              </h2>
              <span className="font-mono text-xs text-slate-500">
                0 &rarr; {maxTurnEnd} min
              </span>
            </div>

            <div className="space-y-3">
              {demands.map((d) => {
                const consumerTurns = reportData.mappedTurns.filter(
                  (t) => t.demand_id === d.id
                );
                return (
                  <div key={d.id} className="space-y-1">
                    <div className="flex items-center justify-between text-xs font-medium text-slate-700">
                      <span>
                        {d.consumers?.name ?? 'Consumer'} ({d.kw_needed} kW)
                      </span>
                      <span className="font-mono text-slate-500">
                        {consumerTurns
                          .map((t) => `[${t.start_min}-${t.end_min}]`)
                          .join(' ')}
                      </span>
                    </div>
                    <div className="relative h-7 w-full overflow-hidden rounded-lg bg-slate-100">
                      {consumerTurns.map((t, idx) => {
                        const leftPct = (t.start_min / maxTurnEnd) * 100;
                        const widthPct =
                          ((t.end_min - t.start_min) / maxTurnEnd) * 100;
                        return (
                          <div
                            key={`${t.demand_id}-${idx}`}
                            title={`${t.consumer}: ${t.start_min}–${t.end_min} min`}
                            className="absolute top-1 bottom-1 flex items-center justify-center rounded bg-amber-500 px-1 text-[10px] font-bold text-white shadow-xs"
                            style={{
                              left: `${leftPct}%`,
                              width: `${Math.max(widthPct, 1.5)}%`,
                            }}
                          >
                            {t.end_min - t.start_min}m
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
