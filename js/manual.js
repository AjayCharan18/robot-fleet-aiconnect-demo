// The embedded warehouse robotics operations and safety manual, as pages cut into passages under their
// headings by the BM25 search of TensorPass's aiconnect-rag-chatbot skill (siteIndex.mjs). Only this
// published manual is indexed.

export const MANUAL_PAGES = [
  {
    url: 'manual/battery',
    title: 'Battery management',
    text: [
      '## Battery thresholds',
      '',
      'Above 40% a robot takes any task. Between 25% and 40% a robot finishes its current task and is queued for charging at the end of the shift window. Below 25% a robot is low: it takes no new pick or pack tasks and is sent to a free charging bay. Below 10% a robot is critical: it stops accepting tasks, and the nearest idle robot takes over its route.',
      '',
      '## Battery thermal warnings',
      '',
      'A battery thermal warning means a pack temperature above 55 C or a rise faster than 2 C per minute. The safety protocol for battery thermal warnings: stop the robot in place, keep it out of charging, move people at least 3 metres away, and notify the shift supervisor. Do not dispatch a robot with a thermal warning. If smoke or swelling appears, pull the nearest emergency stop and evacuate the aisle.',
      '',
      '## Charging bays',
      '',
      'Charging Bay 1 and Charging Bay 2 each hold one robot. A robot sent to an occupied bay waits at the bay entrance until it is free.',
    ].join('\n'),
  },
  {
    url: 'manual/fault-codes',
    title: 'Fault codes',
    text: [
      '## E-204 battery over-temperature',
      '',
      'E-204 is raised when the battery pack temperature passes 55 C. The robot enters the fault state, stops in place and refuses new tasks. Let the pack cool below 45 C, inspect the pack for swelling, and clear the fault from the supervisor console only. A robot in E-204 must not be dispatched or sent to charge.',
      '',
      '## E-512 drive motor stall',
      '',
      'E-512 is raised when a drive wheel is blocked for more than 3 seconds, usually by debris or a pallet corner. Remove the obstruction, check the wheel for damage, and reset the robot from its local panel. After a reset the robot returns to idle.',
      '',
      '## Other faults',
      '',
      'Any robot in the fault state stays where it stopped until a technician clears the fault. Dispatch requests to a robot in fault are refused.',
    ].join('\n'),
  },
  {
    url: 'manual/dispatch',
    title: 'Dock dispatch rules',
    text: [
      '## Dock dispatch rules',
      '',
      'Dock A handles inbound trailers and Dock B outbound trailers. Only one robot works inside a dock at a time. A robot carrying more than 300 kg uses the wide aisle between Zone A - Receiving and the docks.',
      '',
      '## Human confirmation',
      '',
      'Every dispatch is confirmed by the operator on duty before the robot moves. A dispatch to a robot below 25% battery is allowed only when the target is Charging Bay 1 or Charging Bay 2. A robot in the fault state is never dispatched.',
      '',
      '## Zones',
      '',
      'Zone A - Receiving unloads inbound goods, Zone B - Picking holds the shelving aisles, and Zone C - Packing holds the packing stations.',
    ].join('\n'),
  },
  {
    url: 'manual/emergency',
    title: 'Emergency stop protocol',
    text: [
      '## Emergency stop protocol',
      '',
      'Press the nearest red emergency stop button, or the stop on the robot itself, when a person is in a robot path, a load is falling, or a battery shows smoke or swelling. All robots in the aisle stop within 0.5 seconds. Report the stop to the shift supervisor, and restart robots only after the aisle is checked and cleared.',
      '',
      '## After an emergency stop',
      '',
      'Robots stay stopped until the supervisor releases the emergency stop circuit. Check each robot for fault codes before it resumes its task.',
    ].join('\n'),
  },
];
