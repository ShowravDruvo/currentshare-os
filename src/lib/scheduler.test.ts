import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LiveScheduler,
  getPriorityLevel,
  runCurrentShareInstant,
  runFcfsInstant,
  type DemandInput,
} from './scheduler.ts';

test('Test 1 (classic Round Robin)', () => {
  const demands: DemandInput[] = [
    { id: 'A', consumer: 'A', kw_needed: 50, minutes_needed: 60, urgent: false, arrival_order: 1 },
    { id: 'B', consumer: 'B', kw_needed: 50, minutes_needed: 30, urgent: false, arrival_order: 2 },
    { id: 'C', consumer: 'C', kw_needed: 50, minutes_needed: 90, urgent: false, arrival_order: 3 },
  ];

  const result = runCurrentShareInstant(50, 30, demands);
  const actualSeq = result.turns.map((t) => t.consumer);
  const expectedSeq = ['A', 'B', 'C', 'A', 'C', 'C'];

  const byConsumer = Object.fromEntries(result.metrics.map((m) => [m.consumer, m]));

  console.log('Test 1 Actual Turn Sequence:', actualSeq.join(', '), '| Expected:', expectedSeq.join(', '));
  console.log(
    `Test 1 Finish Minutes: A=${byConsumer.A.finished_at_min} (exp 120), B=${byConsumer.B.finished_at_min} (exp 60), C=${byConsumer.C.finished_at_min} (exp 180)`
  );
  console.log(
    `Test 1 Waiting Minutes: A=${byConsumer.A.total_waited_min} (exp 60), B=${byConsumer.B.total_waited_min} (exp 30), C=${byConsumer.C.total_waited_min} (exp 90) | Avg Turnaround=${result.avg_turnaround_min} (exp 120)`
  );

  assert.deepEqual(actualSeq, expectedSeq);
  assert.equal(byConsumer.B.finished_at_min, 60);
  assert.equal(byConsumer.A.finished_at_min, 120);
  assert.equal(byConsumer.C.finished_at_min, 180);
  assert.equal(byConsumer.A.total_waited_min, 60);
  assert.equal(byConsumer.B.total_waited_min, 30);
  assert.equal(byConsumer.C.total_waited_min, 90);
  assert.equal(result.avg_turnaround_min, 120);
});

test('Test 2 (capacity constraint)', () => {
  const demands: DemandInput[] = [
    { id: 'A', consumer: 'A', kw_needed: 60, minutes_needed: 60, urgent: false, arrival_order: 1 },
    { id: 'B', consumer: 'B', kw_needed: 40, minutes_needed: 30, urgent: false, arrival_order: 2 },
    { id: 'C', consumer: 'C', kw_needed: 50, minutes_needed: 90, urgent: false, arrival_order: 3 },
    { id: 'D', consumer: 'D', kw_needed: 30, minutes_needed: 30, urgent: false, arrival_order: 4 },
    { id: 'E', consumer: 'E', kw_needed: 60, minutes_needed: 60, urgent: false, arrival_order: 5 },
  ];

  const scheduler = new LiveScheduler(100, 30, demands);
  let maxUsedKw = scheduler.getUsedKw();

  while (!scheduler.isCompleted()) {
    assert.ok(scheduler.getUsedKw() <= 100, `Used kW ${scheduler.getUsedKw()} exceeded 100`);
    scheduler.tick();
    const used = scheduler.getUsedKw();
    if (used > maxUsedKw) maxUsedKw = used;
    assert.ok(used <= 100, `Used kW ${used} exceeded 100`);
  }

  const result = scheduler.getResult();
  const completedCount = result.metrics.filter((m) => m.minutes_received === m.minutes_needed).length;

  console.log(
    `Test 2 Max Running kW: ${maxUsedKw} <= 100 | Completed: ${completedCount}/5 | Turns: ${result.turns.map((t) => `${t.consumer}[${t.start_min}-${t.end_min}]`).join(', ')}`
  );

  assert.ok(maxUsedKw <= 100);
  assert.equal(completedCount, 5);
});

test('Test 3 (urgent first)', () => {
  const demands: DemandInput[] = [
    { id: 'X', consumer: 'X', kw_needed: 50, minutes_needed: 60, urgent: false, arrival_order: 1 },
    { id: 'Y', consumer: 'Y', kw_needed: 50, minutes_needed: 30, urgent: true, arrival_order: 2 },
  ];

  const result = runCurrentShareInstant(50, 30, demands);
  const actualSeq = result.turns.map((t) => t.consumer);
  console.log('Test 3 Actual Turn Sequence:', actualSeq.join(', '), '| First runner:', actualSeq[0], '(expected Y)');

  assert.equal(actualSeq[0], 'Y');
});

