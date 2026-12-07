import type { Consumer, ConsumerType, Demand, Run, Turn, Zone } from '@/types/database';

const KEYS = {
  admin: 'cs_admin_logged_in',
  zones: 'cs_zones',
  consumers: 'cs_consumers',
  runs: 'cs_runs',
  demands: 'cs_demands',
  turns: 'cs_turns',
} as const;

export const DEMO_ADMIN_EMAIL = 'admin@currentshare.local';
export const DEMO_ADMIN_PASSWORD = 'CurrentShareDemo2026!';

function uid(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function readList<T>(key: string): T[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T[]) : [];
  } catch {
    return [];
  }
}

function writeList<T>(key: string, items: T[]): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(key, JSON.stringify(items));
  notifyLocalChange();
}

export function notifyLocalChange(): void {
  if (typeof window === 'undefined') return;
  if ('BroadcastChannel' in window) {
    const ch = new BroadcastChannel('currentshare-live');
    ch.postMessage({ type: 'update', ts: Date.now() });
    ch.close();
  }
  window.dispatchEvent(new Event('currentshare-local-update'));
}

export function subscribeLocalChanges(cb: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const onStorage = (e: StorageEvent) => {
    if (e.key && e.key.startsWith('cs_')) cb();
  };
  const onCustom = () => cb();
  let ch: BroadcastChannel | null = null;
  if ('BroadcastChannel' in window) {
    ch = new BroadcastChannel('currentshare-live');
    ch.onmessage = () => cb();
  }
  window.addEventListener('storage', onStorage);
  window.addEventListener('currentshare-local-update', onCustom);
  return () => {
    window.removeEventListener('storage', onStorage);
    window.removeEventListener('currentshare-local-update', onCustom);
    ch?.close();
  };
}

// Auth
export function isLocalAdmin(): boolean {
  if (typeof window === 'undefined') return false;
  return window.localStorage.getItem(KEYS.admin) === 'true';
}

export function localSignIn(email: string, password: string): { ok: boolean; error?: string } {
  if (email.trim() === DEMO_ADMIN_EMAIL && password === DEMO_ADMIN_PASSWORD) {
    window.localStorage.setItem(KEYS.admin, 'true');
    notifyLocalChange();
    return { ok: true };
  }
  return { ok: false, error: 'Invalid email or password.' };
}

export function localSignOut(): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(KEYS.admin, 'false');
  notifyLocalChange();
}

