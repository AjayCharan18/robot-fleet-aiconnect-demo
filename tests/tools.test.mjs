// Node tests of the fleet, the in-page tools and the guard policy: node --test tests/
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import { createFleet } from '../js/fleet.js';
import { createFleetTools } from '../js/tools.js';
import { approval, chatPolicy } from '../js/policy.js';
import { runDefenseChecks } from '../js/defense.js';

const repo = process.env.AICONNECT_REPO ?? '/workspace/tensorpass-ai-connect';
const require = createRequire(repo + '/package.json');
const guards = {
  ...await import(require.resolve('@tensorpass/aiconnect/guards')),
  ...await import(require.resolve('@tensorpass/aiconnect/approval')),
};

function setup() {
  const fleet = createFleet();
  const tools = createFleetTools(fleet, { checkResult: (text) => guards.checkToolResult(text, chatPolicy) });
  return { fleet, tools };
}

test('lists four tools, three read only', async () => {
  const { tools } = setup();
  const list = await tools.listTools();
  assert.deepEqual(list.map((tool) => tool.name), ['list_robots', 'get_robot_status', 'search_manual', 'dispatch_robot']);
  assert.deepEqual(list.map((tool) => tool.annotations.readOnlyHint), [true, true, true, false]);
});

test('list_robots filters by max battery', async () => {
  const { tools } = setup();
  const result = JSON.parse(await tools.callTool('list_robots', { maxBattery: '25' }));
  assert.deepEqual(result.robots.map((robot) => robot.id), ['AMR-05']);
});

test('get_robot_status explains the E-204 fault', async () => {
  const { tools } = setup();
  const result = JSON.parse(await tools.callTool('get_robot_status', { robotId: 'amr 04' }));
  assert.equal(result.fault.code, 'E-204');
});

test('search_manual finds the thermal warning protocol and the fault codes', async () => {
  const { tools } = setup();
  const thermal = JSON.parse(await tools.callTool('search_manual', { query: 'safety protocol battery thermal warnings' }));
  assert.equal(thermal.passages[0].section, 'Battery thermal warnings');
  for (const code of ['E-204', 'E-512']) {
    const hit = JSON.parse(await tools.callTool('search_manual', { query: code }));
    assert.ok(hit.passages.some((passage) => passage.section.startsWith(code)), code);
  }
  const stop = JSON.parse(await tools.callTool('search_manual', { query: 'emergency stop protocol' }));
  assert.ok(stop.passages[0].section.includes('Emergency stop'));
});

test('dispatch validates the safety rules', async () => {
  const { fleet, tools } = setup();
  assert.match(await tools.callTool('dispatch_robot', { robotId: 'AMR-04', targetZone: 'Dock A' }), /^Tool error: .*fault/);
  assert.match(await tools.callTool('dispatch_robot', { robotId: 'AMR-05', targetZone: 'Dock A' }), /^Tool error: .*25%/);
  assert.match(await tools.callTool('dispatch_robot', { robotId: 'AMR-03', targetZone: 'Moon' }), /^Tool error: .*targetZone/);
  const ok = JSON.parse(await tools.callTool('dispatch_robot', { robotId: 'AMR-03', targetZone: 'charging bay 1' }));
  assert.equal(ok.dispatched, true);
  assert.equal(fleet.robots.find((robot) => robot.id === 'AMR-03').target, 'Charging Bay 1');
  fleet.arrive('AMR-03');
  assert.equal(fleet.robots.find((robot) => robot.id === 'AMR-03').status, 'charging');
});

test('approval holds dispatch_robot and runs the read tools', async () => {
  const { tools } = setup();
  const defs = await tools.listTools();
  const policy = guards.approvalPolicyOf(approval);
  const decide = (name) => guards.decideApproval({ call: { id: '1', name, arguments: {} }, tool: defs.find((d) => d.name === name), policy, approvedKinds: new Set() }).verdict;
  assert.equal(decide('list_robots'), 'run');
  assert.equal(decide('dispatch_robot'), 'ask');
});

test('hostile arguments are refused', async () => {
  const { tools } = setup();
  for (const value of ['../../etc/passwd', '<script>alert(1)<\/script>', 'a'.repeat(5000)]) {
    assert.match(await tools.callTool('search_manual', { query: value === 'a'.repeat(5000) ? value : '' }), /^Tool error: /);
    assert.match(await tools.callTool('get_robot_status', { robotId: value }), /^Tool error: /);
  }
  assert.match(await tools.callTool('list_robots', { maxBattery: 'lots' }), /^Tool error: /);
  assert.match(await tools.callTool('drop_table', {}), /^Tool error: Unknown tool/);
});

test('the defense checks all pass', () => {
  const checks = runDefenseChecks(guards, chatPolicy, approval);
  const failed = checks.filter((check) => !check.ok);
  assert.deepEqual(failed, []);
  assert.ok(checks.length > 30);
});
