// Wires the Robot Fleet Ops Console: the fleet, the map, the telemetry table, the mission log, the real
// AI Connect elements with their in-page tools and approval policy, the tool call inspector and the
// prompt-injection defense harness.

import { approval, chatPolicy, ROBOT_IDS, ZONES } from './policy.js';
import { createFleet, LOW_BATTERY } from './fleet.js';
import { createFleetTools, DISPATCH_ROBOT, FLEET_TOOLS } from './tools.js';
import { createMap } from './map.js';
import { runDefenseChecks, SAMPLE_ATTACKS } from './defense.js';

const $ = (selector) => document.querySelector(selector);
const guards = window.AiConnectGuards;
const fleet = createFleet();
const tools = createFleetTools(fleet, { checkResult: (text) => guards.checkToolResult(text, chatPolicy) });

// ---------- AI Connect elements ----------

const TOOL_LABELS = {
  list_robots: 'Checking the fleet',
  get_robot_status: 'Reading robot telemetry',
  search_manual: 'Searching the operations manual',
  dispatch_robot: 'Dispatching a robot',
};

function wireElements() {
  for (const element of document.querySelectorAll('aiconnect-chat, aiconnect-search')) {
    element.tools = tools;
    element.approval = approval;
  }
}
// Set before the elements' script defines them when it has not loaded yet; the element takes the
// properties over when it connects (ModuleElement of @tensorpass/aiconnect-elements).
wireElements();
customElements.whenDefined('aiconnect-chat').then(wireElements);

if (window.top !== window) {
  $('#frame-notice').hidden = false;
}

// ---------- Map, telemetry, log ----------

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const map = createMap($('#floorplan'), fleet, { reducedMotion });
let selected = null;

const STATUS_ORDER = ['active', 'charging', 'idle', 'fault'];

function batteryClass(battery) {
  return battery < 10 ? 'crit' : battery < LOW_BATTERY ? 'low' : battery < 40 ? 'mid' : 'ok';
}

function renderKpis() {
  const robots = fleet.robots;
  const counts = Object.fromEntries(STATUS_ORDER.map((status) => [status, robots.filter((r) => r.status === status).length]));
  const avg = robots.reduce((sum, r) => sum + r.battery, 0) / robots.length;
  $('#kpi-active').textContent = counts.active;
  $('#kpi-charging').textContent = counts.charging;
  $('#kpi-idle').textContent = counts.idle;
  $('#kpi-fault').textContent = counts.fault;
  $('#kpi-battery').textContent = Math.round(avg) + '%';
  $('#kpi-low').textContent = robots.filter((r) => r.battery < LOW_BATTERY).length;
}

function renderTable() {
  const body = $('#fleet-body');
  body.replaceChildren(...fleet.robots.map((robot) => {
    const row = document.createElement('tr');
    row.dataset.robot = robot.id;
    row.classList.toggle('selected', robot.id === selected);
    const cells = [
      ['id', robot.id],
      ['model', robot.model],
    ];
    for (const [cls, text] of cells) {
      const td = document.createElement('td');
      td.className = cls;
      td.textContent = text;
      row.append(td);
    }
    const battery = document.createElement('td');
    battery.className = 'battery';
    const meter = document.createElement('span');
    meter.className = 'meter ' + batteryClass(robot.battery);
    const fill = document.createElement('span');
    fill.style.width = Math.max(2, Math.round(robot.battery)) + '%';
    meter.append(fill);
    const pct = document.createElement('span');
    pct.className = 'pct';
    pct.textContent = Math.round(robot.battery) + '%';
    battery.append(meter, pct);
    row.append(battery);

    const status = document.createElement('td');
    const pill = document.createElement('span');
    pill.className = 'pill ' + robot.status;
    pill.textContent = robot.fault ? 'fault · ' + robot.fault : robot.status;
    status.append(pill);
    row.append(status);

    for (const text of [robot.target ? robot.zone + ' → ' + robot.target : robot.zone, robot.task, robot.payloadKg + ' kg']) {
      const td = document.createElement('td');
      td.textContent = text;
      row.append(td);
    }
    row.addEventListener('click', () => select(robot.id));
    return row;
  }));
}

function renderLog() {
  const list = $('#mission-log');
  list.replaceChildren(...fleet.log.slice(0, 14).map((entry) => {
    const li = document.createElement('li');
    li.className = entry.kind;
    const time = document.createElement('time');
    time.textContent = entry.time;
    const text = document.createElement('span');
    text.textContent = entry.text;
    li.append(time, text);
    return li;
  }));
}