// Zones
export function localGetZones(): Zone[] {
  return readList<Zone>(KEYS.zones).sort(
    (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
  );
}

export function localCreateZone(name: string, capacity_kw: number): Zone {
  const zone: Zone = {
    id: uid(),
    name,
    capacity_kw,
    created_at: new Date().toISOString(),
  };
  writeList(KEYS.zones, [zone, ...readList<Zone>(KEYS.zones)]);
  return zone;
}

export function localDeleteZone(id: string): void {
  const consumers = readList<Consumer>(KEYS.consumers);
  const runs = readList<Run>(KEYS.runs);
  const runIds = new Set(runs.filter((r) => r.zone_id === id).map((r) => r.id));

  writeList(
    KEYS.turns,
    readList<Turn>(KEYS.turns).filter((t) => !runIds.has(t.run_id))
  );
  writeList(
    KEYS.demands,
    readList<Demand>(KEYS.demands).filter((d) => !runIds.has(d.run_id))
  );
  writeList(
    KEYS.runs,
    runs.filter((r) => r.zone_id !== id)
  );
  writeList(
    KEYS.consumers,
    consumers.filter((c) => c.zone_id !== id)
  );
  writeList(
    KEYS.zones,
    readList<Zone>(KEYS.zones).filter((z) => z.id !== id)
  );
}

// Consumers
export function localGetConsumers(zoneId: string): Consumer[] {
  return readList<Consumer>(KEYS.consumers)
    .filter((c) => c.zone_id === zoneId)
    .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
}

export function localAddConsumer(zoneId: string, name: string, type: ConsumerType): Consumer {
  const c: Consumer = {
    id: uid(),
    zone_id: zoneId,
    name,
    type,
    created_at: new Date().toISOString(),
  };
  writeList(KEYS.consumers, [...readList<Consumer>(KEYS.consumers), c]);
  return c;
}

export function localUpdateConsumer(id: string, name: string, type: ConsumerType): void {
  writeList(
    KEYS.consumers,
    readList<Consumer>(KEYS.consumers).map((c) =>
      c.id === id ? { ...c, name, type } : c
    )
  );
}

export function localDeleteConsumer(id: string): void {
  writeList(
    KEYS.demands,
    readList<Demand>(KEYS.demands).filter((d) => d.consumer_id !== id)
  );
  writeList(
    KEYS.consumers,
    readList<Consumer>(KEYS.consumers).filter((c) => c.id !== id)
  );
}

// Runs
export function localGetAllRuns(): Run[] {
  return readList<Run>(KEYS.runs);
}

export function localGetRuns(zoneId: string): Run[] {
  return readList<Run>(KEYS.runs)
    .filter((r) => r.zone_id === zoneId)
    .reverse();
}

export function localCreateRun(
  zoneId: string,
  quantumMin: number,
  energyBudgetKwh: number,
  carryOver = true
): { run: Run; carried_over_count: number } {
  const allRuns = readList<Run>(KEYS.runs);
  const newRun: Run = {
    id: uid(),
    zone_id: zoneId,
    quantum_min: quantumMin,
    energy_budget_kwh: energyBudgetKwh,
    status: 'draft',
    end_reason: null,
    started_at: null,
    ended_at: null,
    sim_minute: 0,
  };
  writeList(KEYS.runs, [...allRuns, newRun]);

  let carriedCount = 0;
  if (carryOver) {
    const stoppedRuns = allRuns
      .filter((r) => r.zone_id === zoneId && r.status === 'stopped')
      .sort(
        (a, b) =>
          new Date(b.ended_at ?? 0).getTime() - new Date(a.ended_at ?? 0).getTime()
      );

    const lastStopped = stoppedRuns[0];
    if (lastStopped) {
      const allDemands = readList<Demand>(KEYS.demands);
      const unfinished = allDemands
        .filter((d) => d.run_id === lastStopped.id && d.status !== 'done')
        .sort((a, b) => a.arrival_order - b.arrival_order)
        .map((d) => ({ ...d, remaining: d.minutes_needed - d.minutes_received }))
        .filter((d) => d.remaining > 0);

      if (unfinished.length > 0) {
        const carried: Demand[] = unfinished.map((d, idx) => ({
          id: uid(),
          run_id: newRun.id,
          consumer_id: d.consumer_id,
          kw_needed: d.kw_needed,
          minutes_needed: d.remaining,
          minutes_received: 0,
          urgent: d.urgent,
          arrival_order: idx + 1,
          status: 'waiting',
          total_waited_min: 0,
          finished_at_min: null,
        }));
        writeList(KEYS.demands, [...allDemands, ...carried]);
        carriedCount = carried.length;
      }
    }
  }

  return { run: newRun, carried_over_count: carriedCount };
}

export function localUpdateRun(id: string, patch: Partial<Run>): void {
  writeList(
    KEYS.runs,
    readList<Run>(KEYS.runs).map((r) => (r.id === id ? { ...r, ...patch } : r))
  );
}

// Demands
export function localGetDemandsWithConsumers(runId: string) {
  const consumers = readList<Consumer>(KEYS.consumers);
  const cMap = new Map(consumers.map((c) => [c.id, c]));
  return readList<Demand>(KEYS.demands)
    .filter((d) => d.run_id === runId)
    .sort((a, b) => a.arrival_order - b.arrival_order)
    .map((d) => ({ ...d, consumers: cMap.get(d.consumer_id) }));
}

export function localAddDemand(
  runId: string,
  consumerId: string,
  kw: number,
  mins: number,
  urgent: boolean
): { demand?: Demand; error?: string } {
  const runs = readList<Run>(KEYS.runs);
  const run = runs.find((r) => r.id === runId);
  if (!run) return { error: 'Run not found.' };
  if (run.status !== 'draft') return { error: 'Demands can only be added to a draft run.' };

  const zone = readList<Zone>(KEYS.zones).find((z) => z.id === run.zone_id);
  if (!zone) return { error: 'Zone not found.' };
  if (kw < 5) return { error: 'Demand kW must be >= 5 kW.' };
  if (kw > zone.capacity_kw) {
    return {
      error: `Demand (${kw} kW) exceeds zone capacity (${zone.capacity_kw} kW) and can never run.`,
    };
  }
  if (mins < 10 || mins > 600) {
    return { error: 'Minutes needed must be between 10 and 600.' };
  }

  const allDemands = readList<Demand>(KEYS.demands);
  const runDemands = allDemands.filter((d) => d.run_id === runId);
  if (runDemands.some((d) => d.consumer_id === consumerId)) {
    return { error: 'Each consumer can only have one demand per run.' };
  }

  const nextOrder =
    runDemands.reduce((max, d) => Math.max(max, d.arrival_order), 0) + 1;

  const demand: Demand = {
    id: uid(),
    run_id: runId,
    consumer_id: consumerId,
    kw_needed: kw,
    minutes_needed: mins,
    minutes_received: 0,
    urgent,
    arrival_order: nextOrder,
    status: 'waiting',
    total_waited_min: 0,
    finished_at_min: null,
  };

  writeList(KEYS.demands, [...allDemands, demand]);
  return { demand };
}

export function localUpdateDemands(updates: Array<{ id: string; patch: Partial<Demand> }>): void {
  const map = new Map(updates.map((u) => [u.id, u.patch]));
  writeList(
    KEYS.demands,
    readList<Demand>(KEYS.demands).map((d) => {
      const p = map.get(d.id);
      return p ? { ...d, ...p } : d;
    })
  );
}

export function localDeleteDemand(demandId: string): void {
  writeList(
    KEYS.turns,
    readList<Turn>(KEYS.turns).filter((t) => t.demand_id !== demandId)
  );
  writeList(
    KEYS.demands,
    readList<Demand>(KEYS.demands).filter((d) => d.id !== demandId)
  );
}

// Turns
export function localGetTurns(runId: string): Turn[] {
  return readList<Turn>(KEYS.turns)
    .filter((t) => t.run_id === runId)
    .sort((a, b) => a.start_min - b.start_min);
}

export function localInsertTurns(
  turns: Array<{ run_id: string; demand_id: string; start_min: number; end_min: number }>
): Turn[] {
  const created: Turn[] = turns.map((t) => ({ id: uid(), ...t }));
  writeList(KEYS.turns, [...readList<Turn>(KEYS.turns), ...created]);
  return created;
}

export function localRestartRun(runId: string): void {
  writeList(
    KEYS.turns,
    readList<Turn>(KEYS.turns).filter((t) => t.run_id !== runId)
  );
  writeList(
    KEYS.demands,
    readList<Demand>(KEYS.demands).map((d) =>
      d.run_id === runId
        ? {
            ...d,
            minutes_received: 0,
            total_waited_min: 0,
            status: 'waiting',
            finished_at_min: null,
          }
        : d
    )
  );
  localUpdateRun(runId, {
    status: 'draft',
    end_reason: null,
    sim_minute: 0,
    started_at: null,
    ended_at: null,
  });
}

export type DemoScenario = 'less' | 'equal' | 'more';

const SCENARIO_CONFIGS: Record<
  DemoScenario,
  {
    zoneName: string;
    capacityKw: number;
    quantumMin: number;
    energyBudgetKwh: number;
    consumers: Array<{
      name: string;
      type: ConsumerType;
      kw: number;
      min: number;
      urgent: boolean;
    }>;
  }
> = {
  less: {
    zoneName: 'Zone A (Shortage)',
    capacityKw: 100,
    quantumMin: 30,
    energyBudgetKwh: 90,
    consumers: [
      { name: 'Metro Hospital', type: 'Hospital', kw: 50, min: 60, urgent: true },
      { name: 'City School', type: 'School', kw: 30, min: 60, urgent: false },
      { name: 'Sunrise Housing', type: 'Housing', kw: 60, min: 60, urgent: false },
      { name: 'Bazar & Others', type: 'Others', kw: 20, min: 30, urgent: false },
    ],
  },
  equal: {
    zoneName: 'Zone 1 (Exact Fit)',
    capacityKw: 150,
    quantumMin: 30,
    energyBudgetKwh: 210,
    consumers: [
      { name: 'Hospital', type: 'Hospital', kw: 60, min: 60, urgent: true },
      { name: 'School', type: 'School', kw: 20, min: 30, urgent: false },
      { name: 'Housing', type: 'Housing', kw: 90, min: 90, urgent: false },
      { name: 'Others', type: 'Others', kw: 10, min: 30, urgent: false },
    ],
  },
  more: {
    zoneName: 'Zone B (Surplus)',
    capacityKw: 120,
    quantumMin: 30,
    energyBudgetKwh: 250,
    consumers: [
      { name: 'City Clinic', type: 'Hospital', kw: 50, min: 60, urgent: true },
      { name: 'Central High', type: 'School', kw: 30, min: 60, urgent: false },
      { name: 'Green Towers', type: 'Housing', kw: 70, min: 60, urgent: false },
      { name: 'Street Lights', type: 'Others', kw: 20, min: 30, urgent: false },
    ],
  },
};

// Demo Scenario
export function localDemoAction(
  action: 'load' | 'reset',
  scenario: DemoScenario = 'equal'
): { zone: Zone; run: Run } {
  const cfg = SCENARIO_CONFIGS[scenario] ?? SCENARIO_CONFIGS.equal;

  if (action === 'reset' || action === 'load') {
    writeList(KEYS.turns, []);
    writeList(KEYS.demands, []);
    writeList(KEYS.runs, []);
    writeList(KEYS.consumers, []);
    writeList(KEYS.zones, []);
  }

  const zone = localCreateZone(cfg.zoneName, cfg.capacityKw);
  const { run } = localCreateRun(zone.id, cfg.quantumMin, cfg.energyBudgetKwh, false);

  for (const item of cfg.consumers) {
    const c = localAddConsumer(zone.id, item.name, item.type);
    localAddDemand(run.id, c.id, item.kw, item.min, item.urgent);
  }

  return { zone, run };
}
