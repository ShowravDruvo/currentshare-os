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
    const {
      zone_id,
      quantum_min = 30,
      energy_budget_kwh,
      carry_over = true,
    } = body;

    if (!zone_id) {
      return NextResponse.json({ error: 'zone_id is required.' }, { status: 400 });
    }

    const quantum = Number(quantum_min);
    if (!Number.isInteger(quantum) || quantum < 5 || quantum > 180) {
      return NextResponse.json(
        { error: 'Quantum must be between 5 and 180 minutes.' },
        { status: 400 }
      );
    }

    const budget = Number(energy_budget_kwh);
    if (!Number.isFinite(budget) || budget <= 0) {
      return NextResponse.json(
        { error: 'Energy budget (kWh) must be greater than 0.' },
        { status: 400 }
      );
    }

    // Create new draft run
    const { data: newRun, error: runErr } = await supabase
      .from('runs')
      .insert({
        zone_id,
        quantum_min: quantum,
        energy_budget_kwh: budget,
        status: 'draft',
        end_reason: null,
        sim_minute: 0,
      })
      .select()
      .single();

    if (runErr || !newRun) {
      return NextResponse.json(
        { error: runErr?.message || 'Failed to create run.' },
        { status: 400 }
      );
    }

    let carriedCount = 0;

    if (carry_over) {
      // Check most recent stopped run for this zone
      const { data: stoppedRuns } = await supabase
        .from('runs')
        .select('id')
        .eq('zone_id', zone_id)
        .eq('status', 'stopped')
        .order('ended_at', { ascending: false })
        .limit(1);

      const lastStopped = stoppedRuns?.[0];
      if (lastStopped) {
        const { data: unfinished } = await supabase
          .from('demands')
          .select('*')
          .eq('run_id', lastStopped.id)
          .neq('status', 'done')
          .order('arrival_order', { ascending: true });

        const toCarry = (unfinished ?? [])
          .map((d) => ({
            ...d,
            remaining: d.minutes_needed - d.minutes_received,
          }))
          .filter((d) => d.remaining > 0);

        if (toCarry.length > 0) {
          const rows = toCarry.map((d, idx) => ({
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

          const { error: carryErr } = await supabase.from('demands').insert(rows);
          if (!carryErr) {
            carriedCount = rows.length;
          }
        }
      }
    }

    return NextResponse.json(
      { run: newRun, carried_over_count: carriedCount },
      { status: 201 }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Invalid request';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
