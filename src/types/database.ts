export type ConsumerType = 'Hospital' | 'School' | 'Housing' | 'Others';
export type RunStatus = 'draft' | 'running' | 'paused' | 'stopped' | 'completed';
export type DemandStatus = 'waiting' | 'running' | 'done';

export interface Zone {
  id: string;
  name: string;
  capacity_kw: number;
  created_at: string;
}

export interface Consumer {
  id: string;
  zone_id: string;
  name: string;
  type: ConsumerType;
  created_at: string;
}

export type EndReason = 'all_done' | 'budget_exhausted';

export interface Run {
  id: string;
  zone_id: string;
  quantum_min: number;
  energy_budget_kwh: number;
  status: RunStatus;
  end_reason: EndReason | null;
  started_at: string | null;
  ended_at: string | null;
  sim_minute: number;
}

export interface Demand {
  id: string;
  run_id: string;
  consumer_id: string;
  kw_needed: number;
  minutes_needed: number;
  minutes_received: number;
  urgent: boolean;
  arrival_order: number;
  status: DemandStatus;
  total_waited_min: number;
  finished_at_min: number | null;
  consumer?: Consumer;
}

export interface Turn {
  id: string;
  run_id: string;
  demand_id: string;
  start_min: number;
  end_min: number;
}
