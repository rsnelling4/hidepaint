# Hide & Paint (working title)

A multiplayer VR hide-and-seek game for Meta Quest 3/3S that runs in the Quest browser (WebXR).
One player is the **monster**. Everyone else **hides**, and can **paint their body** to blend into the world.
Everyone carries a **flashlight**, and the **monster** also has a one-use **radar**. Score points by surviving or catching:
**the first player to 1000 points wins the match**.

## How a round works
Up to **12 players per room: 1 monster and up to 11 hiders**. The default `public` room overflows
automatically into `public-2`, `public-3`, and so on. Named rooms (for playing with friends) are capped at 12.

1. **Lobby / countdown**: when 2+ players are in a room, a 10 s countdown starts. Paint your camo.
2. **Hide (45 s)**: one player becomes the monster, locked blindfolded in the cage at the north end.
   The monster **rotates every round**: whoever has gone longest without being the monster is next, so everyone gets a turn.
3. **Hunt (5 min)**: the monster hunts. Touch a hider with your hands to catch them. Caught hiders become
   invisible ghosts and spectate until the next round. There is only ever one monster.
4. The monster wins the round if everyone is caught. The hiders win if anyone survives the timer.
5. **Scoreboard** after every round. Then the next monster takes over.

### Points
| | |
|---|---|
| Hider still free after every 2 minutes of the hunt (2:00, 4:00) | **+100** |
| Monster catches a hider | **+100** |
| First to **1000** | **wins the match**; scores reset and a new match starts |

### Gear (inventory: on your left wrist in VR, bottom-left on desktop)
- **Flashlight** (everyone): left trigger / F. Lights up dark places, but other players can see your beam.
- **Radar** (monster, **once per round**, unlocks **15 s into the hunt**): X / R. A sonar sweep shows a red smear in the rough
  **direction** of every hider (no distance), and of any decoy someone has set down. Hiders hear the ping.

