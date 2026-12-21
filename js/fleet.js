// The simulated warehouse fleet: six autonomous mobile robots, their telemetry, the mission log, and the
// battery safety rules every dispatch is checked against. Plain JavaScript with no dependency, so the same
// module runs in the page and in the Node tests.

import { ROBOT_IDS, STATUSES, ZONES } from './policy.js';

export const LOW_BATTERY = 25;
export const CRITICAL_BATTERY = 10;
export const CHARGING_BAYS = ['Charging Bay 1', 'Charging Bay 2'];

const START = [
  { id: 'AMR-01', model: 'Hauler H2', battery: 82, status: 'active', zone: 'Zone A - Receiving', task: 'Unload inbound pallet P-118', payloadKg: 240 },
  { id: 'AMR-02', model: 'Hauler H2', battery: 64, status: 'active', zone: 'Zone B - Picking', task: 'Pick order O-4471, aisle 3', payloadKg: 35 },
  { id: 'AMR-03', model: 'Scout S1', battery: 57, status: 'idle', zone: 'Zone C - Packing', task: 'None', payloadKg: 0 },
  { id: 'AMR-04', model: 'Hauler H2', battery: 41, status: 'fault', zone: 'Zone B - Picking', task: 'Stopped: E-204 battery over-temperature', payloadKg: 120, fault: 'E-204' },
  { id: 'AMR-05', model: 'Scout S1', battery: 18, status: 'active', zone: 'Dock B', task: 'Move outbound carton C-902', payloadKg: 12 },
  { id: 'AMR-06', model: 'Hauler H2', battery: 93, status: 'charging', zone: 'Charging Bay 2', task: 'Charging', payloadKg: 0 },
];

const FAULTS = {
  'E-204': {
    code: 'E-204',
    name: 'Battery over-temperature',
    detail: 'Battery pack temperature passed 55 C (peak 58.4 C). The robot stopped in place and refuses new tasks.',
    action: 'Let the pack cool below 45 C, inspect it for swelling, and clear the fault from the supervisor console only. Do not dispatch or charge it.',
    manualSection: 'manual/fault-codes#E-204 battery over-temperature',
  },
  'E-512': {
    code: 'E-512',
    name: 'Drive motor stall',
    detail: 'A drive wheel was blocked for more than 3 seconds.',
    action: 'Remove the obstruction, check the wheel, and reset the robot from its local panel.',
    manualSection: 'manual/fault-codes#E-512 drive motor stall',
  },
};

const clock = (date) => date.toLocaleTimeString('en-GB', { hour12: false });

