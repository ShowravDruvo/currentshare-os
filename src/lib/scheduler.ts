export type DemandStatus = 'waiting' | 'running' | 'done';
export type EndReason = 'all_done' | 'budget_exhausted';

export interface DemandInput {
  id: string;
  consumer: string;
  kw_needed: number;
  minutes_needed: number;
  urgent: boolean;
  arrival_order: number;
}

export interface DemandRuntimeState extends DemandInput {
  minutes_received: number;
  total_waited_min: number;
  status: DemandStatus;
  finished_at_min: number | null;
  turn_start_min: number | null;
  turn_elapsed_min: number;
}

export interface TurnRecord {
  demand_id: string;
  consumer: string;
  start_min: number;
  end_min: number;
}

export interface DemandMetrics {
  demand_id: string;
  consumer: string;
  kw_needed: number;
  minutes_needed: number;
  minutes_received: number;
  total_waited_min: number;
  finished_at_min: number | null;
  turnaround_min: number | null;
  energy_kwh: number;
}

export interface ScheduleResult {
  turns: TurnRecord[];
  metrics: DemandMetrics[];
  total_duration_min: number;
  avg_waiting_min: number;
  avg_turnaround_min: number;
  total_energy_kwh: number;
  energy_budget_kwh: number | null;
  end_reason: EndReason | null;
  zero_supply_count: number;
  zero_supply_first_60_count: number;
}

export interface TickResult {
  sim_minute: number;
  completed: boolean;
  boundary_reached: boolean;
  closed_turns: TurnRecord[];
  started_demand_ids: string[];
}

export function getPriorityLevel(urgent: boolean, totalWaitedMin: number): number {
  return (urgent ? 1 : 0) + Math.floor(totalWaitedMin / 30);
}

export function validateScheduleInputs(
  capacityKw: number,
  quantumMin: number,
  demands: DemandInput[],
  energyBudgetKwh?: number
): void {
  if (!Number.isFinite(capacityKw) || capacityKw <= 0) {
    throw new Error('Zone capacity (kW) must be greater than 0.');
  }
  if (!Number.isFinite(quantumMin) || quantumMin <= 0) {
    throw new Error('Time quantum (minutes) must be greater than 0.');
  }
  if (
    energyBudgetKwh !== undefined &&
    energyBudgetKwh !== Infinity &&
    (!Number.isFinite(energyBudgetKwh) || energyBudgetKwh <= 0)
  ) {
    throw new Error('Energy budget (kWh) must be greater than 0.');
  }
  for (const d of demands) {
    if (!Number.isFinite(d.kw_needed) || d.kw_needed <= 0) {
      throw new Error(`Demand "${d.consumer}" must have kW > 0.`);
    }
    if (d.kw_needed > capacityKw) {
      throw new Error(
        `Demand "${d.consumer}" requires ${d.kw_needed} kW, which exceeds zone capacity ${capacityKw} kW.`
      );
    }
    if (!Number.isFinite(d.minutes_needed) || d.minutes_needed <= 0) {
      throw new Error(`Demand "${d.consumer}" must have minutes > 0.`);
    }
  }
}

/**
 * Stateful tick-by-tick scheduler implementing CurrentShare's CPU-scheduling rules.
 * Used both by the live simulation clock (1 tick = 1 simulated minute)
 * and by `runCurrentShareInstant` to guarantee identical behavior.
 */
export class LiveScheduler {
  public readonly capacity_kw: number;
  public readonly quantum_min: number;
  public readonly energy_budget_kwh: number;
  public sim_minute: number = 0;
  public demands: DemandRuntimeState[];
  public turns: TurnRecord[] = [];
  public end_reason: EndReason | null = null;

  constructor(
    capacityKw: number,
    quantumMin: number,
    demands: DemandInput[],
    energyBudgetKwh: number = Infinity
  ) {
    validateScheduleInputs(capacityKw, quantumMin, demands, energyBudgetKwh);
    this.capacity_kw = capacityKw;
    this.quantum_min = quantumMin;
    this.energy_budget_kwh = energyBudgetKwh;
    this.demands = demands.map((d) => ({
      ...d,
      minutes_received: 0,
      total_waited_min: 0,
      status: 'waiting',
      finished_at_min: null,
      turn_start_min: null,
      turn_elapsed_min: 0,
    }));

    // Minute 0 is a turn boundary: make initial scheduling decisions.
    this.scheduleAtBoundary();
  }

