'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Play,
  Pause,
  Square,
  Plus,
  Trash2,
  Edit3,
  RotateCcw,
  Sparkles,
  LogOut,
  Check,
  X,
} from 'lucide-react';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/client';
import {
  DEMO_ADMIN_EMAIL,
  isLocalAdmin,
  localAddConsumer,
  localAddDemand,
  localCreateRun,
  localCreateZone,
  localDeleteConsumer,
  localDeleteZone,
  localDemoAction,
  localGetAllRuns,
  localGetConsumers,
  localGetDemandsWithConsumers,
  localGetRuns,
  localGetTurns,
  localGetZones,
  localInsertTurns,
  localRestartRun,
  localSignOut,
  localUpdateConsumer,
  localUpdateDemands,
  localDeleteDemand,
  localUpdateRun,
  type DemoScenario,
} from '@/lib/localStore';
import { LiveScheduler, type DemandInput } from '@/lib/scheduler';
import { LiveBoardView, type DemandWithConsumer } from '@/components/LiveBoardView';
import type { Consumer, ConsumerType, Run, Turn, Zone } from '@/types/database';

type SpeedOption = 1 | 60 | 300;

export default function AdminPanelPage() {
  const router = useRouter();
  const [authChecked, setAuthChecked] = useState(false);
  const [userEmail, setUserEmail] = useState<string | null>(null);

  const [zones, setZones] = useState<Zone[]>([]);
  const [selectedZoneId, setSelectedZoneId] = useState<string>('');
  const [consumers, setConsumers] = useState<Consumer[]>([]);
  const [runs, setRuns] = useState<Run[]>([]);
  const [selectedRunId, setSelectedRunId] = useState<string>('');
  const [demands, setDemands] = useState<DemandWithConsumer[]>([]);
  const [turns, setTurns] = useState<Turn[]>([]);

  // Forms & UI state
  const [zoneName, setZoneName] = useState('');
  const [zoneCap, setZoneCap] = useState('150');

  const [consumerName, setConsumerName] = useState('');
  const [consumerType, setConsumerType] = useState<ConsumerType>('Housing');
  const [editingConsumerId, setEditingConsumerId] = useState<string | null>(null);
  const [editConsumerName, setEditConsumerName] = useState('');
  const [editConsumerType, setEditConsumerType] = useState<ConsumerType>('Housing');

  const [quantumMin, setQuantumMin] = useState('30');
  const [energyBudgetKwh, setEnergyBudgetKwh] = useState('210');
  const [demandConsumerId, setDemandConsumerId] = useState('');
  const [demandKw, setDemandKw] = useState('30');
  const [demandMinutes, setDemandMinutes] = useState('30');
  const [demandUrgent, setDemandUrgent] = useState(false);

  const [editingDemandId, setEditingDemandId] = useState<string | null>(null);
  const [editDemandKw, setEditDemandKw] = useState('30');
  const [editDemandMinutes, setEditDemandMinutes] = useState('30');
  const [editDemandUrgent, setEditDemandUrgent] = useState(false);

  const [speed, setSpeed] = useState<SpeedOption>(60);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );
  const [busy, setBusy] = useState(false);

  // Live simulation refs
  const schedulerRef = useRef<LiveScheduler | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const dbSyncChainRef = useRef<Promise<void>>(Promise.resolve());

  const showMsg = (type: 'ok' | 'err', text: string) => {
    setFeedback({ type, text });
  };

  // Auth guard
  useEffect(() => {
    if (!isSupabaseConfigured()) {
      if (!isLocalAdmin()) {
        router.replace('/login');
      } else {
        setUserEmail(`${DEMO_ADMIN_EMAIL} (Local Demo Mode)`);
        setAuthChecked(true);
      }
      return;
    }
    const supabase = createClient();
    supabase.auth.getUser().then(({ data }) => {
      if (!data.user) {
        router.replace('/login');
      } else {
        setUserEmail(data.user.email ?? 'Admin');
        setAuthChecked(true);
      }
    });
  }, [router]);

  const loadZones = useCallback(async () => {
    if (!isSupabaseConfigured()) {
      const list = localGetZones();
      setZones(list);
      if (list.length > 0 && !list.some((z) => z.id === selectedZoneId)) {
        setSelectedZoneId(list[0].id);
      } else if (list.length === 0) {
        setSelectedZoneId('');
      }
      return;
    }
    const supabase = createClient();
    const { data } = await supabase
      .from('zones')
      .select('*')
      .order('created_at', { ascending: false });
    const list = data ?? [];
    setZones(list);
    if (list.length > 0 && !list.some((z) => z.id === selectedZoneId)) {
      setSelectedZoneId(list[0].id);
    } else if (list.length === 0) {
      setSelectedZoneId('');
    }
  }, [selectedZoneId]);

  const loadZoneDetails = useCallback(async (zoneId: string) => {
    if (!zoneId) {
      setConsumers([]);
      setRuns([]);
      setSelectedRunId('');
      return;
    }
    if (!isSupabaseConfigured()) {
      const consList = localGetConsumers(zoneId);
      const runsList = localGetRuns(zoneId);
      setConsumers(consList);
      setRuns(runsList);
      setDemandConsumerId((prev) =>
        consList.some((c) => c.id === prev) ? prev : consList[0]?.id ?? ''
      );
      setSelectedRunId((prev) => {
        if (runsList.some((r) => r.id === prev)) return prev;
        const active = runsList.find(
          (r) => r.status === 'running' || r.status === 'paused' || r.status === 'draft'
        );
        return active?.id ?? runsList[0]?.id ?? '';
      });
      return;
    }
    const supabase = createClient();
    const [{ data: consData }, { data: runsData }] = await Promise.all([
      supabase
        .from('consumers')
        .select('*')
        .eq('zone_id', zoneId)
        .order('created_at', { ascending: true }),
      supabase
        .from('runs')
        .select('*')
        .eq('zone_id', zoneId)
        .order('started_at', { ascending: false, nullsFirst: true }),
    ]);

    const consList = consData ?? [];
    const runsList = runsData ?? [];
    setConsumers(consList);
    setRuns(runsList);

    if (consList.length > 0) {
      setDemandConsumerId((prev) =>
        consList.some((c) => c.id === prev) ? prev : consList[0].id
      );
    } else {
      setDemandConsumerId('');
    }

    setSelectedRunId((prev) => {
      if (runsList.some((r) => r.id === prev)) return prev;
      const active = runsList.find(
        (r) => r.status === 'running' || r.status === 'paused' || r.status === 'draft'
      );
      return active?.id ?? runsList[0]?.id ?? '';
    });
  }, []);

  const loadRunDetails = useCallback(async (runId: string) => {
    if (!runId) {
      setDemands([]);
      setTurns([]);
      return;
    }
    if (!isSupabaseConfigured()) {
      setDemands(localGetDemandsWithConsumers(runId));
      setTurns(localGetTurns(runId));
      return;
    }
    const supabase = createClient();
    const [{ data: demData }, { data: turnData }] = await Promise.all([
      supabase
        .from('demands')
        .select('*, consumers(*)')
        .eq('run_id', runId)
        .order('arrival_order', { ascending: true }),
      supabase
        .from('turns')
        .select('*')
        .eq('run_id', runId)
        .order('start_min', { ascending: true }),
    ]);
    setDemands((demData as DemandWithConsumer[]) ?? []);
    setTurns(turnData ?? []);
  }, []);

  useEffect(() => {
    if (authChecked) {
      loadZones();
    }
  }, [authChecked, loadZones]);

  useEffect(() => {
    if (selectedZoneId) {
      loadZoneDetails(selectedZoneId);
    }
  }, [selectedZoneId, loadZoneDetails]);

  useEffect(() => {
    if (selectedRunId) {
      loadRunDetails(selectedRunId);
    }
  }, [selectedRunId, loadRunDetails]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, []);

  const selectedZone = useMemo(
    () => zones.find((z) => z.id === selectedZoneId) ?? null,
    [zones, selectedZoneId]
  );

  const selectedRun = useMemo(
    () => runs.find((r) => r.id === selectedRunId) ?? null,
    [runs, selectedRunId]
  );

  // Sync scheduler state to React local state
  const syncLocalFromScheduler = useCallback(
    (scheduler: LiveScheduler, statusOverride?: Run['status']) => {
      setDemands((prev) =>
        prev.map((d) => {
          const runtime = scheduler.demands.find((r) => r.id === d.id);
          if (!runtime) return d;
          return {
            ...d,
            minutes_received: runtime.minutes_received,
            total_waited_min: runtime.total_waited_min,
            status: runtime.status,
            finished_at_min: runtime.finished_at_min,
          };
        })
      );
      setRuns((prev) =>
        prev.map((r) =>
          r.id === selectedRunId
            ? {
                ...r,
                sim_minute: scheduler.sim_minute,
                status: statusOverride ?? r.status,
                end_reason: scheduler.end_reason ?? r.end_reason,
              }
            : r
        )
      );
    },
    [selectedRunId]
  );

  const persistBoundaryToDb = useCallback(
    (
      runId: string,
      scheduler: LiveScheduler,
      closedTurns: Array<{ demand_id: string; start_min: number; end_min: number }>,
      runStatus: Run['status']
    ) => {
      dbSyncChainRef.current = dbSyncChainRef.current.then(async () => {
        if (!isSupabaseConfigured()) {
          if (closedTurns.length > 0) {
            const inserted = localInsertTurns(
              closedTurns.map((t) => ({
                run_id: runId,
                demand_id: t.demand_id,
                start_min: t.start_min,
                end_min: t.end_min,
              }))
            );
            setTurns((prev) => [...prev, ...inserted]);
          }
          localUpdateDemands(
            scheduler.demands.map((d) => ({
              id: d.id,
              patch: {
                minutes_received: d.minutes_received,
                total_waited_min: d.total_waited_min,
                status: d.status,
                finished_at_min: d.finished_at_min,
              },
            }))
          );
          const runPatch: Partial<Run> = {
            sim_minute: scheduler.sim_minute,
            status: runStatus,
            end_reason: scheduler.end_reason,
          };
          if (runStatus === 'completed' || runStatus === 'stopped') {
            runPatch.ended_at = new Date().toISOString();
          }
          localUpdateRun(runId, runPatch);
          return;
        }
        const supabase = createClient();

        if (closedTurns.length > 0) {
          const { data: insertedTurns } = await supabase
            .from('turns')
            .insert(
              closedTurns.map((t) => ({
                run_id: runId,
                demand_id: t.demand_id,
                start_min: t.start_min,
                end_min: t.end_min,
              }))
            )
            .select();

          if (insertedTurns) {
            setTurns((prev) => [...prev, ...insertedTurns]);
          }
        }

        await Promise.all(
          scheduler.demands.map((d) =>
            supabase
              .from('demands')
              .update({
                minutes_received: d.minutes_received,
                total_waited_min: d.total_waited_min,
                status: d.status,
                finished_at_min: d.finished_at_min,
              })
              .eq('id', d.id)
          )
        );

        const runPatch: Partial<Run> = {
          sim_minute: scheduler.sim_minute,
          status: runStatus,
          end_reason: scheduler.end_reason,
        };
        if (runStatus === 'completed' || runStatus === 'stopped') {
          runPatch.ended_at = new Date().toISOString();
        }
        await supabase.from('runs').update(runPatch).eq('id', runId);
      });
    },
    []
  );

  const startTickLoop = useCallback(
    (runId: string, tickSpeed: SpeedOption) => {
      if (timerRef.current) clearInterval(timerRef.current);

      const intervalMs = tickSpeed === 1 ? 60000 : tickSpeed === 60 ? 1000 : 200;

      timerRef.current = setInterval(() => {
        const scheduler = schedulerRef.current;
        if (!scheduler) return;

        const tickRes = scheduler.tick();
        const nextStatus: Run['status'] = tickRes.completed ? 'completed' : 'running';
        syncLocalFromScheduler(scheduler, nextStatus);

        // Save to DB ONLY at turn boundaries (or completion)
        if (tickRes.boundary_reached || tickRes.completed) {
          persistBoundaryToDb(runId, scheduler, tickRes.closed_turns, nextStatus);
        }

        if (tickRes.completed) {
          if (timerRef.current) clearInterval(timerRef.current);
          timerRef.current = null;
          showMsg(
            'ok',
            scheduler.end_reason === 'budget_exhausted'
              ? `Run stopped at minute ${tickRes.sim_minute}: energy budget exhausted!`
              : `Run completed at minute ${tickRes.sim_minute}!`
          );
        }
      }, intervalMs);
    },
    [persistBoundaryToDb, syncLocalFromScheduler]
  );

  // Restart interval if speed changes while running
  useEffect(() => {
    if (selectedRun?.status === 'running' && schedulerRef.current) {
      startTickLoop(selectedRun.id, speed);
    }
  }, [speed, selectedRun?.status, selectedRun?.id, startTickLoop]);

  // --- Handlers ---
  const handleSignOut = async () => {
    if (!isSupabaseConfigured()) {
      localSignOut();
      router.push('/login');
      return;
    }
    const supabase = createClient();
    await supabase.auth.signOut();
    router.push('/login');
  };

  const handleCreateZone = async (e: React.FormEvent) => {
    e.preventDefault();
    const cap = Number(zoneCap);
    if (!zoneName.trim() || !Number.isInteger(cap) || cap < 5) {
      showMsg('err', 'Zone name and capacity >= 5 kW are required.');
      return;
    }
    if (!isSupabaseConfigured()) {
      const data = localCreateZone(zoneName.trim(), cap);
      setZoneName('');
      showMsg('ok', `Zone "${data.name}" created.`);
      await loadZones();
      setSelectedZoneId(data.id);
      return;
    }
    const supabase = createClient();
    const { data, error } = await supabase
      .from('zones')
      .insert({ name: zoneName.trim(), capacity_kw: cap })
      .select()
      .single();
    if (error) {
      showMsg('err', error.message);
      return;
    }
    setZoneName('');
    showMsg('ok', `Zone "${data.name}" created.`);
    await loadZones();
    setSelectedZoneId(data.id);
  };

  const handleDeleteZone = async (id: string) => {
    if (!isSupabaseConfigured()) {
      localDeleteZone(id);
      showMsg('ok', 'Zone deleted.');
      await loadZones();
      return;
    }
    const supabase = createClient();
    const { error } = await supabase.from('zones').delete().eq('id', id);
    if (error) {
      showMsg('err', error.message);
      return;
    }
    showMsg('ok', 'Zone deleted.');
    await loadZones();
  };

  const handleAddConsumer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedZoneId || !consumerName.trim()) {
      showMsg('err', 'Select a zone and enter a consumer name.');
      return;
    }
    if (!isSupabaseConfigured()) {
      localAddConsumer(selectedZoneId, consumerName.trim(), consumerType);
      setConsumerName('');
      showMsg('ok', 'Consumer added.');
      await loadZoneDetails(selectedZoneId);
      return;
    }
    const supabase = createClient();
    const { error } = await supabase.from('consumers').insert({
      zone_id: selectedZoneId,
      name: consumerName.trim(),
      type: consumerType,
    });
    if (error) {
      showMsg('err', error.message);
      return;
    }
    setConsumerName('');
    showMsg('ok', 'Consumer added.');
    await loadZoneDetails(selectedZoneId);
  };

  const handleSaveConsumerEdit = async (id: string) => {
    if (!editConsumerName.trim()) return;
    if (!isSupabaseConfigured()) {
      localUpdateConsumer(id, editConsumerName.trim(), editConsumerType);
      setEditingConsumerId(null);
      await loadZoneDetails(selectedZoneId);
      return;
    }
    const supabase = createClient();
    const { error } = await supabase
      .from('consumers')
      .update({ name: editConsumerName.trim(), type: editConsumerType })
      .eq('id', id);
    if (error) {
      showMsg('err', error.message);
      return;
    }
    setEditingConsumerId(null);
    await loadZoneDetails(selectedZoneId);
  };

  const handleDeleteConsumer = async (id: string) => {
    if (!isSupabaseConfigured()) {
      localDeleteConsumer(id);
      await loadZoneDetails(selectedZoneId);
      return;
    }
    const supabase = createClient();
    const { error } = await supabase.from('consumers').delete().eq('id', id);
    if (error) {
      showMsg('err', error.message);
      return;
    }
    await loadZoneDetails(selectedZoneId);
  };

  const handleCreateRun = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedZoneId) {
      showMsg('err', 'Select a zone first.');
      return;
    }
    const budget = Number(energyBudgetKwh);
    if (!Number.isFinite(budget) || budget <= 0) {
      showMsg('err', 'Energy budget (kWh) must be greater than 0.');
      return;
    }
    if (!isSupabaseConfigured()) {
      const json = localCreateRun(
        selectedZoneId,
        Number(quantumMin) || 30,
        budget,
        true
      );
      const carriedMsg =
        json.carried_over_count > 0
          ? ` (${json.carried_over_count} unfinished demand(s) carried over)`
          : '';
      showMsg('ok', `Draft run created${carriedMsg}.`);
      await loadZoneDetails(selectedZoneId);
      setSelectedRunId(json.run.id);
      return;
    }
    setBusy(true);
    const res = await fetch('/api/runs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        zone_id: selectedZoneId,
        quantum_min: Number(quantumMin) || 30,
        energy_budget_kwh: budget,
        carry_over: true,
      }),
    });
    const json = await res.json();
    setBusy(false);
    if (!res.ok) {
      showMsg('err', json.error || 'Failed to create run.');
      return;
    }
    const carriedMsg =
      json.carried_over_count > 0
        ? ` (${json.carried_over_count} unfinished demand(s) carried over)`
        : '';
    showMsg('ok', `Draft run created${carriedMsg}.`);
    await loadZoneDetails(selectedZoneId);
    setSelectedRunId(json.run.id);
  };

  const handleAddDemand = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRunId || !demandConsumerId || !selectedZone) {
      showMsg('err', 'Select a draft run and a consumer.');
      return;
    }

    const kw = Number(demandKw);
    const mins = Number(demandMinutes);

    // Client-side validation matching server rules
    if (!Number.isInteger(kw) || kw < 5) {
      showMsg('err', 'Demand kW must be >= 5 kW.');
      return;
    }
    if (kw > selectedZone.capacity_kw) {
      showMsg(
        'err',
        `Demand (${kw} kW) exceeds zone capacity (${selectedZone.capacity_kw} kW) and can never run.`
      );
      return;
    }
    if (!Number.isInteger(mins) || mins < 10 || mins > 600) {
      showMsg('err', 'Minutes needed must be between 10 and 600.');
      return;
    }

    if (!isSupabaseConfigured()) {
      const res = localAddDemand(
        selectedRunId,
        demandConsumerId,
        kw,
        mins,
        demandUrgent
      );
      if (res.error) {
        showMsg('err', res.error);
        return;
      }
      showMsg('ok', 'Demand added to run.');
      await loadRunDetails(selectedRunId);
      return;
    }

    setBusy(true);
    const res = await fetch('/api/demands', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        run_id: selectedRunId,
        consumer_id: demandConsumerId,
        kw_needed: kw,
        minutes_needed: mins,
        urgent: demandUrgent,
      }),
    });
    const json = await res.json();
    setBusy(false);
    if (!res.ok) {
      showMsg('err', json.error || 'Failed to add demand.');
      return;
    }
    showMsg('ok', 'Demand added to run.');
    await loadRunDetails(selectedRunId);
  };

  const handleToggleDemandUrgent = async (d: DemandWithConsumer) => {
    if (!selectedRun || selectedRun.status === 'running') {
      showMsg('err', 'Pause or stop the run before editing demands.');
      return;
    }
    const nextUrgent = !d.urgent;
    if (!isSupabaseConfigured()) {
      localUpdateDemands([{ id: d.id, patch: { urgent: nextUrgent } }]);
    } else {
      const supabase = createClient();
      const { error } = await supabase
        .from('demands')
        .update({ urgent: nextUrgent })
        .eq('id', d.id);
      if (error) {
        showMsg('err', error.message);
        return;
      }
    }
    await loadRunDetails(selectedRun.id);
    showMsg(
      'ok',
      `${d.consumers?.name ?? 'Consumer'} marked as ${nextUrgent ? 'Urgent' : 'Normal'}.${
        selectedRun.status !== 'draft' ? ' Click Restart to run with this change.' : ''
      }`
    );
  };

  const handleSaveDemandEdit = async (d: DemandWithConsumer) => {
    if (!selectedRun || !selectedZone || selectedRun.status === 'running') {
      showMsg('err', 'Pause or stop the run before editing demands.');
      return;
    }
    const kw = Number(editDemandKw);
    const mins = Number(editDemandMinutes);

    if (!Number.isInteger(kw) || kw < 5) {
      showMsg('err', 'Demand kW must be >= 5 kW.');
      return;
    }
    if (kw > selectedZone.capacity_kw) {
      showMsg(
        'err',
        `Demand (${kw} kW) exceeds zone capacity (${selectedZone.capacity_kw} kW).`
      );
      return;
    }
    if (!Number.isInteger(mins) || mins < 10 || mins > 600) {
      showMsg('err', 'Minutes needed must be between 10 and 600.');
      return;
    }

    if (!isSupabaseConfigured()) {
      localUpdateDemands([
        {
          id: d.id,
          patch: { kw_needed: kw, minutes_needed: mins, urgent: editDemandUrgent },
        },
      ]);
    } else {
      const supabase = createClient();
      const { error } = await supabase
        .from('demands')
        .update({ kw_needed: kw, minutes_needed: mins, urgent: editDemandUrgent })
        .eq('id', d.id);
      if (error) {
        showMsg('err', error.message);
        return;
      }
    }
    setEditingDemandId(null);
    await loadRunDetails(selectedRun.id);
    showMsg(
      'ok',
      `Demand updated.${
        selectedRun.status !== 'draft' ? ' Click Restart to run with this change.' : ''
      }`
    );
  };

  const handleDeleteDemand = async (d: DemandWithConsumer) => {
    if (!selectedRun || selectedRun.status === 'running') {
      showMsg('err', 'Pause or stop the run before deleting demands.');
      return;
    }
    if (!isSupabaseConfigured()) {
      localDeleteDemand(d.id);
    } else {
      const supabase = createClient();
      const { error } = await supabase.from('demands').delete().eq('id', d.id);
      if (error) {
        showMsg('err', error.message);
        return;
      }
    }
    await loadRunDetails(selectedRun.id);
    showMsg('ok', 'Demand removed from run.');
  };

  const handleStartRun = async () => {
    if (!selectedRun || !selectedZone || demands.length === 0) {
      showMsg('err', 'Add at least one demand before starting.');
      return;
    }

    // Enforce: only one run may be active (running or paused) at a time
    if (!isSupabaseConfigured()) {
      const activeLocal = localGetAllRuns().filter(
        (r) =>
          (r.status === 'running' || r.status === 'paused') &&
          r.id !== selectedRun.id
      );
      if (activeLocal.length > 0) {
        showMsg(
          'err',
          'Another run is currently running or paused. Stop it before starting a new run.'
        );
        return;
      }
    } else {
      const supabase = createClient();
      const { data: activeRuns } = await supabase
        .from('runs')
        .select('id')
        .in('status', ['running', 'paused'])
        .neq('id', selectedRun.id);

      if (activeRuns && activeRuns.length > 0) {
        showMsg(
          'err',
          'Another run is currently running or paused. Stop it before starting a new run.'
        );
        return;
      }
    }

    try {
      const inputs: DemandInput[] = demands.map((d) => ({
        id: d.id,
        consumer: d.consumers?.name ?? 'Consumer',
        kw_needed: d.kw_needed,
        minutes_needed: d.minutes_needed,
        urgent: d.urgent,
        arrival_order: d.arrival_order,
      }));

      const scheduler = new LiveScheduler(
        selectedZone.capacity_kw,
        selectedRun.quantum_min,
        inputs,
        Number(selectedRun.energy_budget_kwh ?? 210)
      );
      schedulerRef.current = scheduler;

      if (!isSupabaseConfigured()) {
        localUpdateRun(selectedRun.id, {
          status: 'running',
          end_reason: null,
          started_at: new Date().toISOString(),
          sim_minute: 0,
        });
      } else {
        const supabase = createClient();
        await supabase
          .from('runs')
          .update({
            status: 'running',
            end_reason: null,
            started_at: new Date().toISOString(),
            sim_minute: 0,
          })
          .eq('id', selectedRun.id);
      }

      syncLocalFromScheduler(scheduler, 'running');
      persistBoundaryToDb(selectedRun.id, scheduler, [], 'running');
      startTickLoop(selectedRun.id, speed);
      showMsg('ok', `Run started at ${speed}x speed.`);
    } catch (err) {
      showMsg('err', err instanceof Error ? err.message : 'Cannot start run.');
    }
  };

  const handlePauseRun = async () => {
    if (!selectedRun) return;
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (schedulerRef.current) {
      syncLocalFromScheduler(schedulerRef.current, 'paused');
      persistBoundaryToDb(selectedRun.id, schedulerRef.current, [], 'paused');
    } else {
      if (!isSupabaseConfigured()) {
        localUpdateRun(selectedRun.id, { status: 'paused' });
      } else {
        const supabase = createClient();
        await supabase
          .from('runs')
          .update({ status: 'paused' })
          .eq('id', selectedRun.id);
      }
      setRuns((prev) =>
        prev.map((r) => (r.id === selectedRun.id ? { ...r, status: 'paused' } : r))
      );
    }
    showMsg('ok', 'Run paused.');
  };

  const handleResumeRun = async () => {
    if (!selectedRun || !selectedZone) return;
    if (!schedulerRef.current) {
      showMsg(
        'err',
        'Live clock session was lost on page reload. Stop this run to carry remaining minutes into a new run.'
      );
      return;
    }
    if (!isSupabaseConfigured()) {
      localUpdateRun(selectedRun.id, { status: 'running' });
    } else {
      const supabase = createClient();
      await supabase
        .from('runs')
        .update({ status: 'running' })
        .eq('id', selectedRun.id);
    }
    syncLocalFromScheduler(schedulerRef.current, 'running');
    startTickLoop(selectedRun.id, speed);
    showMsg('ok', `Run resumed at ${speed}x speed.`);
  };

  const handleStopRun = async () => {
    if (!selectedRun) return;
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (schedulerRef.current) {
      syncLocalFromScheduler(schedulerRef.current, 'stopped');
      persistBoundaryToDb(selectedRun.id, schedulerRef.current, [], 'stopped');
      schedulerRef.current = null;
    } else {
      if (!isSupabaseConfigured()) {
        localUpdateRun(selectedRun.id, {
          status: 'stopped',
          ended_at: new Date().toISOString(),
        });
      } else {
        const supabase = createClient();
        await supabase
          .from('runs')
          .update({ status: 'stopped', ended_at: new Date().toISOString() })
          .eq('id', selectedRun.id);
      }
      await loadZoneDetails(selectedZoneId);
    }
    showMsg(
      'ok',
      'Run stopped. Unfinished demands keep their remaining minutes for the next run.'
    );
  };

  const handleRestartRun = async () => {
    if (!selectedRun || !selectedZone || demands.length === 0) return;

    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    schedulerRef.current = null;

    if (!isSupabaseConfigured()) {
      const activeLocal = localGetAllRuns().filter(
        (r) =>
          (r.status === 'running' || r.status === 'paused') &&
          r.id !== selectedRun.id
      );
      if (activeLocal.length > 0) {
        showMsg(
          'err',
          'Another run is currently running or paused. Stop it first.'
        );
        return;
      }
      localRestartRun(selectedRun.id);
    } else {
      const supabase = createClient();
      const { data: activeRuns } = await supabase
        .from('runs')
        .select('id')
        .in('status', ['running', 'paused'])
        .neq('id', selectedRun.id);

      if (activeRuns && activeRuns.length > 0) {
        showMsg(
          'err',
          'Another run is currently running or paused. Stop it first.'
        );
        return;
      }

      await supabase.from('turns').delete().eq('run_id', selectedRun.id);
      await supabase
        .from('demands')
        .update({
          minutes_received: 0,
          total_waited_min: 0,
          status: 'waiting',
          finished_at_min: null,
        })
        .eq('run_id', selectedRun.id);
      await supabase
        .from('runs')
        .update({
          status: 'draft',
          end_reason: null,
          sim_minute: 0,
          started_at: null,
          ended_at: null,
        })
        .eq('id', selectedRun.id);
    }

    setTurns([]);

    try {
      const inputs: DemandInput[] = demands.map((d) => ({
        id: d.id,
        consumer: d.consumers?.name ?? 'Consumer',
        kw_needed: d.kw_needed,
        minutes_needed: d.minutes_needed,
        urgent: d.urgent,
        arrival_order: d.arrival_order,
      }));

      const scheduler = new LiveScheduler(
        selectedZone.capacity_kw,
        selectedRun.quantum_min,
        inputs,
        Number(selectedRun.energy_budget_kwh ?? 210)
      );
      schedulerRef.current = scheduler;

      if (!isSupabaseConfigured()) {
        localUpdateRun(selectedRun.id, {
          status: 'running',
          end_reason: null,
          started_at: new Date().toISOString(),
          ended_at: null,
          sim_minute: 0,
        });
      } else {
        const supabase = createClient();
        await supabase
          .from('runs')
          .update({
            status: 'running',
            end_reason: null,
            started_at: new Date().toISOString(),
            ended_at: null,
            sim_minute: 0,
          })
          .eq('id', selectedRun.id);
      }

      syncLocalFromScheduler(scheduler, 'running');
      persistBoundaryToDb(selectedRun.id, scheduler, [], 'running');
      startTickLoop(selectedRun.id, speed);
      showMsg('ok', `Run restarted from minute 0 at ${speed}x speed.`);
    } catch (err) {
      showMsg('err', err instanceof Error ? err.message : 'Cannot restart run.');
    }
  };

  const handleDemoAction = async (
    action: 'load' | 'reset',
    scenario: DemoScenario = 'equal'
  ) => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    schedulerRef.current = null;

    const scenarioLabels: Record<DemoScenario, string> = {
      less: 'Case 1: Zone A (Shortage) — 90 kWh budget vs 150 kWh needed',
      equal: 'Case 2: Zone 1 (Exact Fit) — 210 kWh budget vs 210 kWh needed',
      more: 'Case 3: Zone B (Surplus) — 250 kWh budget vs 160 kWh needed',
    };

    if (!isSupabaseConfigured()) {
      const json = localDemoAction(action, scenario);
      showMsg(
        'ok',
        action === 'reset'
          ? 'All data cleared and default scenario (210 kWh) recreated fresh.'
          : `Loaded ${scenarioLabels[scenario]}.`
      );
      await loadZones();
      setSelectedZoneId(json.zone.id);
      await loadZoneDetails(json.zone.id);
      setSelectedRunId(json.run.id);
      await loadRunDetails(json.run.id);
      return;
    }

    setBusy(true);
    const res = await fetch('/api/demo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, scenario }),
    });
    const json = await res.json();
    setBusy(false);
    if (!res.ok) {
      showMsg('err', json.error || 'Demo action failed.');
      return;
    }
    showMsg(
      'ok',
      action === 'reset'
        ? 'All data cleared and default scenario (210 kWh) recreated fresh.'
        : `Loaded ${scenarioLabels[scenario]}.`
    );
    await loadZones();
    if (json.zone?.id) {
      setSelectedZoneId(json.zone.id);
      await loadZoneDetails(json.zone.id);
    }
    if (json.run?.id) {
      setSelectedRunId(json.run.id);
      await loadRunDetails(json.run.id);
    }
  };

  if (!authChecked) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-10 text-center text-sm text-slate-500">
        Checking admin session...
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6">
      {/* Top Bar */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">
            Admin Panel
          </h1>
          <p className="text-xs text-slate-500">
            Signed in as {userEmail ?? 'Admin'} &bull; Manage zones, consumers,
            demands, and live scheduling runs
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => handleDemoAction('load', 'less')}
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
            title="Zone A (100 kW): 90 kWh budget vs 150 kWh needed (stops early)"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Case 1: Budget &lt; Need (90/150 kWh)
          </button>
          <button
            onClick={() => handleDemoAction('load', 'equal')}
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-2 text-xs font-semibold text-white hover:bg-amber-600 disabled:opacity-50"
            title="Zone 1 (150 kW): 210 kWh budget vs 210 kWh needed (exact fit)"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Case 2: Budget = Need (210/210 kWh)
          </button>
          <button
            onClick={() => handleDemoAction('load', 'more')}
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            title="Zone B (120 kW): 250 kWh budget vs 160 kWh needed (90 kWh left)"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Case 3: Budget &gt; Need (250/160 kWh)
          </button>
          <button
            onClick={() => handleDemoAction('reset', 'equal')}
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
          >
            <RotateCcw className="h-4 w-4" />
            Reset Demo Data
          </button>
          <button
            onClick={handleSignOut}
            className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100"
          >
            <LogOut className="h-4 w-4" />
            Sign Out
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`flex items-center justify-between rounded-xl border px-4 py-3 text-sm ${
            feedback.type === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-rose-200 bg-rose-50 text-rose-800'
          }`}
        >
          <span>{feedback.text}</span>
          <button
            onClick={() => setFeedback(null)}
            className="text-xs font-bold underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Sections 1 & 2: Zones & Consumers */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* 1. Zones */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="mb-3 text-base font-bold text-slate-900">1. Zones</h2>
          <form onSubmit={handleCreateZone} className="mb-4 flex flex-wrap gap-2">
            <input
              type="text"
              placeholder="Zone name (e.g. Zone 1)"
              value={zoneName}
              onChange={(e) => setZoneName(e.target.value)}
              className="flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
            <input
              type="number"
              min={5}
              placeholder="Capacity kW"
              value={zoneCap}
              onChange={(e) => setZoneCap(e.target.value)}
              className="w-28 rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-sm font-semibold text-white hover:bg-slate-800"
            >
              <Plus className="h-4 w-4" /> Add
            </button>
          </form>

          <div className="space-y-2">
            {zones.length === 0 ? (
              <p className="text-sm text-slate-500">No zones yet.</p>
            ) : (
              zones.map((z) => (
                <div
                  key={z.id}
                  onClick={() => setSelectedZoneId(z.id)}
                  className={`flex cursor-pointer items-center justify-between rounded-xl border px-3.5 py-2.5 transition-colors ${
                    z.id === selectedZoneId
                      ? 'border-amber-400 bg-amber-50/70'
                      : 'border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <div>
                    <span className="font-semibold text-slate-900">{z.name}</span>
                    <span className="ml-2 font-mono text-xs text-slate-600">
                      {z.capacity_kw} kW pool
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDeleteZone(z.id);
                    }}
                    className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    title="Delete zone"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))
            )}
          </div>
        </section>

        {/* 2. Consumers */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="mb-3 text-base font-bold text-slate-900">
            2. Consumers {selectedZone ? `in ${selectedZone.name}` : ''}
          </h2>
          <form onSubmit={handleAddConsumer} className="mb-4 flex flex-wrap gap-2">
            <input
              type="text"
              placeholder="Consumer name"
              value={consumerName}
              onChange={(e) => setConsumerName(e.target.value)}
              disabled={!selectedZoneId}
              className="flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm disabled:bg-slate-100"
            />
            <select
              value={consumerType}
              onChange={(e) => setConsumerType(e.target.value as ConsumerType)}
              disabled={!selectedZoneId}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            >
              <option value="Hospital">Hospital</option>
              <option value="School">School</option>
              <option value="Housing">Housing</option>
              <option value="Others">Others</option>
            </select>
            <button
              type="submit"
              disabled={!selectedZoneId}
              className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              <Plus className="h-4 w-4" /> Add
            </button>
          </form>

          <div className="space-y-2">
            {consumers.length === 0 ? (
              <p className="text-sm text-slate-500">
                No consumers in this zone yet.
              </p>
            ) : (
              consumers.map((c) => (
                <div
                  key={c.id}
                  className="flex items-center justify-between rounded-xl border border-slate-200 px-3.5 py-2"
                >
                  {editingConsumerId === c.id ? (
                    <div className="flex flex-1 items-center gap-2">
                      <input
                        type="text"
                        value={editConsumerName}
                        onChange={(e) => setEditConsumerName(e.target.value)}
                        className="flex-1 rounded border border-slate-300 px-2 py-1 text-sm"
                      />
                      <select
                        value={editConsumerType}
                        onChange={(e) =>
                          setEditConsumerType(e.target.value as ConsumerType)
                        }
                        className="rounded border border-slate-300 px-2 py-1 text-sm"
                      >
                        <option value="Hospital">Hospital</option>
                        <option value="School">School</option>
                        <option value="Housing">Housing</option>
                        <option value="Others">Others</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => handleSaveConsumerEdit(c.id)}
                        className="rounded p-1 text-emerald-600 hover:bg-emerald-50"
                      >
                        <Check className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingConsumerId(null)}
                        className="rounded p-1 text-slate-500 hover:bg-slate-100"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  ) : (
                    <>
                      <div>
                        <span className="font-semibold text-slate-900">
                          {c.name}
                        </span>
                        <span className="ml-2 rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-600">
                          {c.type}
                        </span>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingConsumerId(c.id);
                            setEditConsumerName(c.name);
                            setEditConsumerType(c.type);
                          }}
                          className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                        >
                          <Edit3 className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteConsumer(c.id)}
                          className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </>
                  )}
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      {/* Section 3: Demands & Runs */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="mb-4 text-base font-bold text-slate-900">
          3. Demands &amp; Runs
        </h2>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* Create Run */}
          <form
            onSubmit={handleCreateRun}
            className="rounded-xl border border-slate-200 bg-slate-50 p-4"
          >
            <div className="mb-2 text-sm font-semibold text-slate-800">
              Create New Run for {selectedZone?.name ?? 'Zone'}
            </div>
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label className="mb-1 block text-xs text-slate-600">
                  Time Quantum (min)
                </label>
                <input
                  type="number"
                  min={5}
                  max={180}
                  value={quantumMin}
                  onChange={(e) => setQuantumMin(e.target.value)}
                  className="w-32 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-slate-600">
                  Energy budget (kWh) *
                </label>
                <input
                  type="number"
                  required
                  min={0.01}
                  step="any"
                  value={energyBudgetKwh}
                  onChange={(e) => setEnergyBudgetKwh(e.target.value)}
                  className="w-36 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={!selectedZoneId || busy}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-1.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                <Plus className="h-4 w-4" /> Create Draft Run
              </button>
            </div>
            <p className="mt-2 text-xs text-slate-500">
              Unfinished demands from a previously stopped run in this zone are
              automatically carried over with their remaining minutes.
            </p>
          </form>

          {/* Add Demand */}
          <form
            onSubmit={handleAddDemand}
            className="rounded-xl border border-slate-200 bg-slate-50 p-4"
          >
            <div className="mb-2 text-sm font-semibold text-slate-800">
              Add Demand to Selected Draft Run
            </div>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div className="col-span-2 sm:col-span-1">
                <label className="mb-1 block text-xs text-slate-600">
                  Consumer
                </label>
                <select
                  value={demandConsumerId}
                  onChange={(e) => setDemandConsumerId(e.target.value)}
                  disabled={selectedRun?.status !== 'draft'}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                >
                  {consumers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs text-slate-600">
                  kW (5–{selectedZone?.capacity_kw ?? 150})
                </label>
                <input
                  type="number"
                  min={5}
                  max={selectedZone?.capacity_kw ?? 150}
                  value={demandKw}
                  onChange={(e) => setDemandKw(e.target.value)}
                  disabled={selectedRun?.status !== 'draft'}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-slate-600">
                  Min (10–600)
                </label>
                <input
                  type="number"
                  min={10}
                  max={600}
                  value={demandMinutes}
                  onChange={(e) => setDemandMinutes(e.target.value)}
                  disabled={selectedRun?.status !== 'draft'}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                />
              </div>
              <div className="flex items-end pb-1">
                <label className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={demandUrgent}
                    onChange={(e) => setDemandUrgent(e.target.checked)}
                    disabled={selectedRun?.status !== 'draft'}
                    className="h-4 w-4 rounded border-slate-300 text-amber-600"
                  />
                  Urgent
                </label>
              </div>
            </div>
            <button
              type="submit"
              disabled={selectedRun?.status !== 'draft' || busy}
              className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-4 py-1.5 text-sm font-semibold text-white hover:bg-amber-600 disabled:opacity-50"
            >
              <Plus className="h-4 w-4" /> Add Demand
            </button>
          </form>
        </div>

        {/* Demands List in Selected Run (Edit / Toggle Urgent / Delete) */}
        <div className="mt-6 rounded-xl border border-slate-200 bg-slate-50 p-4">
          {(() => {
            const totalNeededKwh = demands.reduce(
              (sum, d) => sum + (d.kw_needed * d.minutes_needed) / 60,
              0
            );
            const runBudgetKwh = Number(selectedRun?.energy_budget_kwh ?? 210);
            const isShortage = selectedRun && totalNeededKwh > runBudgetKwh + 1e-9;

            return (
              <div className="mb-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-800">
                    Demands in Selected Run ({demands.length})
                  </h3>
                  <span className="font-mono text-xs font-semibold text-slate-700">
                    Total energy needed: {Number(totalNeededKwh.toFixed(2))} kWh of{' '}
                    {Number(runBudgetKwh.toFixed(2))} kWh budget
                  </span>
                </div>
                {isShortage && (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">
                    Budget is less than the total need — the run will stop when the
                    budget finishes, and some demands will stay unmet.
                  </div>
                )}
              </div>
            );
          })()}

          {demands.length === 0 ? (
            <p className="text-sm text-slate-500">
              No demands in this run yet.
            </p>
          ) : (
            <div className="space-y-2">
              {demands.map((d) => {
                const isLocked = selectedRun?.status === 'running';
                const isEditing = editingDemandId === d.id;

                return (
                  <div
                    key={d.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2"
                  >
                    {isEditing ? (
                      <div className="flex flex-1 flex-wrap items-center gap-2">
                        <span className="min-w-[90px] text-sm font-semibold text-slate-900">
                          {d.consumers?.name ?? 'Consumer'}
                        </span>
                        <input
                          type="number"
                          min={5}
                          max={selectedZone?.capacity_kw ?? 150}
                          value={editDemandKw}
                          onChange={(e) => setEditDemandKw(e.target.value)}
                          className="w-20 rounded border border-slate-300 px-2 py-1 text-sm"
                          title="kW"
                        />
                        <span className="text-xs text-slate-500">kW</span>
                        <input
                          type="number"
                          min={10}
                          max={600}
                          value={editDemandMinutes}
                          onChange={(e) => setEditDemandMinutes(e.target.value)}
                          className="w-20 rounded border border-slate-300 px-2 py-1 text-sm"
                          title="Minutes"
                        />
                        <span className="text-xs text-slate-500">min</span>
                        <label className="inline-flex items-center gap-1 text-xs font-medium text-slate-700">
                          <input
                            type="checkbox"
                            checked={editDemandUrgent}
                            onChange={(e) => setEditDemandUrgent(e.target.checked)}
                            className="h-3.5 w-3.5 rounded border-slate-300"
                          />
                          Urgent
                        </label>
                        <div className="ml-auto flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleSaveDemandEdit(d)}
                            className="rounded p-1 text-emerald-600 hover:bg-emerald-50"
                            title="Save"
                          >
                            <Check className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingDemandId(null)}
                            className="rounded p-1 text-slate-500 hover:bg-slate-100"
                            title="Cancel"
                          >
                            <X className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-slate-900">
                            {d.consumers?.name ?? 'Consumer'}
                          </span>
                          <span className="font-mono text-xs text-slate-600">
                            {d.kw_needed} kW &bull; {d.minutes_needed} min &bull;{' '}
                            {Number(((d.kw_needed * d.minutes_needed) / 60).toFixed(2))} kWh
                          </span>
                          <button
                            type="button"
                            disabled={isLocked}
                            onClick={() => handleToggleDemandUrgent(d)}
                            className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold transition-colors disabled:opacity-50 ${
                              d.urgent
                                ? 'bg-rose-100 text-rose-700 hover:bg-rose-200'
                                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                            }`}
                            title="Click to toggle Urgent / Normal"
                          >
                            {d.urgent ? 'URGENT (click to toggle)' : 'Normal (click for Urgent)'}
                          </button>
                        </div>

                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={isLocked}
                            onClick={() => {
                              setEditingDemandId(d.id);
                              setEditDemandKw(String(d.kw_needed));
                              setEditDemandMinutes(String(d.minutes_needed));
                              setEditDemandUrgent(d.urgent);
                            }}
                            className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-40"
                            title="Edit demand"
                          >
                            <Edit3 className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            disabled={isLocked}
                            onClick={() => handleDeleteDemand(d)}
                            className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40"
                            title="Delete demand"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* Section 4: Run Console */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              4. Run Console
            </h2>
            <p className="text-xs text-slate-500">
              Control simulation speed and live scheduling turns (writes to DB at
              turn boundaries)
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selectedRunId}
              onChange={(e) => setSelectedRunId(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
            >
              {runs.length === 0 ? (
                <option value="">No runs available</option>
              ) : (
                runs.map((r) => (
                  <option key={r.id} value={r.id}>
                    Run ({r.status.toUpperCase()}) &bull; q={r.quantum_min}m &bull;{' '}
                    {r.sim_minute}m
                  </option>
                ))
              )}
            </select>

            {/* Speed Selector */}
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5">
              {([1, 60, 300] as SpeedOption[]).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setSpeed(s)}
                  className={`rounded-md px-2.5 py-1 text-xs font-bold transition-colors ${
                    speed === s
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {s}x
                </button>
              ))}
            </div>

            {selectedRun?.status === 'draft' && (
              <button
                type="button"
                onClick={handleStartRun}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-sm font-semibold text-white hover:bg-emerald-700"
              >
                <Play className="h-4 w-4" /> Start
              </button>
            )}

            {selectedRun?.status === 'running' && (
              <button
                type="button"
                onClick={handlePauseRun}
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3.5 py-1.5 text-sm font-semibold text-white hover:bg-amber-600"
              >
                <Pause className="h-4 w-4" /> Pause
              </button>
            )}

            {selectedRun?.status === 'paused' && (
              <button
                type="button"
                onClick={handleResumeRun}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-sm font-semibold text-white hover:bg-emerald-700"
              >
                <Play className="h-4 w-4" /> Resume
              </button>
            )}

            {(selectedRun?.status === 'running' ||
              selectedRun?.status === 'paused') && (
              <button
                type="button"
                onClick={handleStopRun}
                className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3.5 py-1.5 text-sm font-semibold text-white hover:bg-rose-700"
              >
                <Square className="h-4 w-4" /> Stop
              </button>
            )}

            {(selectedRun?.status === 'completed' ||
              selectedRun?.status === 'stopped' ||
              selectedRun?.status === 'paused') && (
              <button
                type="button"
                onClick={handleRestartRun}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-sm font-semibold text-white hover:bg-indigo-700"
              >
                <RotateCcw className="h-4 w-4" /> Restart
              </button>
            )}
          </div>
        </div>

        {/* Live Queue & Turn Log (same view as Live Board) */}
        <LiveBoardView
          zone={selectedZone}
          run={selectedRun}
          demands={demands}
          turns={turns}
          connectionMode="realtime"
        />
      </section>
    </div>
  );
}