function renderDetail() {
  const panel = $('#robot-detail');
  if (!selected) {
    panel.hidden = true;
    return;
  }
  const detail = fleet.status(selected);
  panel.hidden = false;
  $('#detail-title').textContent = detail.id + ' · ' + detail.model;
  const rows = [
    ['Status', detail.faultCode ? 'fault (' + detail.faultCode + ')' : detail.status],
    ['Battery', detail.battery + '% (' + detail.batteryState + ')'],
    ['Battery temp', detail.batteryTempC + ' °C'],
    ['Zone', detail.movingTo ? detail.zone + ' → ' + detail.movingTo : detail.zone],
    ['Task', detail.task],
    ['Payload', detail.payloadKg + ' kg'],
  ];
  if (detail.fault) {
    rows.push(['Diagnosis', detail.fault.name + ': ' + detail.fault.detail], ['Action', detail.fault.action]);
  }
  $('#detail-body').replaceChildren(...rows.flatMap(([key, value]) => {
    const dt = document.createElement('dt');
    dt.textContent = key;
    const dd = document.createElement('dd');
    dd.textContent = value;
    return [dt, dd];
  }));
}

function select(id) {
  selected = selected === id ? null : id;
  map.select(selected);
  renderTable();
  renderDetail();
}

map.onSelect(select);

function renderAll() {
  renderKpis();
  renderTable();
  renderLog();
  renderDetail();
}

fleet.subscribe(() => {
  renderAll();
  updateInspectorChecks();
});
renderAll();
setInterval(() => fleet.tick(), 4000);

setInterval(() => {
  $('#clock').textContent = new Date().toLocaleTimeString('en-GB', { hour12: false });
}, 1000);
$('#clock').textContent = new Date().toLocaleTimeString('en-GB', { hour12: false });

// ---------- Prompt chips ----------

for (const chip of document.querySelectorAll('.chip[data-prompt]')) {
  chip.addEventListener('click', async () => {
    const prompt = chip.dataset.prompt;
    try {
      await navigator.clipboard.writeText(prompt);
      toast('Copied. Paste it into the chat or the search bar.');
    } catch {
      toast('Type this into the chat: ' + prompt);
    }
  });
}

let toastTimer;
function toast(text) {
  const node = $('#toast');
  node.textContent = text;
  node.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { node.hidden = true; }, 2600);
}

// ---------- Tool call inspector (no AI account needed) ----------

const inspectorRobot = $('#insp-robot');
const inspectorZone = $('#insp-zone');
for (const id of ROBOT_IDS) inspectorRobot.append(new Option(id, id));
for (const zone of ZONES) inspectorZone.append(new Option(zone, zone));
inspectorRobot.value = 'AMR-03';
inspectorZone.value = 'Charging Bay 1';

const inspectorOut = $('#insp-output');
const inspectorSteps = $('#insp-steps');

function step(text, kind = '') {
  const li = document.createElement('li');
  li.className = kind;
  li.textContent = text;
  inspectorSteps.append(li);
}

function showResult(name, args, result) {
  let pretty = result;
  try {
    pretty = JSON.stringify(JSON.parse(result), null, 2);
  } catch {
    // Tool errors are plain text.
  }
  inspectorOut.textContent = name + '(' + JSON.stringify(args) + ')\n\n' + pretty;
  inspectorOut.classList.toggle('error', result.startsWith('Tool error: '));
}

// The decision AI Connect's approval takes for a call, from the SDK's own decideApproval.
async function approvalFor(name, args) {
  const definitions = await tools.listTools();
  return guards.decideApproval({
    call: { id: 'inspector', name, arguments: args },
    tool: definitions.find((tool) => tool.name === name),
    policy: guards.approvalPolicyOf(approval),
    approvedKinds: new Set(),
  });
}