  public getUsedKw(): number {
    return this.demands
      .filter((d) => d.status === 'running')
      .reduce((sum, d) => sum + d.kw_needed, 0);
  }

  public getConsumedKwh(): number {
    return this.demands.reduce(
      (sum, d) => sum + (d.kw_needed * d.minutes_received) / 60,
      0
    );
  }

  public isCompleted(): boolean {
    return (
      this.end_reason !== null || this.demands.every((d) => d.status === 'done')
    );
  }

  public getSortedWaitingQueue(): DemandRuntimeState[] {
    return this.demands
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
  }

  private scheduleAtBoundary(): string[] {
    let freeKw = this.capacity_kw - this.getUsedKw();
    const sortedWaiting = this.getSortedWaitingQueue();
    const startedIds: string[] = [];

    // Backfilling: check every waiting demand in decision order;
    // start any that fits in the remaining free capacity.
    for (const d of sortedWaiting) {
      if (d.kw_needed <= freeKw) {
        d.status = 'running';
        d.turn_start_min = this.sim_minute;
        d.turn_elapsed_min = 0;
        freeKw -= d.kw_needed;
        startedIds.push(d.id);
      }
    }

    return startedIds;
  }

  /**
   * Advances simulation by exactly 1 simulated minute.
   * Scheduling decisions occur ONLY at turn boundaries (when at least one turn ends).
   */
  public tick(): TickResult {
    if (this.isCompleted()) {
      return {
        sim_minute: this.sim_minute,
        completed: true,
        boundary_reached: false,
        closed_turns: [],
        started_demand_ids: [],
      };
    }

    this.sim_minute += 1;

    for (const d of this.demands) {
      if (d.status === 'running') {
        d.minutes_received += 1;
        d.turn_elapsed_min += 1;
      } else if (d.status === 'waiting') {
        d.total_waited_min += 1;
      }
    }

    const closedTurns: TurnRecord[] = [];
    const consumedKwh = this.getConsumedKwh();
    const allFulfilled = this.demands.every(
      (d) => d.minutes_received >= d.minutes_needed
    );
    const budgetExhausted =
      Number.isFinite(this.energy_budget_kwh) &&
      consumedKwh >= this.energy_budget_kwh - 1e-9;

    if (budgetExhausted && !allFulfilled) {
      // Budget exhausted: close all running turns immediately; unfinished demands stay NOT done
      for (const d of this.demands) {
        if (d.status !== 'running') continue;
        const turn: TurnRecord = {
          demand_id: d.id,
          consumer: d.consumer,
          start_min: d.turn_start_min ?? this.sim_minute - d.turn_elapsed_min,
          end_min: this.sim_minute,
        };
        this.turns.push(turn);
        closedTurns.push(turn);

        if (d.minutes_received >= d.minutes_needed) {
          d.status = 'done';
          d.finished_at_min = this.sim_minute;
        } else {
          d.status = 'waiting';
        }
        d.turn_start_min = null;
        d.turn_elapsed_min = 0;
      }

      this.end_reason = 'budget_exhausted';
      return {
        sim_minute: this.sim_minute,
        completed: true,
        boundary_reached: true,
        closed_turns: closedTurns,
        started_demand_ids: [],
      };
    }

    for (const d of this.demands) {
      if (d.status !== 'running') continue;

      const fulfilled = d.minutes_received >= d.minutes_needed;
      const quantumEnded = d.turn_elapsed_min >= this.quantum_min;

      if (fulfilled || quantumEnded) {
        const turn: TurnRecord = {
          demand_id: d.id,
          consumer: d.consumer,
          start_min: d.turn_start_min ?? this.sim_minute - d.turn_elapsed_min,
          end_min: this.sim_minute,
        };
        this.turns.push(turn);
        closedTurns.push(turn);

        if (fulfilled) {
          d.status = 'done';
          d.finished_at_min = this.sim_minute;
        } else {
          d.status = 'waiting';
        }
        d.turn_start_min = null;
        d.turn_elapsed_min = 0;
      }
    }

    if (this.demands.every((d) => d.status === 'done')) {
      this.end_reason = 'all_done';
      return {
        sim_minute: this.sim_minute,
        completed: true,
        boundary_reached: closedTurns.length > 0,
        closed_turns: closedTurns,
        started_demand_ids: [],
      };
    }

    let startedIds: string[] = [];
    const boundaryReached = closedTurns.length > 0;
    if (boundaryReached) {
      startedIds = this.scheduleAtBoundary();
    }

    return {
      sim_minute: this.sim_minute,
      completed: this.isCompleted(),
      boundary_reached: boundaryReached,
      closed_turns: closedTurns,
      started_demand_ids: startedIds,
    };
  }