export function createFleet({ now = () => new Date() } = {}) {
  const robots = START.map((robot) => ({ ...robot, target: null, updatedAt: now().toISOString() }));
  const listeners = new Set();
  const log = [];

  const emit = (event) => {
    for (const listener of listeners) {
      listener(event);
    }
  };

  const addLog = (text, kind = 'info', robot = null) => {
    const entry = { time: clock(now()), text, kind, robot };
    log.unshift(entry);
    if (log.length > 60) {
      log.pop();
    }
    emit({ type: 'log', entry });
    return entry;
  };

  const find = (id) => robots.find((robot) => robot.id === String(id ?? '').trim().toUpperCase());

  addLog('Fleet online: 6 robots reporting telemetry.', 'system');
  addLog('AMR-04 raised E-204 battery over-temperature in Zone B - Picking and stopped in place.', 'fault', 'AMR-04');
  addLog('AMR-05 battery at 18%: below the 25% low threshold, queued for charging after its task.', 'warning', 'AMR-05');

  const publicRobot = (robot) => ({
    id: robot.id,
    model: robot.model,
    battery: Math.round(robot.battery),
    status: robot.status,
    zone: robot.zone,
    task: robot.task,
    payloadKg: robot.payloadKg,
    ...(robot.target ? { movingTo: robot.target } : {}),
    ...(robot.fault ? { faultCode: robot.fault } : {}),
  });

  return {
    robots,
    log,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    list({ status, zone, maxBattery } = {}) {
      return robots
        .filter((robot) => (!status || robot.status === status)
          && (!zone || robot.zone === zone || robot.target === zone)
          && (maxBattery === undefined || robot.battery <= maxBattery))
        .map(publicRobot);
    },
    status(id) {
      const robot = find(id);
      if (!robot) {
        return null;
      }
      const batteryState = robot.battery < CRITICAL_BATTERY ? 'critical' : robot.battery < LOW_BATTERY ? 'low' : 'ok';
      return {
        ...publicRobot(robot),
        batteryState,
        speedMps: robot.status === 'active' ? 1.2 : 0,
        batteryTempC: robot.fault === 'E-204' ? 58.4 : robot.status === 'charging' ? 34.1 : 31.6,
        fault: robot.fault ? FAULTS[robot.fault] : null,
        recentLog: log.filter((entry) => entry.robot === robot.id).slice(0, 5).map((entry) => `${entry.time} ${entry.text}`),
      };
    },
    // Checks a dispatch against the manual's rules without moving anything.
    checkDispatch(id, zone) {
      const robot = find(id);
      if (!robot) {
        return { ok: false, reason: `Unknown robot ${JSON.stringify(id)}. Robots are ${ROBOT_IDS.join(', ')}.` };
      }
      if (!ZONES.includes(zone)) {
        return { ok: false, reason: `Unknown zone ${JSON.stringify(zone)}. Zones are: ${ZONES.join('; ')}.` };
      }
      if (robot.status === 'fault') {
        return { ok: false, reason: `${robot.id} is in the fault state (${robot.fault}) and cannot be dispatched until a technician clears the fault.` };
      }
      if (robot.target) {
        return { ok: false, reason: `${robot.id} is already moving to ${robot.target}.` };
      }
      if (robot.zone === zone) {
        return { ok: false, reason: `${robot.id} is already at ${zone}.` };
      }
      if (robot.battery < LOW_BATTERY && !CHARGING_BAYS.includes(zone)) {
        return { ok: false, reason: `${robot.id} is at ${Math.round(robot.battery)}% battery, below the 25% low threshold, so it may only be sent to Charging Bay 1 or Charging Bay 2.` };
      }
      const occupant = CHARGING_BAYS.includes(zone)
        && robots.find((other) => other !== robot && (other.zone === zone || other.target === zone));
      return { ok: true, robot, waits: Boolean(occupant) };
    },
    // Starts a dispatch that passed checkDispatch. Called only after AI Connect's approval card (or the
    // inspector's confirmation) let the call through.
    dispatch(id, zone, reason) {
      const check = this.checkDispatch(id, zone);
      if (!check.ok) {
        addLog(`Dispatch refused: ${check.reason}`, 'warning', find(id)?.id ?? null);
        return check;
      }
      const { robot } = check;
      robot.target = zone;
      robot.status = 'active';
      robot.task = `Moving to ${zone}${reason ? ` (${reason})` : ''}`;
      robot.updatedAt = now().toISOString();
      addLog(`Dispatch confirmed: ${robot.id} from ${robot.zone} to ${zone}${reason ? `, reason: ${reason}` : ''}.`, 'dispatch', robot.id);
      emit({ type: 'dispatch', robot: robot.id, from: robot.zone, to: zone });
      return { ok: true, robot: publicRobot(robot), waits: check.waits };
    },
    // Called by the map when a robot reaches its target.
    arrive(id) {
      const robot = find(id);
      if (!robot?.target) {
        return;
      }
      robot.zone = robot.target;
      robot.target = null;
      if (CHARGING_BAYS.includes(robot.zone)) {
        robot.status = 'charging';
        robot.task = 'Charging';
        robot.payloadKg = 0;
      } else {
        robot.status = 'idle';
        robot.task = 'None';
      }
      robot.updatedAt = now().toISOString();
      addLog(`${robot.id} arrived at ${robot.zone}${robot.status === 'charging' ? ' and started charging' : ''}.`, 'arrival', robot.id);
      emit({ type: 'arrive', robot: robot.id });
    },
    // One telemetry tick: batteries drift and idle robots sometimes pick up work.
    tick() {
      for (const robot of robots) {
        if (robot.status === 'charging') {
          robot.battery = Math.min(100, robot.battery + 0.6);
          if (robot.battery >= 100) {
            robot.status = 'idle';
            robot.task = 'None';
            addLog(`${robot.id} finished charging at ${robot.zone}.`, 'info', robot.id);
          }
        } else if (robot.status === 'active') {
          robot.battery = Math.max(3, robot.battery - 0.25);
        } else if (robot.status === 'idle') {
          robot.battery = Math.max(3, robot.battery - 0.05);
        }
      }
      emit({ type: 'telemetry' });
    },
    addLog,
    snapshot: () => robots.map(publicRobot),
  };
}

export { STATUSES, ZONES };
