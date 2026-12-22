# Ben Simulator

[![Ben at his gaming PC, raising a beer, next to the Ben Simulator title](public/cover.jpg)](https://owensjacob.github.io/Ben-Simulator/)

**[▶ Play it in your browser](https://owensjacob.github.io/Ben-Simulator/)**

A 3D life-sim built with [Three.js](https://threejs.org/). Ben is 39, works in IT, drives a blue sedan and lives with his parents. He loves computers, football, beer and Taco Bell. He hates spending money and physical labor, and he is afraid of women.

**Goal:** survive until Ben's 40th birthday (30 days) without getting fired or kicked out. Also, stay out of the lake.

## Controls

| Input | Action |
| --- | --- |
| W A S D | Walk / drive |
| Mouse | Look around (click the game to capture the mouse) |
| Mouse wheel | Zoom in and out |
| Shift | Jog (Ben complains) |
| Space | Jump on foot; handbrake and drift in the car |
| E | Interact, get in and out of the car |
| Q | Switch weapon / put it away; put the shovel down |
| Left click or F | Fire |
| M | Mute |
| Esc | Pause menu (settings, controls, restart) |

## What's in it

- **Needs:** Hunger, Bladder, Hygiene, Energy, Fun, Stress and Parents' Patience, plus Woman Anxiety, which rises whenever a woman is nearby.
- **Home:** Ben's bedroom with his gaming PC (including an 8-hour WoW session), the couch and TV for football, the fridge, a bathroom with a shower and toilet, laundry to put away, and Mom and Dad.
- **Chores:** Mom hands out a chore each morning, such as mowing the lawn or taking out the trash. Doing them keeps Ben housed. He grumbles throughout.
- **Work:** TechCorp IT on weekdays. Miss three shifts and Ben is fired.
- **The town:** a grid of streets with Taco Bell (counter or drive-thru), Mega Mart, a pizza place, a laundromat, a gym, a bank, a coffee shop, an arcade and a gun store. Every shop works on foot or from the car.
- **The blue sedan:** drive it anywhere in town, drift it round corners with the handbrake, and do not drive it into the lake.
- **The neighbors:** Hana and Yuki, who Ben is secretly in love with. They are the only women who don't make him anxious.
- **Odd jobs:** Hana and Yuki each have three paid jobs a day, from fixing the Wi-Fi to cleaning the gutters.
- **The hole:** grab the shovel behind the house and dig up the back yard, cell by cell, down to 8 m. Ben loves it, more so with a beer in him, and there are treasures in the dirt.
- **Mayhem:** pedestrians can be run over or shot (pistol, shotgun, RPG) and fly off as ragdolls. It costs Ben nothing and he finds it fun. They come back later.
- **Traffic:** other drivers circle the town, turning at junctions, stopping for Ben and honking at him, and pulling round anything stalled in the road. If a wreck can't be passed, the first driver stuck behind it noses up and shoves it to the kerb. Shoot a car and it smokes, then catches fire, then blows up; an RPG does it in one. Explosions set off cars nearby, and a tow truck comes to winch the burnt-out wrecks onto its lift and haul them off.
- **Street lamps:** hit one fast enough (or blow it up) and it folds over and goes dark. A while later the council's van turns up, puts out cones, and a worker welds it back up and gets the light going again. The van and the tow truck can be shot and blown up too; the council sends another one later.
- **Mailboxes and bins:** drive into them, run into them, shoot them or blow them up and they tumble across the lawn, spilling letters or rubbish. The council's crew comes round to stand them back up. Ben's own mailbox has a letter in it every day.
- **Climbing on cars:** Ben can jump up onto a car's bonnet, climb onto the roof and walk about on top. Stand on a moving car and he rides along.
- **Picket fences:** drive through one and that section bursts into flying pickets and rails that land scattered across the lawn. Explosions and runaway traffic smash them too, and the same crew comes to nail them back together.
- **Ambulance:** when somebody in town is killed, an ambulance arrives with its lights going, and a paramedic wheels a stretcher over, loads the body under a sheet and drives off. The ambulance can be blown up too.
- **Saving:** the game saves itself every minute and whenever you leave the page. **Continue** on the title screen picks up where you left off, and the pause menu has **Save game** and **Load last save**. Saves are kept in your browser's local storage, so they stay on that browser and computer.
- **Easter eggs:** six garden gnomes are hidden around town. There is also the Konami code, and a few words you can just type.
- **The edge of town:** mountains, woods and a lake surround the town. Ben won't go further; that would be too far from home. The lake drowns him.
- **Endings:** the game over screen says what went wrong, offers a tip on what Ben could do better, and shows the run's stats.
- **Weather:** clear, partly cloudy, overcast, rain, thunderstorms and fog roll through a few times a day. Rain soaks the streets until they shine and puddle, thunder rumbles after the lightning, and fog swallows the mountains.
- **Light:** the sun and moon move across a sky with drifting clouds. After dark the street lamps, porch lights, shop fronts and the windows of every house come on, and people's lights go out at their own bedtimes. The sedan has working headlights and brake lights.
- **The lake:** it reflects the shore, the mountains and the sky, ripples in the wind, glints in the sun, laps at the beach and rings with raindrops.
- **Sound:** all sound effects and both music tracks (indoors and out in town) are synthesized in the browser.

## Running it locally

```powershell
npm install
```

```powershell
npm run dev
```

Then open the URL Vite prints (http://localhost:5173 by default). `npm run build` makes a static build in `dist/`. Pushing to `main` builds and deploys the game to GitHub Pages.

## Code layout

- `src/main.js`: renderer, input, camera, player and car movement, NPCs, weapons, main loop
- `src/game.js`: game state, time, needs, chores, work, shops and every menu
- `src/world.js`: the town, the house interior, the edge of town, colliders and interaction spots
- `src/models.js`: procedural models for Ben, other people, the sedan, weapons and props
- `src/textures.js`: generated surface textures
- `src/water.js`: the lake shader and its mirror reflection
- `src/weather.js`: clouds, rain, fog, lightning and the weather schedule
- `src/traffic.js`: traffic cars, their driving, damage, fire, smoke and explosions
- `src/services.js`: knock-over street lamps, the repair crew, the tow truck and the ambulance
- `src/fences.js`: picket fences that smash apart
- `src/save.js`: saving and loading
- `src/props.js`: mailboxes and wheelie bins that can be knocked flying
- `src/eggs.js`: easter eggs
- `src/lights.js`: the town's night lights (a pool of real lights moved to the lamps nearest the camera)
- `src/wind.js`: wind sway for trees, shrubs and grass
- `src/batch.js`: merges static scenery into a few meshes so the town stays fast to draw
- `src/audio.js`: synthesized sound effects and music
- `src/ui.js`: HUD, popups, speech bubbles, menus and the end screen
- `src/pause.js`: pause menu and settings
- `src/keys.js`: key pictures and the controls list
- `src/lines.js`: Ben's voice lines
- `public/cover.jpg`: cover art, also used for link previews
