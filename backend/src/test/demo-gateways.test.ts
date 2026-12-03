import assert from 'node:assert/strict';
import test from 'node:test';

import { createDemoGatewayCheck } from '../demo-gateways.js';

type Call = { readonly args: readonly string[]; readonly timeoutMs: number };

const DAY_MS = 24 * 60 * 60 * 1000;

function createFake(initial: Record<string, string>) {
  const states = new Map<string, string>(Object.entries(initial));
  const calls: Call[] = [];
  const control = { failing: false };

  const run = async (
    args: readonly string[],
    timeoutMs: number,
  ): Promise<{ ok: boolean; stdout: string }> => {
    calls.push({ args: [...args], timeoutMs });
    await Promise.resolve();
    if (control.failing) return { ok: false, stdout: 'SECRET-CLI-OUTPUT' };
    const id = args[args.length - 1] ?? '';
    if (args[0] === 'inspect') {
      return { ok: true, stdout: `${states.get(id) ?? 'missing'}\n` };
    }
    if (args[0] === 'start') {
      states.set(id, 'running');
      return { ok: true, stdout: id };
    }
    return { ok: false, stdout: '' };
  };

  const count = (verb: string): number => calls.filter((c) => c.args[0] === verb).length;

  return { run, calls, states, control, count };
}

test('checks at startup and again after 24h, restarting an exited gateway', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 0 });
  t.after(() => t.mock.timers.reset());

  const fake = createFake({ gw1: 'running' });
  const check = createDemoGatewayCheck(['gw1'], fake.run);

  await check();
  assert.equal(fake.count('inspect'), 1);
  assert.equal(fake.count('start'), 0);

  t.mock.timers.tick(DAY_MS);
  fake.states.set('gw1', 'exited');

  await check();
  assert.equal(fake.count('inspect'), 2);
  assert.equal(fake.count('start'), 1);
  assert.equal(fake.states.get('gw1'), 'running');
  assert.ok(fake.calls.every((c) => c.timeoutMs <= 6_000));
});

test('rejects states other than running or exited', async () => {
  const fake = createFake({ gw1: 'paused' });
  const check = createDemoGatewayCheck(['gw1'], fake.run);
  await assert.rejects(check());
  assert.equal(fake.count('start'), 0);
});

test('simultaneous invocations share one set of docker calls', async () => {
  const fake = createFake({ gw1: 'running', gw2: 'running' });
  const check = createDemoGatewayCheck(['gw1', 'gw2'], fake.run);

  const first = check();
  const second = check();
  assert.equal(first, second);
  await Promise.all([first, second]);
  assert.equal(fake.count('inspect'), 2);

  await check();
  assert.equal(fake.count('inspect'), 4);
});

test('a failed check does not leak CLI output and allows a retry', async () => {
  const fake = createFake({ gw1: 'running' });
  const check = createDemoGatewayCheck(['gw1'], fake.run);

  fake.control.failing = true;
  await assert.rejects(check(), (error: unknown) => {
    assert.ok(error instanceof Error);
    assert.ok(!error.message.includes('SECRET-CLI-OUTPUT'));
    return true;
  });
  const callsAfterFailure = fake.calls.length;

  fake.control.failing = false;
  await check();
  assert.ok(fake.calls.length > callsAfterFailure);
});
