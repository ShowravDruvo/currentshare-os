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
    const { run_id, consumer_id, kw_needed, minutes_needed, urgent } = body;

    if (!run_id || !consumer_id) {
      return NextResponse.json(
        { error: 'run_id and consumer_id are required.' },
        { status: 400 }
      );
    }

    const kw = Number(kw_needed);
    const mins = Number(minutes_needed);

    if (!Number.isInteger(kw) || kw < 5) {
      return NextResponse.json(
        { error: 'Demand kW must be an integer >= 5 kW.' },
        { status: 400 }
      );
    }

    if (!Number.isInteger(mins) || mins < 10 || mins > 600) {
      return NextResponse.json(
        { error: 'Minutes needed must be between 10 and 600.' },
        { status: 400 }
      );
    }

    const { data: run, error: runErr } = await supabase
      .from('runs')
      .select('id, zone_id, status')
      .eq('id', run_id)
      .single();

    if (runErr || !run) {
      return NextResponse.json({ error: 'Run not found.' }, { status: 404 });
    }

    if (run.status !== 'draft') {
      return NextResponse.json(
        { error: 'Demands can only be added to a draft run.' },
        { status: 400 }
      );
    }

    const { data: zone, error: zoneErr } = await supabase
      .from('zones')
      .select('id, capacity_kw')
      .eq('id', run.zone_id)
      .single();

    if (zoneErr || !zone) {
      return NextResponse.json({ error: 'Zone not found.' }, { status: 404 });
    }

    if (kw > zone.capacity_kw) {
      return NextResponse.json(
        {
          error: `Demand (${kw} kW) exceeds zone capacity (${zone.capacity_kw} kW) and can never run.`,
        },
        { status: 400 }
      );
    }

    const { data: existingDemands } = await supabase
      .from('demands')
      .select('id, consumer_id, arrival_order')
      .eq('run_id', run_id);

    if (existingDemands?.some((d) => d.consumer_id === consumer_id)) {
      return NextResponse.json(
        { error: 'Each consumer can only have one demand per run.' },
        { status: 400 }
      );
    }

    const nextOrder =
      (existingDemands?.reduce((max, d) => Math.max(max, d.arrival_order), 0) ??
        0) + 1;

    const { data: created, error: insertErr } = await supabase
      .from('demands')
      .insert({
        run_id,
        consumer_id,
        kw_needed: kw,
        minutes_needed: mins,
        urgent: Boolean(urgent),
        arrival_order: nextOrder,
        status: 'waiting',
        minutes_received: 0,
        total_waited_min: 0,
        finished_at_min: null,
      })
      .select()
      .single();

    if (insertErr) {
      return NextResponse.json({ error: insertErr.message }, { status: 400 });
    }

    return NextResponse.json({ demand: created }, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Invalid request';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
