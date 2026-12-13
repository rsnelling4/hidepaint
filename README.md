# Hide & Paint (working title)

A multiplayer VR hide-and-seek game for Meta Quest 3/3S that runs in the Quest browser (WebXR).
Everyone plays as a **monkey**. One player is the **monster** (a filthy grey plush horror with a huge jagged grin). Everyone else **hides**, and can **paint their fur** to blend into the world.
Matches start in a **lobby** where players **vote for the map** (Sunset Farm, Jungle Ruins or Frosty Village), shop and dress up their monkey.
Before each round there's a **shop**: spend **coins** on gear like a flashlight, speed boots, a radar, a freeze gun or an invisibility cloak.
Score points by surviving or catching: **the first player to 1000 points wins the match**.

## How a round works
Up to **12 players per room: 1 monster and up to 11 hiders**. The default `public` room overflows
automatically into `public-2`, `public-3`, and so on. Named rooms (for playing with friends) are capped at 12.
The hide-and-seek maps need 2 players to start; **Sandbox and the Backrooms can be played alone** (vote for one and it starts in 5 seconds).

1. **Lobby (map vote)**: everyone starts in the Monkey Lobby. Vote by standing on a map's glowing pad, or in the lobby menu
   (Tab / X button). Once 2+ players are here a 30 s vote starts. It ends after 5 s once everyone has voted. The most votes wins; a tie is decided at random.
   Then the whole room moves to that map for the match. When someone wins the match (or too few players are left), everyone goes back to the lobby to vote again.
   Between rounds on the same map there's a 10 s countdown. Paint your camo.
2. **Shop (20 s)**: one player becomes the monster (it **rotates every round**: whoever has gone longest without being the
   monster is next). Everyone spends coins on gear for this round, then presses **Ready**. The shop closes early once everyone is ready.
3. **Hide (45 s)**: the monster is locked blindfolded in the cage at the north end while the hiders hide.
4. **Hunt (5 min)**: the monster hunts. Grabbing a hider rips off whatever part the monster touched, in
   plush-toy style (a puff of stuffing):
   - **Head**: the hider is caught. Caught hiders become invisible ghosts and spectate until the next round.
   - **Arm or leg**: the limb pops off and the hider gets 1.5 s to run (the monster earns +5 coins).
     With one leg you're slower, and with no legs you crawl and can't jump. A missing arm means that hand
     can't climb or carry props.
   - With no limbs left, any grab takes the head. Limbs grow back next round.
   - The monster can also **pick a hider up** and throw them. Hitting a wall hard catches them: blood up the
     wall, and a smashed body at its foot with bones sticking out. Carried hiders can struggle free, and the
     monster drops them by itself after 15 s.
   - Bodies, heads and ripped-off limbs **stay where they fell** until the next round starts (headless bodies
     have a bloody neck with a bone showing).

   There is only ever one monster.
5. The monster wins the round if everyone is caught. The hiders win if anyone survives the timer.
6. **Scoreboard** after every round (with the coins you earned). Then the next monster takes over.

### Points
| | |
|---|---|
| Hider still free after every 2 minutes of the hunt (2:00, 4:00) | **+100** |
| Monster catches a hider | **+100** |
| First to **1000** | **wins the match**; scores reset and a new match starts |

### Coins
Coins are separate from points: points win matches, coins buy gear. You start with **50 coins**, and your coins are kept between
rounds and matches (and if you reconnect from the same browser while the server is running).
| | |
|---|---|
| Hider still free, every 30 s of the hunt | **+5** |
| Hider survives the whole round | **+20** |
| Monster catches a hider | **+20** |
| Monster catches everyone | **+30** |
| Everyone who played the round | **+10** |

A hider who survives a full round earns about 80 coins, so the cheap items are affordable every round and the big ones take saving up.
All the numbers are at the top of server.js (CFG and SHOP_ITEMS) if you want to rebalance.

