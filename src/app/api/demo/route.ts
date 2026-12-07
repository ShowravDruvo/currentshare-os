import { NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase/server';

export async function POST(request: Request) {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await request.json();
    const action = body.action as 'load' | 'reset';
    const scenario = (body.scenario as 'less' | 'equal' | 'more') ?? 'equal';

    const scenarioConfigs = {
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
    } as const;

    const cfg = scenarioConfigs[scenario] ?? scenarioConfigs.equal;

    if (action === 'reset' || action === 'load') {
      // Delete in dependency order so each scenario loads cleanly
      await supabase.from('turns').delete().neq('id', '00000000-0000-0000-0000-000000000000');
      await supabase.from('demands').delete().neq('id', '00000000-0000-0000-0000-000000000000');
      await supabase.from('runs').delete().neq('id', '00000000-0000-0000-0000-000000000000');
      await supabase.from('consumers').delete().neq('id', '00000000-0000-0000-0000-000000000000');
      await supabase.from('zones').delete().neq('id', '00000000-0000-0000-0000-000000000000');
    }

    const { data: zone, error: zoneErr } = await supabase
      .from('zones')
      .insert({ name: cfg.zoneName, capacity_kw: cfg.capacityKw })
      .select()
      .single();

    if (zoneErr || !zone) {
      return NextResponse.json(
        { error: zoneErr?.message || 'Failed to create demo zone.' },
        { status: 400 }
      );
    }

    const consumerDefs = cfg.consumers.map((c) => ({
      zone_id: zone.id,
      name: c.name,
      type: c.type,
    }));

    const { data: consumers, error: consErr } = await supabase
      .from('consumers')
      .insert(consumerDefs)
      .select();

    if (consErr || !consumers) {
      return NextResponse.json(
        { error: consErr?.message || 'Failed to create demo consumers.' },
        { status: 400 }
      );
    }

    const byName = Object.fromEntries(consumers.map((c) => [c.name, c.id]));

    const { data: run, error: runErr } = await supabase
      .from('runs')
      .insert({
        zone_id: zone.id,
        quantum_min: cfg.quantumMin,
        energy_budget_kwh: cfg.energyBudgetKwh,
        status: 'draft',
        end_reason: null,
        sim_minute: 0,
      })
      .select()
      .single();

    if (runErr || !run) {
      return NextResponse.json(
        { error: runErr?.message || 'Failed to create demo run.' },
        { status: 400 }
      );
    }

    const demandsPayload = cfg.consumers.map((c, idx) => ({
      run_id: run.id,
      consumer_id: byName[c.name],
      kw_needed: c.kw,
      minutes_needed: c.min,
      urgent: c.urgent,
      arrival_order: idx + 1,
      status: 'waiting',
      minutes_received: 0,
      total_waited_min: 0,
    }));

    const { error: demErr } = await supabase.from('demands').insert(demandsPayload);
    if (demErr) {
      return NextResponse.json({ error: demErr.message }, { status: 400 });
    }

    return NextResponse.json({ zone, run }, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Demo action failed';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
