// Ryuusei encounter plan converted from authored encounter table.
// Data-first format: room metadata + one or more spawn waves.

export const RYUUSEI_ENCOUNTER_TABLE = [
  {
    room: 1,
    act: 1,
    title: "Learn the rules",
    archetypes: ["horde"],
    composition: "3x Drone",
    designNote:
      "All rush from one direction. Player learns movement and basic threat recognition. No ranged pressure.",
    heat: 1,
    waves: [
      [
        { type: "drone", position: "near", delayMs: 0 },
        { type: "drone", position: "near", delayMs: 200 },
        { type: "drone", position: "near", delayMs: 400 },
      ],
    ],
  },
  {
    room: 2,
    act: 1,
    title: "Learn the rules",
    archetypes: ["duel"],
    composition: "1x Zealot",
    designNote:
      "Introduce telegraphed swing. No distractions; pure read-and-dodge lesson.",
    heat: 2,
    waves: [[{ type: "zealot", position: "center", delayMs: 0 }]],
  },
  {
    room: 3,
    act: 1,
    title: "Learn the rules",
    archetypes: ["crossfire"],
    composition: "2x Drone + 1x Enforcer",
    designNote:
      "Enforcer in far corner with close-range pressure from Drones. First priority-targeting decision.",
    heat: 3,
    waves: [
      [
        { type: "drone", position: "near", delayMs: 0 },
        { type: "drone", position: "near", delayMs: 300 },
        { type: "enforcer", position: "diagonal", delayMs: 0 },
      ],
    ],
  },
  {
    room: 4,
    act: 2,
    title: "Escalate the pressure",
    archetypes: ["elite", "fodder"],
    composition: "1x Enforcer + 3x Drone",
    designNote:
      "Drones harass while Enforcer strafes. Forces multitasking with diagonal elite pressure.",
    heat: 4,
    waves: [
      [
        { type: "enforcer", position: "diagonal", delayMs: 0 },
        { type: "drone", position: "near", delayMs: 0 },
        { type: "drone", position: "near", delayMs: 300 },
        { type: "drone", position: "near", delayMs: 600 },
      ],
    ],
  },
  {
    room: 5,
    act: 2,
    title: "Escalate the pressure",
    archetypes: ["boss"],
    composition: "Boss (moveset A only)",
    designNote:
      "Mid-boss with readable patterns only and no enrage. Rewards pattern recognition from earlier rooms.",
    heat: 5,
    waves: [[{ type: "boss", position: "center", delayMs: 0, phase: 1 }]],
  },
  {
    room: 6,
    act: 2,
    title: "Escalate the pressure",
    archetypes: ["duel"],
    composition: "1x Zealot (variant: faster)",
    designNote:
      "Intentional breather after boss: one faster Zealot to keep focus while lowering chaos.",
    heat: 2,
    waves: [[{ type: "zealot", position: "center", delayMs: 0, variant: "fast" }]],
  },
  {
    room: 7,
    act: 2,
    title: "Escalate the pressure",
    archetypes: ["ambush"],
    composition: "2x Enforcer (wall-spawn delay)",
    designNote:
      "Room appears empty on entry, then opposite-wall Enforcers spawn after 1.5s.",
    heat: 4,
    waves: [
      [
        { type: "enforcer", position: "edge", edgeSide: "left", delayMs: 1500 },
        { type: "enforcer", position: "edge", edgeSide: "right", delayMs: 1500 },
      ],
    ],
  },
  {
    room: 8,
    act: 3,
    title: "Mastery test",
    archetypes: ["gauntlet"],
    composition: "Wave 1: 3x Drone -> Wave 2: 1x Enforcer + 1x Zealot",
    designNote:
      "Wave 2 triggers after Wave 1 clear; Zealot closes while Enforcer applies burst pressure.",
    heat: 4,
    waves: [
      [
        { type: "drone", position: "far", delayMs: 0 },
        { type: "drone", position: "far", delayMs: 300 },
        { type: "drone", position: "near", delayMs: 600 },
      ],
      [
        { type: "enforcer", position: "diagonal", delayMs: 0 },
        { type: "zealot", position: "center", delayMs: 800 },
      ],
    ],
  },
  {
    room: 9,
    act: 3,
    title: "Mastery test",
    archetypes: ["gauntlet", "ambush"],
    composition: "Wave 1: 2x Drone + 1x Enforcer -> mid-wave ambush: 1x Zealot",
    designNote:
      "Zealot spawns mid-wave rather than at start; forces on-the-fly reprioritization.",
    heat: 5,
    waves: [
      [
        { type: "drone", position: "far", delayMs: 0 },
        { type: "drone", position: "near", delayMs: 400 },
        { type: "enforcer", position: "diagonal", delayMs: 0 },
        { type: "zealot", position: "edge", edgeSide: "top", delayMs: 3000 },
      ],
    ],
  },
  {
    room: 10,
    act: 3,
    title: "Mastery test",
    archetypes: ["boss"],
    composition: "Boss (full moveset + enrage <=40% HP)",
    designNote:
      "Final test: full pattern set plus enrage phase and unpredictable move sequencing.",
    heat: 5,
    waves: [
      [
        { type: "boss", position: "center", delayMs: 0, phase: 2, enrageThreshold: 0.4 },
      ],
    ],
  },
];

export function getEncounterByRoom(roomNumber) {
  return RYUUSEI_ENCOUNTER_TABLE.find((encounter) => encounter.room === roomNumber) || null;
}
