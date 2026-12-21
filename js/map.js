// The warehouse floorplan: an SVG drawn once, with one marker per robot that glides along the aisles
// toward its zone. Positions are SVG units in a 1000 x 620 viewBox.

const ZONES_LAYOUT = [
  { name: 'Zone A - Receiving', x: 30, y: 30, w: 290, h: 250, label: 'ZONE A · RECEIVING' },
  { name: 'Zone B - Picking', x: 355, y: 30, w: 290, h: 250, label: 'ZONE B · PICKING' },
  { name: 'Zone C - Packing', x: 680, y: 30, w: 290, h: 250, label: 'ZONE C · PACKING' },
  { name: 'Dock A', x: 30, y: 340, w: 220, h: 250, label: 'DOCK A · INBOUND' },
  { name: 'Charging Bay 1', x: 285, y: 340, w: 200, h: 250, label: 'CHARGING BAY 1' },
  { name: 'Charging Bay 2', x: 515, y: 340, w: 200, h: 250, label: 'CHARGING BAY 2' },
  { name: 'Dock B', x: 750, y: 340, w: 220, h: 250, label: 'DOCK B · OUTBOUND' },
];

// Parking spots inside each zone, so robots in the same zone do not overlap.
const SPOTS = {
  'Zone A - Receiving': [[110, 150], [230, 150], [110, 225], [230, 225]],
  'Zone B - Picking': [[435, 150], [565, 150], [435, 225], [565, 225]],
  'Zone C - Packing': [[760, 150], [890, 150], [760, 225], [890, 225]],
  'Dock A': [[95, 470], [185, 470], [140, 540]],
  'Dock B': [[815, 470], [905, 470], [860, 540]],
  'Charging Bay 1': [[385, 480]],
  'Charging Bay 2': [[615, 480]],
};

const LANE_Y = 310;
const COLORS = { active: '#22d3ee', charging: '#4ade80', idle: '#94a3b8', fault: '#f87171' };

const SVG_NS = 'http://www.w3.org/2000/svg';
const el = (name, attrs = {}, text) => {
  const node = document.createElementNS(SVG_NS, name);
  for (const [key, value] of Object.entries(attrs)) {
    node.setAttribute(key, String(value));
  }
  if (text !== undefined) {
    node.textContent = text;
  }
  return node;
};

function zoneShapes() {
  const group = el('g');
  const grid = el('g', { class: 'grid' });
  for (let x = 0; x <= 1000; x += 25) grid.append(el('line', { x1: x, y1: 0, x2: x, y2: 620 }));
  for (let y = 0; y <= 620; y += 25) grid.append(el('line', { x1: 0, y1: y, x2: 1000, y2: y }));
  group.append(grid);

  for (const zone of ZONES_LAYOUT) {
    const charging = zone.name.startsWith('Charging');
    const dock = zone.name.startsWith('Dock');
    group.append(el('rect', {
      x: zone.x, y: zone.y, width: zone.w, height: zone.h, rx: 10,
      class: 'zone ' + (charging ? 'zone-charge' : dock ? 'zone-dock' : 'zone-work'),
      'data-zone': zone.name,
    }));
    group.append(el('text', { x: zone.x + 14, y: zone.y + 26, class: 'zone-label' }, zone.label));
  }

  // shelving in the picking zone
  for (const x of [470, 505]) {
    group.append(el('rect', { x, y: 70, width: 24, height: 56, rx: 3, class: 'shelf' }));
  }

  // pallets in receiving and packing
  for (const [x, y] of [[50, 60], [272, 60], [700, 60], [924, 60]]) {
    group.append(el('rect', { x, y, width: 26, height: 22, rx: 2, class: 'pallet' }));
  }

  // dock doors
  for (const x of [60, 130, 780, 850]) {
    group.append(el('rect', { x, y: 574, width: 56, height: 10, rx: 2, class: 'door' }));
  }

  // charging pads
  for (const x of [385, 615]) {
    group.append(el('rect', { x: x - 34, y: 446, width: 68, height: 68, rx: 8, class: 'charge-pad' }));
    group.append(el('path', { d: 'M' + (x + 4) + ' 458 l-14 24 h10 l-4 18 l14 -24 h-10 z', class: 'bolt' }));
  }

  // main lane
  group.append(el('rect', { x: 20, y: LANE_Y - 14, width: 960, height: 28, class: 'lane' }));
  group.append(el('line', { x1: 24, y1: LANE_Y, x2: 976, y2: LANE_Y, class: 'lane-line' }));
  return group;
}

