'use client';

import { useCallback, useEffect, useState } from 'react';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/client';
import {
  localGetAllRuns,
  localGetDemandsWithConsumers,
  localGetTurns,
  localGetZones,
  subscribeLocalChanges,
} from '@/lib/localStore';
import { LiveBoardView, type DemandWithConsumer } from '@/components/LiveBoardView';
import type { Run, Turn, Zone } from '@/types/database';

export default function LiveBoardPage() {
  const [zone, setZone] = useState<Zone | null>(null);
  const [run, setRun] = useState<Run | null>(null);
  const [demands, setDemands] = useState<DemandWithConsumer[]>([]);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [loading, setLoading] = useState(true);
  const [connectionMode, setConnectionMode] = useState<'realtime' | 'polling'>('polling');

  const fetchLatest = useCallback(async () => {
    if (!isSupabaseConfigured()) {
      const allRuns = localGetAllRuns();
      const activeRun =
        allRuns.find((r) => r.status === 'running' || r.status === 'paused') ??
        allRuns[allRuns.length - 1] ??
        null;

      if (!activeRun) {
        setRun(null);
        setZone(null);
        setDemands([]);
        setTurns([]);
        setLoading(false);
        return;
      }

      const z = localGetZones().find((item) => item.id === activeRun.zone_id) ?? null;
      setZone(z);
      setRun(activeRun);
      setDemands(localGetDemandsWithConsumers(activeRun.id));
      setTurns(localGetTurns(activeRun.id));
      setConnectionMode('realtime');
      setLoading(false);
      return;
    }

    const supabase = createClient();

    // Prefer an active (running or paused) run, else latest run
    const { data: activeRuns } = await supabase
      .from('runs')
      .select('*')
      .in('status', ['running', 'paused'])
      .limit(1);

    let selectedRun: Run | null = activeRuns?.[0] ?? null;

    if (!selectedRun) {
      const { data: recentRuns } = await supabase
        .from('runs')
        .select('*')
        .order('started_at', { ascending: false, nullsFirst: false })
        .limit(1);
      selectedRun = recentRuns?.[0] ?? null;
    }

    if (!selectedRun) {
      setRun(null);
      setZone(null);
      setDemands([]);
      setTurns([]);
      setLoading(false);
      return;
    }

    const [{ data: zoneData }, { data: demandsData }, { data: turnsData }] =
      await Promise.all([
        supabase.from('zones').select('*').eq('id', selectedRun.zone_id).single(),
        supabase
          .from('demands')
          .select('*, consumers(*)')
          .eq('run_id', selectedRun.id)
          .order('arrival_order', { ascending: true }),
        supabase
          .from('turns')
          .select('*')
          .eq('run_id', selectedRun.id)
          .order('start_min', { ascending: true }),
      ]);

    setZone(zoneData ?? null);
    setRun(selectedRun);
    setDemands((demandsData as DemandWithConsumer[]) ?? []);
    setTurns(turnsData ?? []);
    setLoading(false);
  }, []);

  useEffect(() => {
    fetchLatest();

    if (!isSupabaseConfigured()) {
      return subscribeLocalChanges(() => {
        fetchLatest();
      });
    }
    const supabase = createClient();

    // Subscribe to Supabase Realtime; fallback polling every 5s always ensures freshness
    const channel = supabase
      .channel('live-board-updates')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'runs' },
        () => fetchLatest()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'demands' },
        () => fetchLatest()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'turns' },
        () => fetchLatest()
      )
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          setConnectionMode('realtime');
        } else {
          setConnectionMode('polling');
        }
      });

    const pollInterval = setInterval(fetchLatest, 5000);

    return () => {
      clearInterval(pollInterval);
      supabase.removeChannel(channel);
    };
  }, [fetchLatest]);

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
      {loading ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
          Loading Live Board...
        </div>
      ) : (
        <LiveBoardView
          zone={zone}
          run={run}
          demands={demands}
          turns={turns}
          connectionMode={connectionMode}
        />
      )}
    </div>
  );
}