  public getResult(): ScheduleResult {
    return buildScheduleResult(
      this.demands,
      this.turns,
      this.sim_minute,
      Number.isFinite(this.energy_budget_kwh) ? this.energy_budget_kwh : null,
      this.end_reason
    );
  }
}

export function buildScheduleResult(
  demands: Array<{
    id: string;
    consumer: string;
    kw_needed: number;
    minutes_needed: number;
    minutes_received: number;
    total_waited_min: number;
    finished_at_min: number | null;
  }>,
  turns: TurnRecord[],
  totalDurationMin: number,
  energyBudgetKwh: number | null = null,
  endReason: EndReason | null = null
): ScheduleResult {
  const metrics: DemandMetrics[] = demands.map((d) => ({
    demand_id: d.id,
    consumer: d.consumer,
    kw_needed: d.kw_needed,
    minutes_needed: d.minutes_needed,
    minutes_received: d.minutes_received,
    total_waited_min: d.total_waited_min,
    finished_at_min: d.finished_at_min,
    turnaround_min: d.finished_at_min,
    energy_kwh: Number(((d.kw_needed * d.minutes_received) / 60).toFixed(4)),
  }));

  const count = metrics.length || 1;
  const avgWaiting =
    metrics.reduce((sum, m) => sum + m.total_waited_min, 0) / count;

  const finishedMetrics = metrics.filter((m) => m.turnaround_min !== null);
  const avgTurnaround =
    finishedMetrics.length > 0
      ? finishedMetrics.reduce((sum, m) => sum + (m.turnaround_min ?? 0), 0) /
        finishedMetrics.length
      : 0;

  const totalEnergy = metrics.reduce((sum, m) => sum + m.energy_kwh, 0);
  const zeroSupplyCount = metrics.filter((m) => m.minutes_received === 0).length;

  const receivedInFirst60 = new Set(
    turns.filter((t) => t.start_min < 60 && t.end_min > 0).map((t) => t.demand_id)
  );
  const zeroSupplyFirst60Count = metrics.filter(
    (m) => !receivedInFirst60.has(m.demand_id)
  ).length;

  return {
    turns: [...turns],
    metrics,
    total_duration_min: totalDurationMin,
    avg_waiting_min: Number(avgWaiting.toFixed(2)),
    avg_turnaround_min: Number(avgTurnaround.toFixed(2)),
    total_energy_kwh: Number(totalEnergy.toFixed(4)),
    energy_budget_kwh: energyBudgetKwh,
    end_reason: endReason,
    zero_supply_count: zeroSupplyCount,
    zero_supply_first_60_count: zeroSupplyFirst60Count,
  };
}

/**
 * Instant simulation of the CurrentShare scheduling engine.
 */
export function runCurrentShareInstant(
  capacityKw: number,
  quantumMin: number,
  demands: DemandInput[],
  energyBudgetKwh: number = Infinity
): ScheduleResult {
  const scheduler = new LiveScheduler(
    capacityKw,
    quantumMin,
    demands,
    energyBudgetKwh
  );
  const maxMinutes =
    demands.reduce((sum, d) => sum + d.minutes_needed, 0) + 1000;

  while (!scheduler.isCompleted() && scheduler.sim_minute < maxMinutes) {
    scheduler.tick();
  }

  return scheduler.getResult();
}