### The shop (gear lasts one round)
Point at an item and pull the trigger (VR), or click it / press its number (desktop). Click something you own to get your coins back.
You can also shop early from the lobby menu's SHOP tab (in the lobby, or during the countdown between rounds). Gear bought early is kept
for the next round if your role can use it. If it's for the other role (for example a radar when you end up a hider), you get your coins back.
| Item | Who | Cost | What it does |
|---|---|---|---|
| Flashlight | everyone | 15 | Lights up dark places (left trigger / F). Other players can see your beam. |
| Jump Boots | everyone | 30 | Jump about 2.2 m instead of 1.2 m. |
| Speed Boots | everyone | 40 | Lets you sprint (swing your arms / Shift). **Without them you can't sprint.** |
| Radar | monster | 60 | One sonar ping, unlocks 15 s into the hunt (X / R). A red smear shows the rough **direction** of each hider (no distance), and of any decoy set down. |
| Blind Grenade | hiders | 90 | Throw it (lands ~9 m ahead, aim up to throw further). If the monster is within 6 m of the blast, their screen goes white for 4 s. |
| Freeze Gun | everyone | 120 | One shot (aim and fire, range ~20 m). The player you hit can't move for 3 s, and a frozen monster can't catch anyone. |
| Invisibility Cloak | hiders | 200 | 10 s invisible to the monster: no body, no footsteps, no flashlight, not on the radar. You can still be caught if the monster bumps into you. |

In the lobby and between rounds the flashlight and both pairs of boots are free to try.
Your inventory (left wrist in VR, bottom-left on desktop) shows your coins and gear.