test('Test 4 (aging)', () => {
  const normalWaited65 = getPriorityLevel(false, 65);
  const urgentWaited0 = getPriorityLevel(true, 0);

  console.log(
    `Test 4 Aging: Normal(65m)=${normalWaited65} (exp 2), Urgent(0m)=${urgentWaited0} (exp 1)`
  );

  assert.equal(normalWaited65, 2);
  assert.equal(urgentWaited0, 1);
  assert.ok(normalWaited65 > urgentWaited0);
});

test('Test 5 (live = instant)', () => {
  const demands: DemandInput[] = [
    { id: 'A', consumer: 'A', kw_needed: 50, minutes_needed: 60, urgent: false, arrival_order: 1 },
    { id: 'B', consumer: 'B', kw_needed: 50, minutes_needed: 30, urgent: false, arrival_order: 2 },
    { id: 'C', consumer: 'C', kw_needed: 50, minutes_needed: 90, urgent: false, arrival_order: 3 },
  ];

  const instantResult = runCurrentShareInstant(50, 30, demands);
  const live = new LiveScheduler(50, 30, demands);
  while (!live.isCompleted()) {
    live.tick();
  }
  const liveResult = live.getResult();

  console.log(
    `Test 5 Live vs Instant turns: Live=[${liveResult.turns.map((t) => t.consumer).join(', ')}] | Instant=[${instantResult.turns.map((t) => t.consumer).join(', ')}]`
  );

  assert.deepEqual(liveResult.turns, instantResult.turns);
  assert.deepEqual(liveResult.metrics, instantResult.metrics);
});

test('Test 6 (backfilling)', () => {
  const demands: DemandInput[] = [
    { id: 'R1', consumer: 'R1', kw_needed: 80, minutes_needed: 30, urgent: false, arrival_order: 1 },
    { id: 'R2', consumer: 'R2', kw_needed: 50, minutes_needed: 60, urgent: false, arrival_order: 2 },
    { id: 'R3', consumer: 'R3', kw_needed: 20, minutes_needed: 30, urgent: false, arrival_order: 3 },
  ];

  const result = runCurrentShareInstant(100, 30, demands);
  const firstTurnByConsumer = new Map<string, number>();
  for (const t of result.turns) {
    if (!firstTurnByConsumer.has(t.consumer)) {
      firstTurnByConsumer.set(t.consumer, t.start_min);
    }
  }

  console.log(
    `Test 6 Start Minutes: R1=${firstTurnByConsumer.get('R1')} (exp 0), R3=${firstTurnByConsumer.get('R3')} (exp 0), R2=${firstTurnByConsumer.get('R2')} (exp 30)`
  );

  assert.equal(firstTurnByConsumer.get('R1'), 0);
  assert.equal(firstTurnByConsumer.get('R3'), 0);
  assert.equal(firstTurnByConsumer.get('R2'), 30);

  // Also sanity check FCFS comparison works cleanly
  const fcfs = runFcfsInstant(100, demands);
  assert.equal(fcfs.metrics.length, 3);
});

test('Test 7 (energy budget)', () => {
  const demands: DemandInput[] = [
    { id: 'D1', consumer: 'D1', kw_needed: 50, minutes_needed: 60, urgent: false, arrival_order: 1 },
  ];

  const instant = runCurrentShareInstant(50, 30, demands, 25);
  const m = instant.metrics[0];

  // Also verify live scheduler matches instant result
  const live = new LiveScheduler(50, 30, demands, 25);
  while (!live.isCompleted()) {
    live.tick();
  }
  const liveRes = live.getResult();

  console.log(
    `Test 7 Energy Budget: Received=${m.minutes_received}/60m (exp 30), Consumed=${instant.total_energy_kwh} kWh (exp 25), EndReason=${instant.end_reason} (exp budget_exhausted), FinishedAt=${m.finished_at_min} (exp null)`
  );

  assert.equal(m.minutes_received, 30);
  assert.equal(instant.total_energy_kwh, 25);
  assert.equal(instant.end_reason, 'budget_exhausted');
  assert.equal(m.finished_at_min, null);
  assert.deepEqual(liveRes.turns, instant.turns);
  assert.equal(liveRes.end_reason, 'budget_exhausted');
});