**Stealth (the hiders' counter):** the moment the radar pings, every hider gets **3 seconds of stealth**: invisible to the
monster, silent, and impossible to catch. The radar shows where you *were*, so use those 3 seconds to get away.

**Speed:** hiders walk a little faster than the monster (3.5 vs 3.0 m/s). The monster's sprint is stronger
(5.4 vs 4.6 m/s), so it has to save its sprint for the chase.

### Jumping and climbing
Jump with **A** (VR) or **Space** (desktop), about 1.2 m. **Climb** ladders, crates, hay, tree trunks, boulders, the tractor and the
cave: in VR grab them with **grip** and pull yourself up; on desktop hold **Space** against them and you'll climb up and step on top.
Hide up in the leaves of a broadleaf tree, on top of a crate stack, or crouched in the watchtower.

### Places to hide
The map is 92 x 92 m. Hedge maze (next to the monster's cage), watchtower, the Echo Cave, apple orchard (north-east, climbable trees), sunflower field, cornfield, junk yard (hay wagon, pallets, tyres,
tarps), the barn, the shed, the Dark Hollow, and crate stacks, hay bales, barrels, broken fences, wheelbarrows and tall grass all over.

### The Echo Cave (spoilers!)
A pitch-dark cave in the far south: entrance tunnel, a big hall with stalagmites and an underground pool, and a crystal grotto.
Secret spots:
- **The den**: a hidden room off the grotto, reached only through a **low crawl tunnel**. You have to crouch to get in (C on desktop, physically crouch in VR).
- **The stash room**: behind a **fake rock wall** on the east side of the hall. It looks solid, but you can walk straight through it.
- **The ledge**: a raised alcove in the hall's back wall. Climb up and crouch in the dark.

The cave layout is a small text grid (CAVE.map in public/js/world.js), so it's easy to edit.

### Dark places
The **barn**, the **shed**, the **Echo Cave** (far south) and the **Dark Hollow** (the dense grove in the north-west corner) are dark inside.
A painted hider there is very hard to spot unless the monster brings a flashlight.

## Props (prop-hunt style)
Glowing rings on the ground mark props hiders can pick up (grip / G). They reset every round.
| Prop | How it helps |
|---|---|
| Crate stack, hay bales, barrel, bush | **Wear it.** Each is an exact copy of real props nearby, so the monster has to guess which one is you. Crouch and stay still. |
| Leafy branch | Hold it in front of your face while you hide in trees and bushes. |
| Decoy dummy | Set it down somewhere. It wears your paint job **and shows up on the monster's radar like a real hider**. If the monster grabs it, it's wasted. |

Monsters can't use props. A caught hider drops whatever they had.

## The world
A farm that slowly turns from golden afternoon to dusk over the 5-minute hunt: lamps light up, fireflies come out and the birdsong turns into crickets.
Hiding spots include the cornfield (walk in, it's taller than you), bushes, reeds around the pond, the barn's hay, the crate yard, the shed, the playground blocks and the pumpkin patch.
Sound is 3D: you hear other players' footsteps from the direction they're coming from, and the monster growls.

Everything is generated in code (no downloaded models or image files):
- **Surfaces** get procedurally drawn detail textures (planks, staves, shingles, cobbles, straw, bark, leaves, grass) mapped in world space, plus soft contact shading where objects meet the ground.
- **Shapes** use noise-displaced "organic" geometry for bushes, tree canopies, rocks, clouds and hills; lathe-turned barrels and trunks; rounded crates and hay bales.
- **Life**: trees and plants sway in the wind, the pond ripples, a flag waves, the windmill turns, chickens wander and peck by the barn, butterflies circle the flowers and birds fly overhead.
- **Avatars** animate from movement: feet step, the body bobs, squashes and leans, breathes and blinks. The monster has curved horns, back spikes and a snapping jaw.

## Controls
| | Quest controllers | Desktop (for testing) |
|---|---|---|
| Move | Left stick | WASD |
| Sprint (short burst, then recharges) | Swing your arms while moving | Hold Shift |
| Turn | Right stick (snap) | Mouse (click to capture) |
| Crouch / hide in bushes | Crouch in real life | Hold C |
| Open/close paint booth | Y or B | P |
| Paint mannequin | Point + hold trigger | Click and hold |
| Copy a colour from the world | Point at anything + trigger | Click |
| Fill whole body | A or X | F |
| Pick up / drop a prop | Grip (either hand) | G |
| Brush size (in paint booth) | Grip | B |
| Spin mannequin | Right stick | Q / E |
| Catch (monster) | Touch a hider with your hand | Click a hider within 2 m |
| Flashlight on/off | Left trigger | F (outside the paint booth) |
| Radar (monster, once per round, after 15 s) | X | R |
| Jump | A (or click the right stick) | Space (tap) |
| Climb | Grip a ladder/crate/tree/rock and pull | Hold Space against it |

Your paint job is saved on your device and shown to other players.

## Run it locally
```bash
npm install
npm start            # http://localhost:3000
```
Open two browser tabs and click **Play on desktop** in each to test multiplayer.
`npm run fast` runs very short timers for testing (3 s hide, 12 s hunt, reveal every 4 s).

## Play it on a Quest 3S
WebXR only works over **HTTPS**, so the headset needs an https:// address.

**Quick test from your PC** (no account needed): with the server running, in a second terminal run
```bash
npx cloudflared tunnel --url http://localhost:3000
```
It prints a `https://….trycloudflare.com` address. Open that in the **Meta Quest Browser** and press **Enter VR**.

**Public hosting (so anyone can play):** deploy this folder to any Node host that supports WebSockets.
On Render.com, for example: New → Web Service → connect the repo, set **Build** to `npm install` and **Start** to `npm start`.
You get a permanent `https://your-game.onrender.com` link to share. Players use the same link on Quest or desktop.
Friends can play privately by typing the same room code, or with `?room=yourcode` in the link.

## Project layout
```
server.js            game server: rooms, rounds, roles, timers, reveals, catch checks (authoritative)
public/index.html    menu page + Three.js import map
public/js/main.js    game loop, input, networking glue, HUD text
public/js/world.js   the farm map, sky/time of day, animated scenery, collision
public/js/props.js   shared colours, surface-detail shader + textures, organic-shape helper, prop models
public/js/items.js   pick-up props: disguises, leafy branch, decoy
public/js/avatar.js  paintable, animated bean avatar (+ monster horns/jaw/spikes)
public/js/paint.js   paint booth (mannequin, palette, colour picker)
public/js/hud.js     head-locked HUD + monster blindfold
public/js/lighting.js  flashlights + dark areas (shader patch on every material)
public/js/flashlight.js torches, visible beams
public/js/ui.js       radar, inventory panel, scoreboard
public/js/audio.js   synthesized sound effects
public/js/net.js     WebSocket client
```
Tuning values (timers, reveal interval, move distance, player limits) are in `CFG` at the top of `server.js`.

## Before opening it to the public
- **Safety:** public multiplayer games with strangers (especially kids) need a report/mute/block option, name filtering, and a plan for moderation. Meta's store also requires these.
- **Scale:** one Node server comfortably handles dozens of 10-player rooms. Add matchmaking (auto-fill public rooms) when traffic grows.
- **Store listing:** a WebXR game can be packaged as a PWA and submitted to the Meta Horizon Store. For a native app later, the same design ports to Unity + Photon/Normcore.