**Stealth (the hiders' counter):** the moment the radar pings, every hider gets **3 seconds of stealth**: invisible to the
monster, silent, and impossible to catch. The radar shows where you *were*, so use those 3 seconds to get away.

**Speed:** hiders walk a little faster than the monster (3.5 vs 3.0 m/s). With speed boots the monster's sprint is stronger
(5.4 vs 4.6 m/s), so a monster without boots has to rely on finding hiders, not chasing them.

### Jumping and climbing
Jump with **A** (VR) or **Space** (desktop), about 1.2 m (2.2 m with jump boots). **Climb** ladders, crates, hay, tree trunks, boulders, the tractor and the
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

## Voice chat
Tap **Turn on voice chat** on the start screen (before **Enter VR**) and allow the microphone. After the first time it switches on by itself.
- **Lobby, shop and scoreboard:** everyone in the room hears everyone.
- **During the round:** proximity voice. You hear players near you, from the direction they are (fades out between 15 m and 30 m).
  So whispering to a friend in a bush is fine, but the monster can hear you if it's close!
- **Caught players (ghosts)** can only be heard by other ghosts, so they can't give hiders away.
- A speech bubble shows over whoever is talking. Your mic state is shown in the inventory panel.
- Mute: **hold the left stick click** for a second (VR) or press **M** (desktop).

Voice goes directly between players (WebRTC, peer to peer); the server only introduces them. Players on very strict networks
(some school/work networks, some mobile hotspots) may not connect. Fixing that needs a TURN relay server.

## Props (prop-hunt style)
Glowing rings on the ground mark props hiders can pick up (grip / G). They reset every round.
| Prop | How it helps |
|---|---|
| Crate stack, hay bales, barrel, bush | **Wear it.** Each is an exact copy of real props nearby, so the monster has to guess which one is you. Crouch and stay still. |
| Leafy branch | Hold it in front of your face while you hide in trees and bushes. |
| Decoy dummy | Set it down somewhere. It wears your paint job **and shows up on the monster's radar like a real hider**. If the monster grabs it, it's wasted. |

Monsters can't use props. A caught hider drops whatever they had.

## Your monkey (lobby menu: LOOK tab)
- **Fur colour**: repaints your whole monkey in one colour (then paint camo patterns on top in the paint booth).
- **Face colour**: 8 choices, including green and grey that blend in better.
- **Hat**: cap, party hat, crown, flower, top hat, propeller beanie, cowboy hat. **Accessory**: sunglasses, bow tie, scarf, headphones.
- Other players see your look, and so do the decoys you set down. The monster doesn't wear hats.
Each body part (body, head, ears, arms, legs, tail) has its own area of the paint texture, so painting your head doesn't paint your belly.

## The maps
| Map | Size | Highlights | Dark places |
|---|---|---|---|
| **Sunset Farm** | 92 x 92 m | barn, cornfield, hedge maze, watchtower, orchard, sunflowers, the Echo Cave | barn, shed, Dark Hollow, cave |
| **Jungle Ruins** | 64 x 64 m | stepped temple pyramid (stairs or climb), golden idol, treehouses + rope bridge, river, explorer camp, broken ruins | temple hall, cave behind the waterfall, bamboo thicket |
| **Frosty Village** | 60 x 60 m | market stalls, lodge with bunk beds, cabins, igloo, frozen pond + fishing hut, sledding hill, lookout tower, snowmen, falling snow | lodge, cabin, igloo, pine woods |
| **The Backrooms** (Escape mode) | 112 x 112 m | a new maze every round: endless yellow rooms, pillar halls, humming lights, 3 locked doors, traps | one "lights out" area per zone |
| *Monkey Lobby* | 30 x 30 m | vote pads with live vote signs, a climbable tree, props to try out | - |

The farm is described below. Map rules (spawns, pick-up props, size) are in `public/js/maps/meta.mjs`, which the server and the browser both read.

## Escape mode: The Backrooms
Vote for **The Backrooms** and everyone plays together against the **Stalker**, a monster run by the server. Nobody is the monster.
- **Goal:** find 3 keys, unlock 3 doors, and get out through the EXIT. The maze is split into four sealed zones:
  - **Zone 1** (where you start) hides the **red key**. It opens the red door to zone 2.
  - **Zone 2** has the **blue key**, for the blue door to zone 3.
  - **Zone 3** has the **green key**, for the green door to the last zone.
  - The real **EXIT** is in the last zone, on an outside wall. It opens (a white light) once all 3 keys are found.
  - Keys are shared: when anyone picks one up, its door unlocks for everybody.
  - Keys glow and **chime**, so listen for them.
- **Time:** 20 s head start, then 12 minutes. Anyone still inside when time runs out is lost forever.
- **The maze:** 28 x 28 rooms (4 m each), with loops and open pillar halls. It's generated from a seed: **a new layout every round**.
- **The Stalker:** a filthy grey plush thing with a huge jagged grin. It wanders, drifting towards where you are more and more as time passes.
  - **Sight:** it sees about 19 m in the light, but only 6 m in the dark. If your flashlight is on, it can see you from 26 m.
  - **Hearing:** walking near it, sprinting, damp carpet and alarms all give you away.
  - **Losing it:** it chases until it loses sight of you, then searches where you were heading.
  - **Speed:** its chase is only a little faster than your walk, but up close it lunges. It gets a bit faster with every key you find.
  - **Caught 1st time:** it rips off an **arm**. **2nd time:** a **leg** (you're slower). **3rd time:** your **head**, and you're out.
    After each grab it stops for 3 s with the limb, and you can't be grabbed for 3.5 s. Run.
  - **How many:** one Stalker for 1-4 players, two for 5-8, three for 9 or more.
- **Traps:**
  - **Damp carpet** (dark patches): slows you down and squelches, and it can hear that.
  - **Tripwires** (thin red line at ankle height): the bell rings and brings it running. **Jump over them.**
  - **Holes in the floor:** fall through and wake up somewhere else in the same zone.
  - **Lights-out areas:** pitch dark. Use your flashlight, which is free here.
  - **Fake EXIT doors:** a door painted on the wall. Touching one makes a noise.
- **Gear from the shop works on it:**
  - **Blind grenade:** stuns it.
  - **Freeze gun:** freezes it for 3 s.
  - **Cloak:** it can't see or grab you.
  - **Speed boots:** outrun it.
- **Scoring:** +100 for finding a key, +300 for escaping, plus coins. An escape attempt is a single round, then everyone goes back to the lobby.
- **Code:**
  - `public/js/maps/backrooms-gen.mjs`: the maze generator, shared by the server and the browser.
  - `escape.js`: the server side (Stalker AI, keys, doors, traps). Speeds and ranges are in `ESC` at its top.
  - `public/js/maps/backrooms.js` and `public/js/escape.js`: the browser side.

## Sandbox mode

Vote for **Sandbox** in the lobby. It is played in the Jungle Ruins for 10 minutes, then everyone goes back
to the lobby.

- Everyone starts as a **monster**. Open the menu (**X** in VR, **Tab** on desktop, **MENU** on phones) and
  press **BE A MONKEY** or **BE A MONSTER** to switch sides at any time.
- Monsters can only kill monkeys, never other monsters. All the usual monster moves work: rip limbs, carry,
  throw into walls, pull heads off.
- A dead monkey gets back up as a monkey after 3 seconds.
- **Button stand** in the middle of the map: red **BE A MONSTER**, green **BE A MONKEY**, yellow **+ NPC MONKEY**.
  VR: push a button with your hand. Desktop: look at it and click. Phone: tap it.
- **NPC monkeys** (up to 6) wander about and run from monsters. They can be ripped, carried, thrown into walls,
  hammered and chainsawed, and they get back up like players. The browser of whoever added one moves it (it
  knows where the walls are). If that player leaves, someone else takes it over. They are removed when the
  sandbox ends.
- No points or coins are given in the sandbox. Flashlight, speed boots and jump boots are free.
- Time limit: `SANDBOX_SECS` (default 600).

## School mode
A classroom: rows of desks and chairs, a chalkboard, windows onto a snowy night, a bulletin
board, bookshelves and Christmas lights. Needs 2 players. Whoever's turn it is to be the
monster is the **teacher**; everyone else is a student. Class lasts 8 minutes.

- **Teacher:** your panel opens by itself (close / open it with **X** in VR, **Tab** on desktop, **MENU** on phones).
  Give a pop quiz: **MATH + -**, **MATH x ÷**, **TRUE / FALSE** or **SPELLING**. The question goes up on the
  chalkboard and pops up in front of every student. You see how many have answered, and can end it early.
  **GOLD STAR** gives a student +25 points and 10 coins; **DETENTION** freezes them for 6 seconds.
- **Students:** answer within 15 seconds (point + trigger, click, tap, or keys 1-4). Right: +100 points and
  10 coins; the fastest right answer gets +150. The top student when class ends gets 50 coins.
- **Wrong answer (or no answer):** for 20 seconds the teacher can kill you. They can grab you, hit you
  with a weapon, or press **KILL** next to your name on their panel. Your screen says **WRONG! RUN!** Nobody
  who got it right can be hurt. If no students are left, the teacher wins.

## Simon Says mode
The same classroom with the desks cleared away and a stage for Simon. Needs 2 players. The monster is
**Simon** and picks commands from a panel: **JUMP**, **CROUCH**, **HANDS UP**, **SPIN AROUND** or **FREEZE**,
each either as "SIMON SAYS ..." or as a trick without it. Everyone has 3.5 seconds:

- "Simon says JUMP": you must jump, or you're out.
- Just "JUMP!": if you jump, you're out.

How to do each one: VR, jump with A, crouch for real, raise both hands over your head, turn around (stick or
for real), stand still. Desktop: Space, C, hold H, turn with the mouse, don't move. Phones: JUMP, DUCK, HANDS.
Last one in wins 50 coins (or whoever is still in after 7 minutes).

## Monster shop (lobby menu: MONSTER tab)

Monster gear is bought once and kept, and it works whenever you are the monster, in any mode.
Click an item you own to turn it on or off. **Only one can be on at a time**: turning one on puts the other away.

| Item | Cost | What it does |
|---|---|---|
| **Hammer Hand** | 500 | A hammer in your right hand that turns with your real hand. VR: swing it, and whatever the hammer's head hits hard enough is flattened. Desktop: click to swing it. |
| **Chainsaw Hand** | 1000 | A chainsaw in your right hand. Hold the **trigger** (desktop: hold the mouse button) to start it: the running blade cuts up any monkey it touches. With the chainsaw, the right trigger runs the saw instead of using items. |

**Bodies:** kill a monkey you're carrying and its body stays in your hand. As the monster, **grip** a body to pick it up (desktop: **G**, G again drops it). VR: let go of grip to drop it. A running chainsaw cuts bodies into pieces: the head, then arms and legs, then the body itself, piece by piece. Everyone sees the cuts.

Owned gear is kept like coins: per device, for as long as the server keeps running. A redeploy clears it.

## The world (Sunset Farm)
A farm that slowly turns from golden afternoon to dusk over the 5-minute hunt: lamps light up, fireflies come out and the birdsong turns into crickets.
Hiding spots include the cornfield (walk in, it's taller than you), bushes, reeds around the pond, the barn's hay, the crate yard, the shed, the playground blocks and the pumpkin patch.
Sound is 3D: you hear other players' footsteps from the direction they're coming from, and the monster growls.

Everything is generated in code (no downloaded models or image files):
- **Surfaces** get procedurally drawn detail textures (planks, staves, shingles, cobbles, straw, bark, leaves, grass) mapped in world space, plus soft contact shading where objects meet the ground.
- **Shapes** use noise-displaced "organic" geometry for bushes, tree canopies, rocks, clouds and hills; lathe-turned barrels and trunks; rounded crates and hay bales.
- **Life**: trees and plants sway in the wind, the pond ripples, a flag waves, the windmill turns, chickens wander and peck by the barn, butterflies circle the flowers and birds fly overhead.
- **Avatars** are monkeys that animate from movement: legs step, the body bobs and leans, the tail swishes, the arms stretch to where your real hands are, they breathe and blink. The monster is a stained, matted grey plush creature: round head, small ears, a dark sunken band with two pinprick eyes, and a gaping grin full of jagged teeth whose jaw drops open as it charges.

## Controls
| | Quest controllers | Desktop (for testing) |
|---|---|---|
| Move | Left stick, or your arms: touch the ground or a wall, push off, let go to fling yourself. Ground too far or close? Lobby menu (X) > LOOK > RESET SIZE while standing straight | WASD |
| Sprint (needs speed boots; short burst, then recharges) | Swing your arms while moving | Hold Shift |
| Turn | Right stick (snap) | Mouse (click to capture) |
| Crouch / hide in bushes | Crouch in real life | Hold C |
| Open/close paint booth | Y or B | P |
| Paint mannequin | Point + hold trigger | Click and hold |
| Copy a colour from the world | Point at anything + trigger | Click |
| Fill whole body | A or X | F |
| Pick up / drop a prop | Grip (either hand) | G |
| Brush size (in paint booth) | Grip | B |
| Spin mannequin | Right stick | Q / E |
| Grab / rip (monster) | Touch a hider's head or limb with your hand | Aim at a head or limb and click within 2 m |
| Pick a hider up (monster) | Grip with a hand on them | G when they're right in front of you |
| Throw them (into a wall = caught) | Swing and let go of grip | G again (throws where you look) |
| Rip a carried hider's head off | Grab their head with your other hand and pull | 6 |
| Struggle free (hider, when carried) | Swing your arms, wiggle the stick, press A | Wiggle WASD, mash Space |
| Flashlight on/off | Left trigger | F (outside the paint booth) |
| Lobby menu (map vote, shop, look) | X | Tab |
| Vote for a map | Stand on its glowing pad in the lobby | same |
| Shop: buy / refund an item | Point + trigger | Click it, or press 1-7 |
| Shop: ready | Point at READY + trigger | Enter |
| Radar (if bought) | X | R |
| Freeze gun / grenade / cloak (if bought) | Left stick click picks one, right trigger uses it | X / T / V |
| Mute / unmute voice chat | Hold left stick click (1 s) | M |
| Jump | A (or click the right stick) | Space (tap) |
| Climb | Grip a ladder/crate/tree/rock and pull | Hold Space against it |

Your paint job is saved on your device and shown to other players.

### Phones and tablets
Open the same link in the phone's browser and tap **Play on phone / tablet** (hold the device sideways; it goes full screen where the browser allows).
- **Move**: put your left thumb down anywhere on the left side and drag (floating joystick).
- **Look**: drag on the right side.
- **Buttons**: JUMP (hold against ladders/crates/trees to climb), RUN (with speed boots), DUCK (toggle), GRAB (shows when a prop is in reach; the monster uses it to pick hiders up, then it becomes THROW, and HEAD rips their head off), CATCH (monster; a quick tap on the screen works too).
- **Top bar**: MENU, PAINT, LIGHT, RADAR / FREEZE / GRENADE / CLOAK (when bought), READY (shop), MIC. Only the buttons you can use right now are shown.
- **Menus, the shop and the paint booth**: tap where you want to click, and drag over the mannequin to paint. In the booth: FILL, BRUSH, and the two spin buttons.
- The touch controls live in `public/js/touch.js`. They press the same keys the desktop controls use, so every game rule stays in `main.js`.

## Admin panel
Only the player named **leolove565** can be admin, and only with the admin password. The password is the
`ADMIN_KEY` environment variable on the server (on Render: the service, then **Environment**, then add
`ADMIN_KEY`). With no `ADMIN_KEY` set, a built-in password is used (only its hash is in the code); setting `ADMIN_KEY` replaces it. Anyone else who types that
name (or a name with "owner", "admin" or "moderator" in it) joins as "Player".

- The admin wears a gold **OWNER** tag over their head that everyone else can see. Only the server can turn it on, so nobody can fake it.

- Type `leolove565` as your name on the start screen: an **Admin password** box appears. The password is
  remembered on that device.
- The admin tools are the **ADMIN** tab of the menu. It opens any time, even mid-round (then the other tabs stay locked): **hold B** (VR; a quick tap of B is still paint), **O** (desktop), the **ADMIN** button (phone), or click the ADMIN tab when the menu is open.
- **PUSH** a player, or **PUSH EVERYONE**: shoves them up and away from you. Nobody gets hurt.
- **+100** gives a player 100 coins; **+100 COINS (ME)** gives them to you. They keep them like coins they earn.
- **Your speed**: 1x, 1.5x, 2x, 3x or 5x walking speed (just for you).
- **KILL** one player, or **KILL EVERYONE ELSE**. Their head comes off. In a round a hider becomes a ghost,
  and killing the monster ends the round (hiders win). In the lobby they get back up.
- **BAN** a player: they're thrown out and can't join again (blocked by device and by internet address).
  **UNBAN** lets them back in. The ban list is kept in memory, so a redeploy or restart clears it.
  Banning by internet address also blocks anyone else on the same Wi-Fi.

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
You get a permanent `https://your-game.onrender.com` link to share. Players use the same link on Quest, desktop, phone or tablet.
Friends can play privately by typing the same room code, or with `?room=yourcode` in the link.

## Project layout
```
server.js            game server: rooms, rounds, roles, timers, reveals, catch checks (authoritative)
public/index.html    menu page + Three.js import map
public/js/main.js    game loop, input, networking glue, HUD text
public/js/world.js   map loader, the farm map, sky/time of day, animated scenery, collision
public/js/maps/meta.mjs  map list: names, sizes, spawns, pick-up props (shared with the server)
public/js/maps/kit.js    building blocks for the newer maps (batching, buildings, cage, sky)
public/js/maps/hub.js    the Monkey Lobby (vote pads)
public/js/maps/jungle.js Jungle Ruins
public/js/maps/snow.js   Frosty Village
public/js/maps/backrooms-gen.mjs  the Backrooms maze generator (seeded; shared with the server)
public/js/maps/backrooms.js       the Backrooms geometry (walls, lights, doors, keys, traps)
public/js/escape.js  Escape mode in the browser: Stalkers, traps, key chimes, HUD text
escape.js            Escape mode on the server: Stalker AI, keys, doors, traps, escapes
public/js/lobby.js   lobby menu: map vote, shop, monkey customisation
public/js/props.js   shared colours, surface-detail shader + textures, organic-shape helper, prop models
public/js/items.js   pick-up props: disguises, leafy branch, decoy
public/js/avatar.js  paintable, animated monkey avatar, hats + accessories (+ the monster's head, grin and jaw)
public/js/paint.js   paint booth (mannequin, palette, colour picker)
public/js/hud.js     head-locked HUD + monster blindfold
public/js/lighting.js  flashlights + dark areas (shader patch on every material)
public/js/flashlight.js torches, visible beams
public/js/ui.js       radar, inventory panel, shop, scoreboard
public/js/fx.js       freeze beams, ice blocks, blind grenade
public/js/voice.js    proximity voice chat (WebRTC)
public/js/audio.js   synthesized sound effects
public/js/net.js     WebSocket client
```
Tuning values (timers, reveal interval, move distance, player limits) are in `CFG` at the top of `server.js`.

## Before opening it to the public
- **Safety:** public multiplayer games with strangers (especially kids) need a report/mute/block option, name filtering, and a plan for moderation. Meta's store also requires these.
- **Scale:** one Node server comfortably handles dozens of 10-player rooms. Add matchmaking (auto-fill public rooms) when traffic grows.
- **Store listing:** a WebXR game can be packaged as a PWA and submitted to the Meta Horizon Store. For a native app later, the same design ports to Unity + Photon/Normcore.