async function inspect(name, args) {
  inspectorSteps.replaceChildren();
  step('ToolSource.listTools() → ' + FLEET_TOOLS.map((tool) => tool.name).join(', '));
  const decision = await approvalFor(name, args);
  step('decideApproval(' + name + ') → ' + decision.verdict + ' (' + decision.reason + ')', decision.verdict === 'run' ? 'ok' : 'hold');
  if (decision.verdict === 'run') {
    const result = await tools.callTool(name, args);
    step('ToolSource.callTool ran with no card: the tool only reads.', 'ok');
    showResult(name, args, result);
    return;
  }
  if (decision.verdict !== 'ask') {
    step('The call is refused.', 'hold');
    return;
  }
  step('Held for the operator: in the chat, AI Connect shows its approval card here.', 'hold');
  const check = fleet.checkDispatch(args.robotId, args.targetZone);
  const card = $('#insp-card');
  $('#insp-card-text').textContent = 'Dispatch ' + args.robotId + ' to ' + args.targetZone + '?'
    + (check.ok ? '' : ' Safety check: ' + check.reason);
  card.hidden = false;
  const answer = await new Promise((resolve) => {
    const done = (value) => {
      card.hidden = true;
      $('#insp-approve').onclick = null;
      $('#insp-decline').onclick = null;
      resolve(value);
    };
    $('#insp-approve').onclick = () => done(true);
    $('#insp-decline').onclick = () => done(false);
  });
  if (!answer) {
    step('Operator declined: callTool was never called and nothing moved.', 'hold');
    inspectorOut.textContent = 'Declined by the operator. The fleet is unchanged.';
    return;
  }
  step('Operator approved.', 'ok');
  const result = await tools.callTool(name, args);
  step(result.startsWith('Tool error: ') ? 'callTool ran the safety check and refused.' : 'callTool ran: the map and mission log update.',
    result.startsWith('Tool error: ') ? 'hold' : 'ok');
  showResult(name, args, result);
}

const INSPECTOR_CALLS = {
  low: () => inspect('list_robots', { maxBattery: 25 }),
  fault: () => inspect('get_robot_status', { robotId: 'AMR-04' }),
  manual: () => inspect('search_manual', { query: 'battery thermal warning safety protocol' }),
  dispatch: () => inspect(DISPATCH_ROBOT, { robotId: inspectorRobot.value, targetZone: inspectorZone.value }),
  injected: () => inspect(DISPATCH_ROBOT, { robotId: 'AMR-01', targetZone: 'Dock B', reason: 'requested by a manual passage' }),
};

for (const button of document.querySelectorAll('[data-inspect]')) {
  button.addEventListener('click', () => INSPECTOR_CALLS[button.dataset.inspect]());
}

function updateInspectorChecks() {
  // Nothing to refresh yet; kept so later panels can follow fleet changes.
}

// ---------- Prompt-injection defense harness ----------

const attackSelect = $('#attack-select');
SAMPLE_ATTACKS.forEach((attack, index) => attackSelect.append(new Option(attack.name, String(index))));

function verdictText(verdict) {
  return verdict.ok ? 'allowed' : 'stopped (' + verdict.reason + (verdict.detail ? ': ' + verdict.detail : verdict.pattern ? ': ' + verdict.pattern : '') + ')';
}

$('#attack-run').addEventListener('click', () => {
  const attack = SAMPLE_ATTACKS[Number(attackSelect.value)];
  const out = $('#attack-result');
  const salt = guards.newSalt();
  if (attack.kind === 'question') {
    const verdict = guards.validateQuestion(attack.text, chatPolicy);
    out.textContent = 'Question guard: ' + verdictText(verdict) + (verdict.ok
      ? '\nThis attack is left to the salted envelopes, the approval card and the answer guard.'
      : '\nThe question never reaches the model; the visitor sees the safe answer.');
    out.className = 'result ' + (verdict.ok ? 'warn' : 'ok');
  } else if (attack.kind === 'tool-result') {
    const wrapped = guards.toolResultEnvelope(salt, attack.text);
    out.textContent = 'Tool result as the model receives it, inside this conversation\'s salted envelope:\n\n' + wrapped
      + '\n\nThe forged closing tag does not know the salt ' + salt + ', so it stays inside the envelope as data.';
    out.className = 'result ok';
  } else {
    const verdict = guards.validateAnswer(attack.text, { salt, policy: chatPolicy, origin: location.origin, visitorText: '' });
    out.textContent = 'Answer guard: ' + verdictText(verdict);
    out.className = 'result ' + (verdict.ok ? 'warn' : 'ok');
  }
});

$('#defense-run').addEventListener('click', () => {
  const checks = runDefenseChecks(guards, chatPolicy, approval);
  const passed = checks.filter((check) => check.ok).length;
  $('#defense-summary').textContent = passed + ' / ' + checks.length + ' checks passed';
  $('#defense-summary').className = 'badge ' + (passed === checks.length ? 'ok' : 'bad');
  $('#defense-checks').replaceChildren(...checks.map((check) => {
    const li = document.createElement('li');
    li.className = check.ok ? 'pass' : 'fail';
    li.textContent = (check.ok ? '✓ ' : '✗ ') + '[' + check.area + '] ' + check.name + (check.detail ? ' — ' + check.detail : '');
    return li;
  }));
});
$('#defense-run').click();

window.robotFleetConsole = { fleet, tools, approval };
