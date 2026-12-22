# Ben Simulator

A 3D browser life-sim built with [Three.js](https://threejs.org/).

Ben is 39. He works in IT, drives a blue sedan, and lives with his parents. He loves computers, football, beer and Taco Bell. He hates spending money, physical labor, and — above all — talking to women.

**Goal:** survive 30 days until Ben's 40th birthday without getting fired (3 missed workdays) or kicked out (Parents' Patience hits zero).

## Running it

```powershell
npm install
npm run dev
```

Then open the URL Vite prints (http://localhost:5173 by default). `npm run build` makes a static build in `dist/`.

## Controls

| Key | Action |
| --- | --- |
| WASD / arrows | Walk (camera-relative) or drive |
| Shift | Jog (Ben complains) |
| Mouse drag / wheel | Orbit / zoom the camera |
| E | Interact, get in and out of the car |
| Space | Brake (in the car) |
| Esc | Close a menu |

## What's in it

- **Needs:** Hunger, Energy, Fun, Stress, Parents' Patience, plus Woman Anxiety that only shows up when it's needed.
- **The house:** gaming PC, the couch and TV (football is on Sunday 1–8 PM and Monday and Thursday 8–11 PM), the fridge (beer, leftovers, frozen burritos), Ben's bed, Mom and Dad.
- **Chores:** Mom hands out a chore at 8 AM (mow the lawn or take out the trash), due at 6 PM. Physical labor drains energy, raises stress and makes Ben grumble.
- **Work:** TechCorp IT, weekdays 8 AM–5 PM, $31/hr.
- **Taco Bell:** the counter (a woman takes your order, which is terrifying) or the drive-thru (a voice in a speaker, which is manageable). Taco Bell doesn't count as spending money.
- **Mega Mart:** upgrades and supplies, but every purchase sends Ben into an argument with himself and costs him stress.
- **Women** walk the sidewalks. Being near them raises anxiety; if it maxes out, Ben panics and power-walks away.
- **Beer:** fun and less stress, but Ben won't drive for 2 hours after one.

## Code layout

- `src/main.js` — renderer, input, player and car movement, camera, NPCs, main loop
- `src/game.js` — game state, time, needs, chores, work, shops and every interaction
- `src/world.js` — builds the town, house interior, colliders and interaction spots
- `src/models.js` — low-poly builders for Ben, NPCs, the sedan and props
- `src/ui.js` — HUD, toasts, menus and fades
