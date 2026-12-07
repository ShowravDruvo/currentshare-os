'use client';

import React, { useMemo } from 'react';
import {
  Zap,
  Clock,
  CheckCircle2,
  PauseCircle,
  PlayCircle,
  AlertTriangle,
  Activity,
} from 'lucide-react';
import { getPriorityLevel } from '@/lib/scheduler';
import type { Consumer, Demand, Run, Turn, Zone } from '@/types/database';

export interface DemandWithConsumer extends Demand {
  consumers?: Consumer;
}

interface LiveBoardViewProps {
  zone: Zone | null;
  run: Run | null;
  demands: DemandWithConsumer[];
  turns: Turn[];
  connectionMode?: 'realtime' | 'polling' | 'idle';
}

export function LiveBoardView({
  zone,
  run,
  demands,
  turns,
  connectionMode = 'realtime',
}: LiveBoardViewProps) {
  const capacityKw = zone?.capacity_kw ?? 150;

  const usedKw = useMemo(
    () =>
      demands
        .filter((d) => d.status === 'running')
        .reduce((sum, d) => sum + d.kw_needed, 0),
    [demands]
  );

  const capacityPct = Math.min(100, Math.round((usedKw / capacityKw) * 100));

  const budgetKwh = Number(run?.energy_budget_kwh ?? 210);
  const consumedKwh = useMemo(
    () =>
      demands.reduce(
        (sum, d) => sum + (d.kw_needed * d.minutes_received) / 60,
        0
      ),
    [demands]
  );
  const remainingKwh = Math.max(0, budgetKwh - consumedKwh);
  const energyPct =
    budgetKwh > 0
      ? Math.min(100, Math.round((consumedKwh / budgetKwh) * 100))
      : 0;

  // Ready queue in exact engine decision order:
  // (a) priority level desc, (b) minutes_received asc, (c) arrival_order asc
  const waitingQueue = useMemo(() => {
    return [...demands]
      .filter((d) => d.status === 'waiting' && d.minutes_received < d.minutes_needed)
      .sort((a, b) => {
        const prioA = getPriorityLevel(a.urgent, a.total_waited_min);
        const prioB = getPriorityLevel(b.urgent, b.total_waited_min);
        if (prioB !== prioA) return prioB - prioA;
        if (a.minutes_received !== b.minutes_received) {
          return a.minutes_received - b.minutes_received;
        }
        return a.arrival_order - b.arrival_order;
      });
  }, [demands]);

  const completedDemands = useMemo(
    () => demands.filter((d) => d.status === 'done'),
    [demands]
  );

  if (!zone || !run) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
        <Zap className="mx-auto h-10 w-10 text-amber-500" />
        <h2 className="mt-3 text-lg font-semibold text-slate-900">
          No Active Power Allocation Run Yet
        </h2>
        <p className="mt-1 text-sm text-slate-600">
          An admin can log in to create a zone, load the demo scenario, and start a
          live scheduling run.
        </p>
      </div>
    );
  }

  const statusBadgeStyle: Record<string, string> = {
    running: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    paused: 'bg-amber-100 text-amber-800 border-amber-200',
    completed: 'bg-indigo-100 text-indigo-800 border-indigo-200',
    stopped: 'bg-rose-100 text-rose-800 border-rose-200',
    draft: 'bg-slate-100 text-slate-700 border-slate-200',
  };

  // SVG geometry for flow diagram
  const svgHeight = Math.max(260, demands.length * 76 + 32);
  const stationX = 70;
  const stationY = svgHeight / 2;

  return (
    <div className="space-y-6">
      {/* Header Bar: Zone, Status, Big Simulated Clock, Capacity Bar */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">
                {zone.name}
              </h1>
              <span
                className={`inline-flex items-center gap-1 rounded-full border px-3 py-0.5 text-xs font-bold uppercase tracking-wide ${
                  statusBadgeStyle[run.status] ?? statusBadgeStyle.draft
                }`}
              >
                {run.status === 'running' && <Activity className="h-3.5 w-3.5 animate-pulse" />}
                {run.status === 'paused' && <PauseCircle className="h-3.5 w-3.5" />}
                {run.status === 'completed' && <CheckCircle2 className="h-3.5 w-3.5" />}
                {run.status}
              </span>
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">
                Time Quantum: {run.quantum_min} min
              </span>
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-500">
                {connectionMode === 'realtime' ? 'Live: Realtime' : 'Live: 5s Polling'}
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              CPU Capacity: {capacityKw} kW pool &bull; Processes: {demands.length} consumers
            </p>
          </div>

          {/* Big Simulated Clock */}
          <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-900 px-4 py-2.5 text-white">
            <Clock className="h-6 w-6 text-amber-400" />
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Simulated Clock
              </div>
              <div className="font-mono text-2xl font-bold leading-none">
                {run.sim_minute} <span className="text-sm font-normal text-slate-300">min</span>
              </div>
            </div>
          </div>
        </div>

        {/* Capacity Bar */}
        <div className="mt-5">
          <div className="mb-1.5 flex items-center justify-between text-sm">
            <span className="font-medium text-slate-700">
              Now using <span className="font-bold text-slate-900">{usedKw}</span> of{' '}
              <span className="font-bold text-slate-900">{capacityKw} kW</span> (CPU capacity)
            </span>
            <span className="font-mono text-xs font-semibold text-slate-600">
              {capacityPct}% utilized
            </span>
          </div>
          <div className="h-3.5 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className={`h-full rounded-full transition-all duration-500 ${
                usedKw > 0 ? 'bg-amber-500' : 'bg-slate-300'
              }`}
              style={{ width: `${capacityPct}%` }}
            />
          </div>
        </div>

        {/* Energy Budget Bar */}
        <div className="mt-4">
          <div className="mb-1.5 flex items-center justify-between text-sm">
            <span className="font-medium text-slate-700">
              Energy used:{' '}
              <span className="font-bold text-slate-900">
                {Number(consumedKwh.toFixed(2))}
              </span>{' '}
              of{' '}
              <span className="font-bold text-slate-900">
                {Number(budgetKwh.toFixed(2))} kWh
              </span>{' '}
              <span className="text-slate-500">
                ({Number(remainingKwh.toFixed(2))} kWh left)
              </span>
            </span>
            <span className="font-mono text-xs font-semibold text-slate-600">
              {energyPct}% used
            </span>
          </div>
          <div className="h-3.5 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className={`h-full rounded-full transition-all duration-500 ${
                remainingKwh <= 0.001
                  ? 'bg-rose-500'
                  : consumedKwh > 0
                    ? 'bg-emerald-500'
                    : 'bg-slate-300'
              }`}
              style={{ width: `${energyPct}%` }}
            />
          </div>
        </div>

        {/* Live Step Summary Banner */}
        <div className="mt-4 flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700">
          <span
            className={`h-2.5 w-2.5 shrink-0 rounded-full ${
              run.status === 'running'
                ? 'animate-ping bg-emerald-500'
                : run.status === 'completed'
                  ? 'bg-indigo-500'
                  : 'bg-amber-500'
            }`}
          />
          {run.status === 'completed' ? (
            <span className="font-medium text-emerald-800">
              {run.end_reason === 'budget_exhausted'
                ? `Run ended at minute ${run.sim_minute} because the ${Number(
                    budgetKwh.toFixed(2)
                  )} kWh energy budget finished.`
                : `All ${demands.length} consumers finished at minute ${run.sim_minute}.`}{' '}
              Open <strong>Fairness Report</strong> to compare with FCFS.
            </span>
          ) : run.status === 'draft' ? (
            <span>
              Ready to start. Press <strong>Start</strong> in Admin Console to begin minute 0.
            </span>
          ) : (
            <span>
              <strong>Now running:</strong>{' '}
              {demands.filter((d) => d.status === 'running').length > 0
                ? demands
                    .filter((d) => d.status === 'running')
                    .map((d) => `${d.consumers?.name ?? 'Consumer'} (${d.kw_needed} kW)`)
                    .join(', ')
                : 'None'}
              {waitingQueue.length > 0 && (
                <>
                  {' '}
                  &bull; <strong>Next in queue:</strong>{' '}
                  {waitingQueue[0].consumers?.name ?? 'Consumer'} (P
                  {getPriorityLevel(
                    waitingQueue[0].urgent,
                    waitingQueue[0].total_waited_min
                  )}
                  )
                </>
              )}
            </span>
          )}
        </div>
      </div>

      {/* Two Live Views Side by Side (stacked on mobile) */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* 1. Animated Flow View */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900">
              Power Flow Diagram
            </h2>
            <span className="text-xs text-slate-500">
              Flowing line = receiving power
            </span>
          </div>

          <div className="relative overflow-x-auto">
            <div className="min-w-[320px]">
              <div className="relative" style={{ height: svgHeight }}>
                {/* SVG Layer for Power Station + Lines */}
                <svg
                  className="absolute inset-0 h-full w-full"
                  viewBox={`0 0 500 ${svgHeight}`}
                  preserveAspectRatio="none"
                >
                  {demands.map((d, idx) => {
                    const targetY = 48 + idx * 76;
                    const isRunning = d.status === 'running';
                    const isDone = d.status === 'done';
                    const pathD = `M ${stationX + 36} ${stationY} C 200 ${stationY}, 210 ${targetY}, 295 ${targetY}`;
                    return (
                      <g key={d.id}>
                        {isRunning && (
                          <path
                            d={pathD}
                            fill="none"
                            stroke="#fde68a"
                            strokeWidth={8}
                            opacity={0.7}
                          />
                        )}
                        <path
                          d={pathD}
                          fill="none"
                          stroke={
                            isRunning
                              ? '#f59e0b'
                              : isDone
                                ? '#10b981'
                                : '#cbd5e1'
                          }
                          strokeWidth={isRunning ? 3.5 : 2}
                          className={isRunning ? 'animate-power-flow' : ''}
                        />
                        {isRunning && (
                          <circle r="5" fill="#f59e0b" stroke="#ffffff" strokeWidth="1.5">
                            <animateMotion dur="1.1s" repeatCount="indefinite" path={pathD} />
                          </circle>
                        )}
                      </g>
                    );
                  })}

                  {/* Power Station Node */}
                  <g
                    transform={`translate(${stationX - 40}, ${stationY - 38})`}
                    className={usedKw > 0 ? 'animate-station-pulse' : ''}
                  >
                    <rect
                      width="80"
                      height="76"
                      rx="14"
                      fill="#0f172a"
                      stroke="#f59e0b"
                      strokeWidth="2.5"
                    />
                    <text
                      x="40"
                      y="34"
                      textAnchor="middle"
                      fill="#fbbf24"
                      fontSize="12"
                      fontWeight="bold"
                    >
                      STATION
                    </text>
                    <text
                      x="40"
                      y="52"
                      textAnchor="middle"
                      fill="#f8fafc"
                      fontSize="11"
                    >
                      {capacityKw} kW
                    </text>
                  </g>
                </svg>

                {/* Right-side Consumer Cards */}
                <div className="relative z-10 ml-[58%] flex flex-col gap-3 pt-4">
                  {demands.map((d) => {
                    const name = d.consumers?.name ?? 'Consumer';
                    const type = d.consumers?.type ?? 'Others';
                    const pct = Math.min(
                      100,
                      Math.round((d.minutes_received / d.minutes_needed) * 100)
                    );
                    const isRunning = d.status === 'running';
                    const isDone = d.status === 'done';

                    return (
                      <div
                        key={d.id}
                        className={`rounded-xl border px-3 py-2 transition-all ${
                          isRunning
                            ? 'border-amber-400 bg-amber-50/80 shadow-sm ring-2 ring-amber-200'
                            : isDone
                              ? 'border-emerald-200 bg-emerald-50/50'
                              : 'border-slate-200 bg-white'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 truncate">
                            <span className="truncate text-sm font-semibold text-slate-900">
                              {name}
                            </span>
                            {d.urgent && (
                              <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700">
                                URGENT
                              </span>
                            )}
                          </div>
                          <span className="shrink-0 font-mono text-xs font-semibold text-slate-700">
                            {d.kw_needed} kW
                          </span>
                        </div>
                        <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500">
                          <span>{type}</span>
                          <span className="font-mono">
                            {d.minutes_received}/{d.minutes_needed} min
                          </span>
                        </div>
                        <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                          <div
                            className={`h-full rounded-full transition-all duration-300 ${
                              isDone
                                ? 'bg-emerald-500'
                                : isRunning
                                  ? 'bg-amber-500'
                                  : 'bg-slate-400'
                            }`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* 2. Live Processing Table */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900">
              Live Processing Table
            </h2>
            <span className="text-xs text-slate-500">
              Consumer = Process &bull; Need = Burst time
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <th className="py-2 pr-3">Consumer</th>
                  <th className="py-2 px-2 text-right">Demand (kW)</th>
                  <th className="py-2 px-2 text-right">Need (min)</th>
                  <th className="py-2 px-2 text-right">Received</th>
                  <th className="py-2 px-2 text-right">Waiting</th>
                  <th className="py-2 px-2 text-center">Priority</th>
                  <th className="py-2 pl-2 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {demands.map((d) => {
                  const prio = getPriorityLevel(d.urgent, d.total_waited_min);
                  return (
                    <tr
                      key={d.id}
                      className={
                        d.status === 'running' ? 'bg-amber-50/60' : undefined
                      }
                    >
                      <td className="py-2.5 pr-3 font-medium text-slate-900">
                        <div className="flex items-center gap-1.5">
                          <span>{d.consumers?.name ?? 'Consumer'}</span>
                          {d.urgent && (
                            <AlertTriangle className="h-3.5 w-3.5 text-rose-500" />
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono text-slate-700">
                        {d.kw_needed}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono text-slate-700">
                        {d.minutes_needed}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono font-semibold text-slate-900">
                        {d.minutes_received}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono text-slate-600">
                        {d.total_waited_min}
                      </td>
                      <td className="py-2.5 px-2 text-center">
                        <span className="inline-flex rounded-md bg-slate-100 px-2 py-0.5 font-mono text-xs font-semibold text-slate-700">
                          P{prio}
                        </span>
                      </td>
                      <td className="py-2.5 pl-2 text-right">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold capitalize ${
                            d.status === 'running'
                              ? 'bg-amber-100 text-amber-800'
                              : d.status === 'done'
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          {d.status === 'running' && (
                            <PlayCircle className="h-3 w-3" />
                          )}
                          {d.status === 'done' && (
                            <CheckCircle2 className="h-3 w-3" />
                          )}
                          {d.status}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Waiting Queue & Completed Strip */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Waiting Queue in Decision Order */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-bold uppercase tracking-wide text-slate-800">
              Waiting Consumers (Ready Queue)
            </h3>
            <span className="text-xs text-slate-500">
              Sorted by Priority &rarr; Received &rarr; Arrival
            </span>
          </div>

          {waitingQueue.length === 0 ? (
            <p className="text-sm text-slate-500">
              No consumers currently waiting in the ready queue.
            </p>
          ) : (
            <div className="space-y-2">
              {waitingQueue.map((d, idx) => (
                <div
                  key={d.id}
                  className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2"
                >
                  <div className="flex items-center gap-2.5">
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-slate-200 text-xs font-bold text-slate-700">
                      {idx + 1}
                    </span>
                    <div>
                      <div className="text-sm font-semibold text-slate-900">
                        {d.consumers?.name ?? 'Consumer'}
                      </div>
                      <div className="text-xs text-slate-500">
                        Needs {d.kw_needed} kW &bull; Waited {d.total_waited_min} min
                      </div>
                    </div>
                  </div>
                  <span className="rounded-md bg-indigo-50 px-2.5 py-1 font-mono text-xs font-bold text-indigo-700">
                    Priority {getPriorityLevel(d.urgent, d.total_waited_min)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Completed Strip */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-bold uppercase tracking-wide text-slate-800">
              Completed ({completedDemands.length}/{demands.length})
            </h3>
            <span className="text-xs text-slate-500">Finished consumers</span>
          </div>
          {completedDemands.length === 0 ? (
            <p className="text-sm text-slate-500">No consumers finished yet.</p>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              {completedDemands.map((d) => (
                <span
                  key={d.id}
                  className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {d.consumers?.name ?? 'Consumer'} (finished @ {d.finished_at_min}m)
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Full-Width Single-Line Turn Log (Gantt Chart) */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold uppercase tracking-wide text-slate-800">
              Turn Log (Single-Line Gantt Chart)
            </h3>
            <p className="text-xs text-slate-500">
              Color-coded horizontal timeline of power allocation turns
            </p>
          </div>
          <span className="font-mono text-xs font-semibold text-slate-600">
            0 &rarr; {Math.max(run.sim_minute, ...turns.map((t) => t.end_min), run.quantum_min, 1)} min
          </span>
        </div>

        {(() => {
          const runningDemands = demands.filter((d) => d.status === 'running');
          const showActiveBox =
            (run.status === 'running' || run.status === 'paused') &&
            runningDemands.length > 0;

          if (turns.length === 0 && !showActiveBox) {
            return (
              <p className="text-sm text-slate-500">
                No turns started yet. Press Start to watch the Gantt chart fill step-by-step.
              </p>
            );
          }

          const palette = [
            'bg-amber-500',
            'bg-sky-500',
            'bg-emerald-500',
            'bg-violet-500',
            'bg-rose-500',
            'bg-cyan-500',
            'bg-indigo-500',
            'bg-orange-500',
          ];
          const colorByDemandId = new Map<string, string>();
          const nameByDemandId = new Map<string, string>();
          demands.forEach((d, idx) => {
            colorByDemandId.set(d.id, palette[idx % palette.length]);
            nameByDemandId.set(d.id, d.consumers?.name ?? 'Consumer');
          });

          const maxTurnEnd =
            turns.length > 0 ? Math.max(...turns.map((t) => t.end_min)) : 0;

          const pointSet = new Set<number>();
          if (turns.length > 0) {
            pointSet.add(0);
            pointSet.add(maxTurnEnd);
            for (const t of turns) {
              pointSet.add(t.start_min);
              pointSet.add(t.end_min);
            }
          }
          const points = Array.from(pointSet).sort((a, b) => a - b);

          const slices = points.slice(0, -1).map((start, idx) => {
            const end = points[idx + 1];
            const activeTurns = turns.filter(
              (t) => t.start_min <= start && t.end_min >= end
            );
            return { start, end, activeTurns };
          });

          const activeElapsed = Math.max(0, run.sim_minute - maxTurnEnd);
          const activeFillPct = Math.min(
            100,
            Math.round((activeElapsed / Math.max(1, run.quantum_min)) * 100)
          );

          return (
            <div className="space-y-3">
              {/* Color Legend */}
              <div className="flex flex-wrap items-center gap-3">
                {demands.map((d, idx) => (
                  <div
                    key={d.id}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700"
                  >
                    <span
                      className={`h-3 w-3 rounded-sm ${
                        palette[idx % palette.length]
                      }`}
                    />
                    <span>{d.consumers?.name ?? 'Consumer'}</span>
                  </div>
                ))}
              </div>

              {/* Textbook OS Gantt Chart (Running Queue) */}
              <div className="overflow-x-auto pb-2">
                <div className="inline-flex min-w-full flex-col">
                  <div className="flex items-stretch">
                    <div className="hidden shrink-0 flex-col justify-center pr-3 text-right sm:flex">
                      <span className="text-xs font-bold uppercase tracking-wide text-slate-800">
                        Gantt Chart
                      </span>
                      <span className="text-[11px] text-slate-500">
                        Running Queue
                      </span>
                    </div>

                    <div className="flex flex-1">
                      {slices.map((slice, idx) => {
                        const duration = slice.end - slice.start;
                        const isFirst = idx === 0;
                        const isLast = idx === slices.length - 1;

                        return (
                          <div
                            key={`${slice.start}-${slice.end}`}
                            className="relative flex min-w-[104px] flex-1 flex-col"
                            title={
                              slice.activeTurns.length > 0
                                ? `${slice.start}–${slice.end} min (${duration}m): ${slice.activeTurns
                                    .map((t) => nameByDemandId.get(t.demand_id))
                                    .join(', ')}`
                                : `${slice.start}–${slice.end} min: Idle`
                            }
                          >
                            {/* Completed Boxed Cell */}
                            <div
                              className={`animate-turn-pop flex min-h-[64px] flex-col justify-center gap-1 border-y-2 border-r-2 border-slate-800 bg-white p-1.5 ${
                                isFirst ? 'border-l-2 rounded-l-md' : ''
                              } ${isLast && !showActiveBox ? 'rounded-r-md' : ''}`}
                            >
                              {slice.activeTurns.length === 0 ? (
                                <div className="text-center text-xs text-slate-400">
                                  Idle
                                </div>
                              ) : (
                                slice.activeTurns.map((t) => {
                                  const cName =
                                    nameByDemandId.get(t.demand_id) ??
                                    'Consumer';
                                  const colorClass =
                                    colorByDemandId.get(t.demand_id) ??
                                    'bg-amber-500';
                                  return (
                                    <div
                                      key={t.id}
                                      className={`rounded px-2 py-0.5 text-center text-xs font-bold text-white shadow-2xs ${colorClass}`}
                                    >
                                      {cName}
                                    </div>
                                  );
                                })
                              )}
                            </div>

                            {/* Boundary Numbers Directly Under Dividers */}
                            <div className="relative mt-1 h-5 font-mono text-xs font-bold text-slate-800">
                              <span
                                className={`absolute top-0 left-0 ${
                                  isFirst ? 'translate-x-0' : '-translate-x-1/2'
                                }`}
                              >
                                {slice.start}
                              </span>
                              {isLast && !showActiveBox && (
                                <span className="absolute top-0 right-0 translate-x-0">
                                  {slice.end}
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })}

                      {/* Live Step-by-Step Filling Active Turn Box */}
                      {showActiveBox && (
                        <div className="relative flex min-w-[128px] flex-1 flex-col">
                          <div
                            className={`relative flex min-h-[64px] flex-col justify-center gap-1 overflow-hidden border-y-2 border-r-2 border-amber-500 bg-slate-50 p-1.5 ${
                              slices.length === 0
                                ? 'border-l-2 rounded-l-md rounded-r-md'
                                : 'rounded-r-md'
                            }`}
                          >
                            {/* Step-by-step live fill background */}
                            <div
                              className="pointer-events-none absolute inset-y-0 left-0 bg-amber-200/75 transition-all duration-150"
                              style={{ width: `${activeFillPct}%` }}
                            />
                            <div className="relative z-10 flex flex-col gap-1">
                              {runningDemands.map((d) => {
                                const colorClass =
                                  colorByDemandId.get(d.id) ?? 'bg-amber-500';
                                return (
                                  <div
                                    key={d.id}
                                    className={`rounded px-2 py-0.5 text-center text-xs font-bold text-white shadow-2xs ${colorClass}`}
                                  >
                                    {d.consumers?.name ?? 'Consumer'}
                                  </div>
                                );
                              })}
                              <div className="text-center font-mono text-[10px] font-bold text-amber-900">
                                {activeElapsed}/{run.quantum_min}m ({activeFillPct}%)
                              </div>
                            </div>
                          </div>

                          <div className="relative mt-1 h-5 font-mono text-xs font-bold text-amber-700">
                            <span
                              className={`absolute top-0 left-0 ${
                                slices.length === 0
                                  ? 'translate-x-0'
                                  : '-translate-x-1/2'
                              }`}
                            >
                              {maxTurnEnd}
                            </span>
                            <span className="absolute top-0 right-0 translate-x-0">
                              {run.sim_minute}
                            </span>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          );
        })()}
      </div>
    </div>
  );
}