/**
 * FCFS comparison scheduler:
 * - Strictly ordered by arrival_order ascending
 * - Runs to completion once started (no quantum, no priority, no aging)
 * - Same kW capacity constraint, energy budget, and backfilling fit-rule apply
 */
export function runFcfsInstant(
  capacityKw: number,
  demands: DemandInput[],
  energyBudgetKwh: number = Infinity
): ScheduleResult {
  validateScheduleInputs(capacityKw, 30, demands, energyBudgetKwh);

  const state: DemandRuntimeState[] = demands.map((d) => ({
    ...d,
    minutes_received: 0,
    total_waited_min: 0,
    status: 'waiting',
    finished_at_min: null,
    turn_start_min: null,
    turn_elapsed_min: 0,
  }));

  const turns: TurnRecord[] = [];
  let simMinute = 0;
  let endReason: EndReason | null = null;

  const scheduleFcfs = () => {
    const usedKw = state
      .filter((d) => d.status === 'running')
      .reduce((sum, d) => sum + d.kw_needed, 0);
    let freeKw = capacityKw - usedKw;

    const waiting = state
      .filter((d) => d.status === 'waiting')
      .sort((a, b) => a.arrival_order - b.arrival_order);

    for (const d of waiting) {
      if (d.kw_needed <= freeKw) {
        d.status = 'running';
        d.turn_start_min = simMinute;
        d.turn_elapsed_min = 0;
        freeKw -= d.kw_needed;
      }
    }
  };

  scheduleFcfs();

  const maxMinutes =
    demands.reduce((sum, d) => sum + d.minutes_needed, 0) + 1000;

  while (
    endReason === null &&
    !state.every((d) => d.status === 'done') &&
    simMinute < maxMinutes
  ) {
    simMinute += 1;

    for (const d of state) {
      if (d.status === 'running') {
        d.minutes_received += 1;
        d.turn_elapsed_min += 1;
      } else if (d.status === 'waiting') {
        d.total_waited_min += 1;
      }
    }

    const consumedKwh = state.reduce(
      (sum, d) => sum + (d.kw_needed * d.minutes_received) / 60,
      0
    );
    const allFulfilled = state.every(
      (d) => d.minutes_received >= d.minutes_needed
    );
    const budgetExhausted =
      Number.isFinite(energyBudgetKwh) &&
      consumedKwh >= energyBudgetKwh - 1e-9;

    if (budgetExhausted && !allFulfilled) {
      for (const d of state) {
        if (d.status !== 'running') continue;
        turns.push({
          demand_id: d.id,
          consumer: d.consumer,
          start_min: d.turn_start_min ?? simMinute - d.turn_elapsed_min,
          end_min: simMinute,
        });
        if (d.minutes_received >= d.minutes_needed) {
          d.status = 'done';
          d.finished_at_min = simMinute;
        } else {
          d.status = 'waiting';
        }
        d.turn_start_min = null;
        d.turn_elapsed_min = 0;
      }
      endReason = 'budget_exhausted';
      break;
    }

    let anyFinished = false;
    for (const d of state) {
      if (d.status === 'running' && d.minutes_received >= d.minutes_needed) {
        turns.push({
          demand_id: d.id,
          consumer: d.consumer,
          start_min: d.turn_start_min ?? simMinute - d.turn_elapsed_min,
          end_min: simMinute,
        });
        d.status = 'done';
        d.finished_at_min = simMinute;
        d.turn_start_min = null;
        d.turn_elapsed_min = 0;
        anyFinished = true;
      }
    }

    if (state.every((d) => d.status === 'done')) {
      endReason = 'all_done';
      break;
    }

    if (anyFinished) {
      scheduleFcfs();
    }
  }

  return buildScheduleResult(
    state,
    turns,
    simMinute,
    Number.isFinite(energyBudgetKwh) ? energyBudgetKwh : null,
    endReason
  );
}