export function createMap(svg, fleet, { reducedMotion = false } = {}) {
  svg.setAttribute('viewBox', '0 0 1000 620');
  svg.append(zoneShapes());
  const routes = el('g', { class: 'routes' });
  const markers = el('g', { class: 'markers' });
  svg.append(routes, markers);

  const state = new Map();
  const spotUse = new Map();

  function spotFor(robot) {
    const zone = robot.target ?? robot.zone;
    const key = robot.id + ':' + zone;
    if (spotUse.has(key)) return spotUse.get(key);
    const spots = SPOTS[zone];
    const taken = [...spotUse.entries()].filter(([k, spot]) => k.endsWith(':' + zone) && spots.includes(spot)).length;
    const spot = spots[taken % spots.length];
    spotUse.set(key, spot);
    return spot;
  }

  function releaseSpots(robot) {
    for (const key of [...spotUse.keys()]) {
      if (key.startsWith(robot.id + ':') && !key.endsWith(':' + robot.zone)) {
        spotUse.delete(key);
      }
    }
  }

  for (const robot of fleet.robots) {
    const [x, y] = spotFor(robot);
    const g = el('g', { class: 'robot', 'data-robot': robot.id, role: 'img' });
    const halo = el('circle', { r: 24, class: 'halo' });
    const body = el('rect', { x: -15, y: -11, width: 30, height: 22, rx: 6, class: 'body' });
    const eye = el('circle', { cx: 8, cy: 0, r: 3, class: 'eye' });
    const label = el('text', { y: -28, 'text-anchor': 'middle', class: 'robot-label' }, robot.id);
    const batt = el('text', { y: 30, 'text-anchor': 'middle', class: 'robot-batt' });
    g.append(halo, body, eye, label, batt);
    markers.append(g);
    const route = el('polyline', { class: 'route', points: '' });
    routes.append(route);
    state.set(robot.id, { g, batt, route, x, y, path: [] });
  }

  function plan(entry, robot) {
    const [tx, ty] = spotFor(robot);
    entry.path = robot.target ? [[entry.x, LANE_Y], [tx, LANE_Y], [tx, ty]] : [];
  }

  function refresh() {
    for (const robot of fleet.robots) {
      const entry = state.get(robot.id);
      entry.g.style.setProperty('--robot', COLORS[robot.status] ?? COLORS.idle);
      entry.g.dataset.status = robot.status;
      entry.batt.textContent = Math.round(robot.battery) + '%';
      entry.g.setAttribute('aria-label', robot.id + ', ' + robot.status + ', ' + Math.round(robot.battery) + '% battery, ' + robot.zone);
      entry.g.classList.toggle('moving', Boolean(robot.target));
      if (robot.target && entry.path.length === 0) {
        plan(entry, robot);
      }
      if (!robot.target) {
        releaseSpots(robot);
      }
    }
  }

  const speed = reducedMotion ? 2000 : 120; // SVG units per second
  let last = performance.now();

  function frame(now) {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    for (const robot of fleet.robots) {
      const entry = state.get(robot.id);
      let step = speed * dt;
      while (step > 0 && entry.path.length) {
        const [tx, ty] = entry.path[0];
        const dx = tx - entry.x;
        const dy = ty - entry.y;
        const dist = Math.hypot(dx, dy);
        if (dist <= step) {
          entry.x = tx;
          entry.y = ty;
          step -= dist;
          entry.path.shift();
          if (!entry.path.length) {
            fleet.arrive(robot.id);
          }
        } else {
          entry.x += (dx / dist) * step;
          entry.y += (dy / dist) * step;
          step = 0;
        }
      }
      entry.g.setAttribute('transform', 'translate(' + entry.x.toFixed(1) + ' ' + entry.y.toFixed(1) + ')');
      entry.route.setAttribute('points', entry.path.length
        ? [[entry.x, entry.y], ...entry.path].map(([x, y]) => x + ',' + y).join(' ')
        : '');
    }
    requestAnimationFrame(frame);
  }

  fleet.subscribe((event) => {
    if (event.type !== 'log') refresh();
  });
  refresh();
  requestAnimationFrame(frame);

  return {
    select(id) {
      for (const [robotId, entry] of state) {
        entry.g.classList.toggle('selected', robotId === id);
      }
    },
    onSelect(handler) {
      markers.addEventListener('click', (event) => {
        const g = event.target.closest('.robot');
        if (g) handler(g.dataset.robot);
      });
    },
  };
}
