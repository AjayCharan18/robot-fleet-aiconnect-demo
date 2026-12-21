// The console's in-page tools, as the AI Connect ToolSource the `tools` property of <aiconnect-chat> and
// <aiconnect-search> takes: an object with listTools() and callTool(name, args). The three reading tools carry
// readOnlyHint, so AI Connect's approval runs them with no card; dispatch_robot carries none and is held by
// the `ask` rule of the approval policy. Every input is bounded in its schema, every argument is validated
// again here, and every result is built from named public fields and checked with checkToolResult.

import { ROBOT_IDS, STATUSES, ZONES } from './policy.js';
import { buildIndex, searchIndex } from './siteIndex.mjs';
import { MANUAL_PAGES } from './manual.js';

export const LIST_ROBOTS = 'list_robots';
export const GET_ROBOT_STATUS = 'get_robot_status';
export const SEARCH_MANUAL = 'search_manual';
export const DISPATCH_ROBOT = 'dispatch_robot';

const manualIndex = buildIndex(MANUAL_PAGES);
const MAX_PASSAGE = 700;

export const FLEET_TOOLS = [
  {
    name: LIST_ROBOTS,
    title: 'List robots',
    description: 'List the warehouse robots with battery, status, zone, task and payload. Filter by status, zone or maximum battery percentage. With no arguments it lists every robot.',
    inputSchema: {
      type: 'object',
      properties: {
        status: { type: 'string', enum: STATUSES, description: 'Only robots in this status.' },
        zone: { type: 'string', enum: ZONES, description: 'Only robots in (or moving to) this zone.' },
        maxBattery: { type: 'number', minimum: 0, maximum: 100, description: 'Only robots at or below this battery percentage, such as 25.' },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: GET_ROBOT_STATUS,
    title: 'Robot status',
    description: 'Detailed telemetry and fault diagnostics for one robot, including its fault code, its meaning and the recent mission log lines.',
    inputSchema: {
      type: 'object',
      properties: {
        robotId: { type: 'string', enum: ROBOT_IDS, description: 'The robot, such as AMR-04.' },
      },
      required: ['robotId'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: SEARCH_MANUAL,
    title: 'Search the manual',
    description: 'Search the warehouse robotics operations and safety manual: battery thresholds, battery thermal warnings, fault codes E-204 and E-512, dock dispatch rules, human confirmation and the emergency stop protocol. Returns the best passages with their section.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', minLength: 1, maxLength: 200, description: 'Words to look for, such as "battery thermal warning".' },
        limit: { type: 'integer', minimum: 1, maximum: 4, description: 'How many passages to return, 3 by default.' },
      },
      required: ['query'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: DISPATCH_ROBOT,
    title: 'Dispatch robot',
    description: 'Send one robot to a target zone, dock or charging bay. This changes the fleet: the operator must confirm it in the page before the robot moves. Refused for a robot in the fault state, and for a robot below 25% battery unless the target is a charging bay.',
    inputSchema: {
      type: 'object',
      properties: {
        robotId: { type: 'string', enum: ROBOT_IDS, description: 'The robot to move.' },
        targetZone: { type: 'string', enum: ZONES, description: 'Where to send it.' },
        reason: { type: 'string', maxLength: 160, description: 'Short reason for the mission log.' },
      },
      required: ['robotId', 'targetZone'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
  },
];

const toolError = (message) => `Tool error: ${message}`;

// A number the model may have written as text, such as "25".
function readNumber(value, name, { min, max, integer = false }) {
  if (value === undefined || value === null || value === '') {
    return { value: undefined };
  }
  const number = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof number !== 'number' || !Number.isFinite(number) || number < min || number > max || (integer && !Number.isInteger(number))) {
    return { error: `${name} must be a ${integer ? 'whole ' : ''}number from ${min} to ${max}. It was ${JSON.stringify(value)}.` };
  }
  return { value: number };
}

function readEnum(value, name, allowed) {
  if (value === undefined || value === null || value === '') {
    return { value: undefined };
  }
  if (typeof value !== 'string') {
    return { error: `${name} must be one of: ${allowed.join('; ')}.` };
  }
  const wanted = value.trim().toLowerCase();
  const match = allowed.find((item) => item.toLowerCase() === wanted)
    // "charging bay 1", "zone b" or "dock a" written loosely
    ?? allowed.find((item) => item.toLowerCase().replace(/[^a-z0-9]/g, '') === wanted.replace(/[^a-z0-9]/g, ''));
  return match ? { value: match } : { error: `${name} must be one of: ${allowed.join('; ')}. It was ${JSON.stringify(value)}.` };
}

function readRobotId(value) {
  if (typeof value !== 'string' || value.trim() === '') {
    return { error: `robotId is required and must be one of: ${ROBOT_IDS.join(', ')}.` };
  }
  const compact = value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  const match = ROBOT_IDS.find((id) => id.replace('-', '') === compact || id.replace('-', '0') === compact);
  return match ? { value: match } : { error: `Unknown robot ${JSON.stringify(value)}. Robots are ${ROBOT_IDS.join(', ')}.` };
}

export function createFleetTools(fleet, { checkResult } = {}) {
  const guard = (text) => (checkResult && !checkResult(text).ok ? toolError('This result is not available.') : text);

  return {
    async listTools() {
      return FLEET_TOOLS;
    },
    async callTool(name, args = {}) {
      const input = args && typeof args === 'object' && !Array.isArray(args) ? args : {};
      switch (name) {
        case LIST_ROBOTS: {
          const status = readEnum(input.status, 'status', STATUSES);
          const zone = readEnum(input.zone, 'zone', ZONES);
          const maxBattery = readNumber(input.maxBattery, 'maxBattery', { min: 0, max: 100 });
          const problem = status.error ?? zone.error ?? maxBattery.error;
          if (problem) {
            return toolError(problem);
          }
          const robots = fleet.list({ status: status.value, zone: zone.value, maxBattery: maxBattery.value });
          return guard(JSON.stringify({ count: robots.length, robots }));
        }
        case GET_ROBOT_STATUS: {
          const id = readRobotId(input.robotId);
          if (id.error) {
            return toolError(id.error);
          }
          return guard(JSON.stringify(fleet.status(id.value)));
        }
        case SEARCH_MANUAL: {
          if (typeof input.query !== 'string' || input.query.trim() === '') {
            return toolError('query is required and must be text, such as "E-204".');
          }
          if (input.query.length > 200) {
            return toolError('query must be at most 200 characters.');
          }
          const limit = readNumber(input.limit, 'limit', { min: 1, max: 4, integer: true });
          if (limit.error) {
            return toolError(limit.error);
          }
          const hits = searchIndex(manualIndex, input.query, limit.value ?? 3).map((hit) => ({
            section: hit.heading,
            manual: hit.title,
            url: hit.url,
            text: hit.text.length > MAX_PASSAGE ? `${hit.text.slice(0, MAX_PASSAGE)}...` : hit.text,
          }));
          return guard(JSON.stringify({ query: input.query, passages: hits }));
        }
        case DISPATCH_ROBOT: {
          const id = readRobotId(input.robotId);
          if (id.error) {
            return toolError(id.error);
          }
          const zone = readEnum(input.targetZone, 'targetZone', ZONES);
          if (zone.error) {
            return toolError(zone.error);
          }
          if (!zone.value) {
            return toolError(`targetZone is required and must be one of: ${ZONES.join('; ')}.`);
          }
          if (input.reason !== undefined && input.reason !== null && typeof input.reason !== 'string') {
            return toolError('reason must be text.');
          }
          const reason = typeof input.reason === 'string' ? input.reason.trim().slice(0, 160) : '';
          // The rules are checked again here, at the moment of the write.
          const result = fleet.dispatch(id.value, zone.value, reason);
          if (!result.ok) {
            return toolError(result.reason);
          }
          return guard(JSON.stringify({
            dispatched: true,
            robot: result.robot,
            note: result.waits ? `${zone.value} is occupied, so ${id.value} waits at its entrance.` : `${id.value} is moving to ${zone.value}.`,
          }));
        }
        default:
          return toolError(`Unknown tool ${JSON.stringify(name)}.`);
      }
    },
  };
}
