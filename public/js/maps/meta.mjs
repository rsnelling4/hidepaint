// Map list shared by the server (rules: spawns, pick-up props, size) and the
// client (which map to build). The geometry itself lives in world.js (farm)
// and maps/*.js. Keep the item spots clear of solid things on each map.
//
// spawns.monster: where the monster's cage is (yaw: which way it faces)
// spawns.hider:   hiders appear in a ring around this point (r0..r1 metres)
// items: pick-up props [type, x, z, yaw]

export const LOBBY = 'hub';
export const VOTABLE = ['farm', 'jungle', 'snow', 'backrooms', 'sandbox', 'school', 'simon'];
// mode 'escape': everyone works together against server-run monsters (see escape.js);
// the maze itself is generated from a seed by maps/backrooms-gen.mjs.
// mode 'sandbox': everyone starts as a monster and can switch to a monkey; no scores, 10 minutes.
// mode 'school': the monster is the teacher and gives pop quizzes; students score by answering right.
// mode 'simon': the monster is Simon; do what Simon says (only if Simon says it!) or you're out.
// world: which map's buildings to use (the sandbox is played in the Jungle Ruins).

export const MAPS = {
  hub: {
    name: 'Monkey Lobby',
    desc: 'Vote for the next map',
    half: 15,
    spawns: { monster: { x: 0, z: -4, yaw: 0 }, hider: { x: 0, z: 2, r0: 1.5, r1: 4.5 } },
    items: [
      ['decoy', 5, 3, 1.2], ['decoy', -5, 3, -1.2], ['branch', 3, 6.5, 0.4], ['branch', -3, 6.5, 2],
      ['barrel', 8.5, -2, 0], ['bush', -8.5, -2, 0], ['crate', 0, -11, 0],
    ],
  },
  farm: {
    name: 'Sunset Farm',
    desc: 'Barn, cornfield, maze, orchard and the Echo Cave',
    size: 'Large',
    color: '#e9a54a',
    half: 46,
    spawns: { monster: { x: 0, z: 27, yaw: 0 }, hider: { x: 0, z: 0, r0: 1.8, r1: 3.8 } },
    items: [
      ['crate', 4.2, -20, 0], ['crate', -4.3, -22.5, 0], ['crate', 4.0, -24.2, 0],
      ['hay', -18.5, -12.5, 0], ['hay', -13.5, -16, 0],
      ['barrel', 12.8, 14.2, 0], ['barrel', 21.2, 15.8, 0],
      ['bush', 6, 6.5, 0], ['bush', -6.5, -6.5, 0], ['bush', 7.5, -8, 0],
      ['branch', 3.9, 1.6, 0.5], ['branch', -3.9, -1.6, 2], ['branch', -1.6, 3.9, 1], ['branch', 1.6, -3.9, 4],
      ['decoy', 5, 0.6, 1.57], ['decoy', -5, -0.6, -1.57], ['decoy', 0.6, 5, 3.14],
      ['bush', -7.4, 19.6, 0], ['crate', -4.0, -15.4, 0.3], ['barrel', 17.4, -32.4, 0], ['hay', 26, 11.0, 1.57],
      ['bush', 32.8, 35.4, 0], ['crate', -36, -4, 0.4],
    ],
  },
  jungle: {
    name: 'Jungle Ruins',
    desc: 'Temple pyramid, treehouses, a hidden waterfall cave',
    size: 'Medium',
    color: '#4fbf5a',
    half: 32,
    spawns: { monster: { x: 0, z: -26, yaw: Math.PI }, hider: { x: 0, z: 0, r0: 1.5, r1: 4 } },
    items: [
      ['crate', 16.5, -17, 0], ['crate', 25, -8.5, 0.3], ['crate', -6, -16, 0], ['crate', 11, 20, 0.2], ['crate', -22, 26, 0],
      ['barrel', 19.5, -9, 0], ['barrel', -12, 8, 0], ['barrel', -27, 10, 0],
      ['bush', 8.5, 8, 0], ['bush', -8, -5, 0], ['bush', -24, -6, 0], ['bush', 26, -26, 0], ['bush', 12, -27, 0],
      ['branch', 3.5, 1.5, 0.5], ['branch', -3.5, -1.5, 2], ['branch', 1.5, -3.6, 1], ['branch', -1.6, 3.6, 4],
      ['decoy', 5, -1, 1.57], ['decoy', -5, 1, -1.57], ['decoy', 1, 5, 3.14],
    ],
  },
  snow: {
    name: 'Frosty Village',
    desc: 'Cabins, a lodge, an igloo, frozen pond and pine woods',
    size: 'Medium',
    color: '#9fd8ff',
    half: 30,
    spawns: { monster: { x: 0, z: 25, yaw: 0 }, hider: { x: 0, z: 0, r0: 2.3, r1: 4.3 } },
    items: [
      ['crate', -10, -5.5, 0], ['crate', 6, -12, 0.3], ['crate', -4, 14, 0],
      ['barrel', 12, -7, 0], ['barrel', -21, 4, 0], ['barrel', 23, 17, 0],
      ['hay', -5, -21, 0], ['hay', 25, -6, 1.57],
      ['bush', 3, 7.6, 0], ['bush', -7.5, -4, 0], ['bush', -25, -1, 0], ['bush', 8, -26, 0],
      ['branch', 4.6, 1.6, 0.5], ['branch', -4.6, -1.6, 2], ['branch', -1.6, 4.6, 1], ['branch', 1.6, -4.6, 4],
      ['decoy', 6.2, 0.5, 1.57], ['decoy', -6.2, -0.5, -1.57], ['decoy', 0.5, 6.4, 3.14],
    ],
  },
  backrooms: {
    name: 'The Backrooms',
    desc: 'ESCAPE MODE: all vs the Stalker. 3 keys, 3 doors, 1 exit',
    size: 'Huge',
    color: '#e0c84a',
    mode: 'escape',
    half: 56,
    spawns: { monster: { x: 0, z: 0, yaw: 0 }, hider: { x: 0, z: 0, r0: 1, r1: 2 } }, // (the maze picks the start room)
    items: [],
  },
  sandbox: {
    name: 'Sandbox',
    desc: 'SANDBOX: everyone is a monster. Be a monkey if you dare',
    size: 'Medium',
    color: '#c45cff',
    mode: 'sandbox',
    world: 'jungle',
    half: 32,
    spawns: { monster: { x: 0, z: -26, yaw: Math.PI }, hider: { x: 0, z: 0, r0: 1.5, r1: 6 } },
    items: [],
  },
  school: {
    name: 'School',
    desc: 'SCHOOL: the monster is the teacher. Pop quizzes!',
    size: 'Small',
    color: '#ff9f40',
    mode: 'school',
    half: 9,
    spawns: { monster: { x: 0, z: -6.8, yaw: Math.PI }, hider: { x: 0, z: 5.6, r0: 0.3, r1: 1.8 } },
    items: [],
  },
  simon: {
    name: 'Simon Says',
    desc: 'SIMON SAYS: do it only if Simon says - or you are out!',
    size: 'Small',
    color: '#40c4ff',
    mode: 'simon',
    half: 9,
    spawns: { monster: { x: 0, z: -6.1, yaw: Math.PI }, hider: { x: 0, z: 2.5, r0: 0.5, r1: 3.5 } },
    items: [],
  },
};
MAPS.sandbox.items = MAPS.jungle.items;
