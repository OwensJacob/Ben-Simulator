// Game rules: time, needs, chores, work, shopping and every interaction Ben can perform.
import * as UI from './ui.js';
import { sfx } from './audio.js';
import { line } from './lines.js';
import { keysHTML } from './keys.js';

export const MIN_PER_SEC = 2.5; // game minutes per real second (a day ≈ 9.6 real minutes)
export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export const S = {
  minutes: 9 * 60,
  day: 0, // Sunday
  dayCount: 1,
  daysTo40: 30,
  fullness: 60,
  bladder: 55,
  hygiene: 60,
  energy: 80,
  fun: 50,
  stress: 25,
  patience: 80,
  anxiety: 0,
  money: 400,
  beers: 6,
  burritos: 0,
  buzz: 0, // minutes until Ben will drive again
  leftovers: 0,
  chore: null, // { type: 'mow' | 'trash', deadline }
  workedToday: false,
  missedWork: 0,
  strikesFixed: true,
  choresDone: 0,
  spent: 0,
  earned: 0, // from the neighbors and from the hole
  dug: 0, // spadefuls
  found: {}, // one-off treasures already dug up
  jobsDone: 0,
  upgrades: { keyboard: false, chair: false, mower: false },
  weapons: { pistol: false, shotgun: false, rpg: false },
  over: false,
};

let api; // provided by main: world, player helpers
export function init(a) { api = a; }

const clamp = (v, a = 0, b = 100) => Math.max(a, Math.min(b, v));
export function addStat(k, v) { S[k] = clamp(S[k] + v); }
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

export const isWeekday = () => S.day >= 1 && S.day <= 5;
export function footballOn() {
  const h = S.minutes / 60;
  if (S.day === 0) return h >= 13 && h < 20;
  if (S.day === 1 || S.day === 4) return h >= 20 && h < 23;
  return false;
}
export function fmtTime(m) {
  const h = Math.floor(m / 60) % 24;
  const mm = String(Math.floor(m % 60)).padStart(2, '0');
  return `${((h + 11) % 12) + 1}:${mm} ${h < 12 ? 'AM' : 'PM'}`;
}
const fmtDur = (m) => (m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`);

// ---------------- Time ----------------
let accum = 0;
let grumbleCd = 4;
let meltdownPending = false;

export function tick(dt) {
  accum += dt * MIN_PER_SEC;
  while (accum >= 1 && !S.over) {
    accum -= 1;
    minute(false);
  }
  if (S.stress >= 100 && !meltdownPending && !S.over) {
    meltdownPending = true;
    UI.fade(() => {
      skip(120);
      S.stress = 55;
      addStat('fun', -10);
      meltdownPending = false;
      UI.toast('Ben had a meltdown and stared at the wall for two hours.', 'bad');
    });
  }
}

function skip(mins, sleeping = false) {
  for (let i = 0; i < mins && !S.over; i++) minute(sleeping);
}

function minute(sleeping) {
  if (sleeping) {
    addStat('energy', 0.2);
    addStat('fullness', -0.012);
    addStat('stress', -0.03);
  } else {
    addStat('fullness', -0.035);
    addStat('energy', -0.025);
    addStat('fun', -0.07);
    if (S.fullness < 15) addStat('stress', 0.05);
    if (S.fun < 15) addStat('stress', 0.04);
    if (S.energy < 10) addStat('stress', 0.04);
  }
  addStat('patience', -0.0012); // under 2 points a day on its own
  addStat('bladder', sleeping ? -0.012 : -0.035);
  addStat('hygiene', -0.02);
  if (S.bladder < 15) addStat('stress', 0.08);
  if (S.hygiene < 20) addStat('patience', -0.006); // Mom can smell him from the kitchen
  if (S.bladder <= 0 && !S.over) {
    S.bladder = 60;
    S.hygiene = 0;
    addStat('stress', 25);
    addStat('patience', -4);
    if (!sleeping) UI.toast('Ben did not make it to the bathroom. This is the worst day of his life (so far).', 'bad');
    else UI.toast('Ben wet the bed. He is 39.', 'bad');
  }
  if (S.buzz > 0) S.buzz--;

  S.minutes++;
  if (S.minutes >= 1440) {
    S.minutes = 0;
    newDay();
  }
  const m = S.minutes;
  if (m === 8 * 60) assignChore();
  if (S.chore && m > S.chore.deadline && (m - S.chore.deadline) % 60 === 0) {
    addStat('patience', -3);
    if (!sleeping) sfx.nag();
    if (!sleeping) UI.toast(`Mom: "BENJAMIN! ${CHORES[S.chore.type].nag}"`, 'mom');
  }
  if (isWeekday() && m === 17 * 60 && !S.workedToday) {
    S.missedWork++;
    addStat('stress', 12);
    UI.toast(`Boss email: "Missed you today, Ben." (${S.missedWork}/3 strikes)`, 'bad');
    if (S.missedWork >= 3) return gameOver('Fired.', 'Ben skipped three shifts at TechCorp. Mom found out from Linda at church. It was not a good dinner.', 'fired');
  }
  if (S.patience <= 0) gameOver('Kicked out.', "His parents' patience ran out. Ben now lives in the blue sedan, which, to be fair, is close to Taco Bell.", 'kicked');
}

function newDay() {
  S.day = (S.day + 1) % 7;
  S.dayCount++;
  S.daysTo40--;
  S.workedToday = false;
  S.leftovers = 0;
  if (S.dayCount % 3 === 1) api.world.regrowGrass();
  api.reviveNeighbors(); // nobody on this street stays dead past breakfast
  // Ben's clothes find their way back onto the floor overnight.
  if (api.player.carrying !== 'laundry') { api.world.laundry.visible = true; api.world.shelfClothes.visible = false; }
  if (S.daysTo40 <= 0) {
    gameOver('Happy 40th Birthday, Ben!', `Ben made it to 40 without moving out, getting fired, or speaking to a woman. He did ${S.choresDone} chores and spent $${S.spent.toFixed(2)}, which still haunts him.`, 'win');
  }
}

const ADVICE = {
  fired: [
    'Show up to work. It is four hours of telling people to restart their computers. Ben can do that in his sleep, and has.',
    'TechCorp is two doors down from Taco Bell. Go on a weekday before 5, clock in, reward yourself with a Crunchwrap.',
    'Three strikes and he is out. One shift a weekday keeps the boss emails away.',
    'A job is like a raid: nobody enjoys it, but you still have to turn up or you get kicked from the guild.',
  ],
  kicked: [
    'Do the chore Mom asks for before the deadline. The lawn does not mow itself, however hard Ben stares at it.',
    'Flowers from Mega Mart are $12. Being homeless costs more. Do the maths, Ben.',
    'Shower occasionally. Mom can smell him from the kitchen, and it is costing him patience.',
    'Chores done without being asked earn extra patience. Yes, voluntarily. Yes, really.',
    'Stop asking Dad for loans and start taking out the trash.',
  ],
  drowned: [
    'Stay out of the lake. Ben cannot swim. Ben can barely bathe.',
    'The dock is safe. The water is not. This was explained on the sand, by Ben, to Ben.',
    'Water is for showers, and even those are optional. Turn around at the beach next time.',
    'If the ground turns blue and shiny, that is not a road.',
  ],
  win: [
    'Honestly? Nothing. This is peak Ben. Maybe say hello to Hana next year.',
    'He could have spent less. He will tell you so himself, at length.',
    'Forty years old, still in his childhood bedroom, zero regrets. Do it again, but faster.',
  ],
};

/** End the game: what happened, and what Ben might try next time. `kind`: fired | kicked | drowned | win. */
export function gameOver(title, why, kind = 'kicked') {
  if (S.over) return;
  S.over = true;
  const days = S.dayCount;
  UI.endScreen({
    win: kind === 'win',
    title,
    why,
    advice: pick(ADVICE[kind] ?? ADVICE.kicked),
    stats: [
      [`Day ${days}`, kind === 'win' ? 'made it' : `of 30 · ${S.daysTo40} to go`],
      [String(S.choresDone), S.choresDone === 1 ? 'chore done' : 'chores done'],
      [`$${S.spent.toFixed(2)}`, 'spent (he remembers every cent)'],
      [String(S.hits ?? 0), (S.hits ?? 0) === 1 ? 'pedestrian flattened' : 'pedestrians flattened'],
      [`${(S.dug * 0.5).toFixed(0)} m³`, 'of back yard dug up'],
    ],
  });
}

// ---------------- Chores ----------------
const CHORES = {
  mow: {
    ask: 'Mom: "Ben, honey, the lawn needs mowing. Before 6, please!"',
    nag: 'The LAWN!',
    help: 'Mom: "The mower\'s by the side of the house. Just push it over the grass, honey."',
    what: () => `Mow the lawn (${Math.round((1 - api.world.grassLeft()) * 100)}% done)`,
  },
  trash: {
    ask: 'Mom: "Take the trash out to the curb today, sweetie."',
    nag: 'The TRASH!',
    help: 'Mom: "The bag\'s by the fridge. The bin is at the end of the driveway."',
    what: () => 'Take the trash out to the bin',
  },
  laundry: {
    ask: 'Mom: "Benjamin, your clothes are all over your floor again. Put them away!"',
    nag: 'Your CLOTHES!',
    help: 'Mom: "They\'re in a heap on your bedroom floor. The shelf is right there by the wall."',
    what: () => 'Put your clothes away on the shelf',
  },
};

export function assignChore() {
  if (S.chore) return;
  let type = 'trash';
  if (api.world.grassLeft() > 0.5) type = 'mow';
  else if (api.world.laundry.visible && S.dayCount % 2 === 0) type = 'laundry';
  S.chore = { type, deadline: 18 * 60 };
  if (type === 'trash') api.world.trashBag.visible = true;
  UI.toast(CHORES[type].ask, 'mom');
}

function completeChore() {
  const type = S.chore?.type;
  S.chore = null;
  S.choresDone++;
  sfx.done();
  addStat('patience', 20);
  addStat('stress', 5);
  UI.toast(pick(['Mom: "Thank you, sweetie! See, that wasn\'t so bad."', 'Mom: "My hero!"', 'Dad: "Nice work, son. Grab a beer, you earned it."']), 'mom');
  UI.toast(`Ben: "${line('choreDone')}"`);
}

// ---------------- The hole ----------------
const SHOVEL_LINES = ['Oh yes. Hello, old friend.', 'Now THIS is the only exercise I respect.', 'Time to dig a hole. No reason. The best reason.', 'A man, a shovel, a yard. Perfect.'];
export const shovelLine = () => pick(SHOVEL_LINES);
const DIG_LINES = [
  'Look at that. That is a HOLE.',
  'Deeper. It has to be deeper.',
  'This is not labor. This is a calling.',
  'I could do this all day. I might.',
  'Every hole is a little bit of nothing that I made.',
  'Mom says it is a hazard. Mom does not understand holes.',
  'IT is fine. But have you ever dug a really good hole?',
  'Nice clean edges. Beautiful.',
  'If I keep going I will reach the neighbors. From below. Too far. Stop there.',
];
const BEER_DIG_LINES = ['Beer and a hole. This is the life.', 'Beer makes the dirt lighter. That is science.', 'I dig better with a buzz. Everyone says so. I say so.'];
/** Things in the dirt. `min` is the depth in metres they start turning up at; `once` ones are unique. */
const TREASURES = [
  { w: 6, min: 0.5, text: 'a bottle cap. Into the collection it goes.', fun: 2 },
  { w: 5, min: 0.5, text: 'a handful of old coins', money: [3, 12] },
  { w: 3, min: 0.5, text: 'a worm. Ben names him Gary and puts him back.', fun: 4 },
  { w: 4, min: 1, text: 'a can of beer from 1997. Still cold, somehow. He drinks it.', fun: 8, buzz: 60 },
  { w: 3, min: 1, key: 'ring', text: "Dad's wedding ring, missing since 2004", patience: 15, say: 'Dad: "You FOUND it? Son, I told your mother a raccoon took it. Keep digging."', who: 'mom' },
  { w: 3, min: 1.5, key: 'n64', text: 'a Nintendo 64 cartridge. It still has his save file on it.', money: [45, 45], fun: 8 },
  { w: 3, min: 2, key: 'capsule', text: 'the time capsule he buried in 1998. The holographic card is in there.', money: [80, 80], fun: 6 },
  { w: 2, min: 2.5, text: 'a fossil. Possibly a dinosaur. Possibly a chicken.', money: [60, 140] },
  { w: 2, min: 3, key: 'fibre', text: "the cable company's fibre line. The whole street just lost internet.", stress: 12, patience: -5, bad: true },
  { w: 2, min: 3.5, text: 'an old jar of silver dollars', money: [90, 160] },
  { w: 2, min: 5, key: 'chest', text: 'a PIRATE CHEST. In a suburban back yard. Do not ask questions.', money: [500, 500], fun: 20 },
  { w: 1, min: 6, key: 'gpu', text: 'a graphics card, mint, still in its anti-static bag. The hole provides.', fun: 30, stress: -20 },
];

/** Called when a spadeful comes out. `depth` is how deep that spot now is, or null if it could not be dug. */
export function dug(depth) {
  if (depth == null) return;
  const buzzed = S.buzz > 0;
  S.dug++;
  addStat('energy', buzzed ? -0.5 : -0.9);
  addStat('hygiene', -0.7);
  addStat('fun', buzzed ? 3.5 : 2.2);
  addStat('stress', buzzed ? -2 : -1.2);
  if (S.dug === 1) UI.toast('Ben loves digging holes. Nobody knows why. Ben does not know why.');
  if (S.dug === 12) UI.toast('Mom: "Benjamin! What are you doing to my yard?!"', 'mom');
  if (S.dug === 13) UI.toast('Dad: "Leave him, Carol. He\'s outside. He\'s moving. Let the boy dig."');
  if (S.dug === 150) UI.toast('Mom: "It is a very nice hole, sweetie. Please stop."', 'mom');
  if (S.dug % 7 === 0) UI.toast(`Ben: "${pick(buzzed && Math.random() < 0.5 ? BEER_DIG_LINES : DIG_LINES)}"`);

  // Deeper dirt is richer.
  if (Math.random() > Math.min(0.3, 0.07 + depth * 0.03)) return;
  const pool = TREASURES.filter((t) => depth >= t.min && !(t.key && S.found[t.key]));
  let roll = Math.random() * pool.reduce((sum, t) => sum + t.w, 0);
  const t = pool.find((item) => (roll -= item.w) < 0);
  if (!t) return;
  if (t.key) S.found[t.key] = true;
  const cash = t.money ? Math.round(t.money[0] + Math.random() * (t.money[1] - t.money[0])) : 0;
  if (cash) { S.money += cash; S.earned += cash; }
  if (t.fun) addStat('fun', t.fun);
  if (t.stress) addStat('stress', t.stress);
  if (t.patience) addStat('patience', t.patience);
  if (t.buzz) S.buzz = Math.max(S.buzz, 0) + t.buzz;
  if (t.bad) sfx.bump(); else sfx.loot();
  UI.toast(`⛏️ Ben dug up ${t.text}${cash ? ` Worth $${cash}.` : ''}`, t.bad ? 'bad' : 'good');
  if (t.say) UI.toast(t.say);
}

// ---------------- Odd jobs for the neighbors ----------------
/** `it` jobs are the kind Ben is good at; the rest are physical. Pay is what she insists on. */
const NEIGHBOR_JOBS = [
  { key: 'wifi', label: 'Fix her Wi-Fi', mins: 40, pay: 35, it: true, done: 'Ben fixed the Wi-Fi. It was unplugged. He took forty minutes so it would look hard.' },
  { key: 'pc', label: 'Set up her new computer', mins: 90, pay: 60, it: true, done: 'Ben set up the computer and removed eleven toolbars it somehow already had.' },
  { key: 'printer', label: 'Make her printer work', mins: 60, pay: 45, it: true, stress: 8, done: 'Ben defeated the printer. Nobody defeats a printer. It will be back.' },
  { key: 'phone', label: 'Move her photos to her new phone', mins: 30, pay: 25, it: true, done: 'Ben moved 14,000 photos. He did not look at any of them. He looked at one. It was a cat.' },
  { key: 'mow', label: 'Mow her lawn', mins: 90, pay: 50, done: 'Ben mowed a lawn that was not even his. Voluntarily. For her.' },
  { key: 'groceries', label: 'Carry her groceries in', mins: 20, pay: 15, done: 'Ben carried every bag in one trip. His arms will never forgive him.' },
  { key: 'gutters', label: 'Clean out her gutters', mins: 120, pay: 70, done: 'Ben cleaned the gutters. He was on a ladder. He does not want to talk about the ladder.' },
  { key: 'couch', label: 'Move her couch upstairs', mins: 60, pay: 55, done: 'Ben got the couch up the stairs. He said "pivot" and nobody laughed. Worth it anyway.' },
  { key: 'weeds', label: 'Pull the weeds in her garden', mins: 75, pay: 40, done: 'Ben pulled weeds for over an hour. Some of them were probably flowers.' },
  { key: 'fence', label: 'Paint her fence', mins: 150, pay: 85, done: 'Ben painted the fence. And his shoes. And, somehow, the back of his neck.' },
];
const JOB_THANKS = ['Thank you so much, Ben! You\'re a lifesaver!', 'You\'re the best, Ben! Here, I insist.', 'I don\'t know what I\'d do without you next door!', 'Ben, you\'re amazing! Take it, please!'];

/** What the save needs from here: the stats, and which of today's jobs are done for each neighbor. */
export function saveState() {
  const jobs = {};
  for (const n of api.world.npcs) if (n.friendly && n.jobsDay === S.dayCount) jobs[n.name] = n.jobs.map((j) => j.done);
  return { S: JSON.parse(JSON.stringify(S)), jobs };
}
export function loadState(d) {
  Object.assign(S, d.S);
  // Saves from before the 5 PM fix counted worked shifts as missed: wipe those strikes once.
  if (!d.S.strikesFixed) { S.missedWork = 0; S.strikesFixed = true; }
  S.over = false;
  S.anxiety = 0;
  for (const n of api.world.npcs) {
    const done = d.jobs?.[n.name];
    if (n.friendly && done) jobsFor(n).forEach((j, i) => { j.done = !!done[i]; });
  }
}

/** Each neighbor has three jobs a day, picked from the day and her name so they stay put. */
function jobsFor(n) {
  if (n.jobsDay !== S.dayCount) {
    n.jobsDay = S.dayCount;
    const start = (S.dayCount * 3 + [...n.name].reduce((sum, ch) => sum + ch.charCodeAt(0), 0)) % NEIGHBOR_JOBS.length;
    n.jobs = [0, 3, 7].map((step) => ({ job: NEIGHBOR_JOBS[(start + step) % NEIGHBOR_JOBS.length], done: false }));
  }
  return n.jobs;
}

function neighborJobsMenu(n) {
  const jobs = jobsFor(n);
  const left = jobs.filter((j) => !j.done);
  UI.menu(`Help ${n.name}`, left.length ? `${n.name}: "Oh! Actually, if you have time... I'll pay you, of course!"` : `${n.name}: "You've done everything, Ben! Come back tomorrow, okay?"`, jobs.map((j) => {
    const { job } = j;
    const tired = !job.it && S.energy < 20;
    return {
      label: j.done ? `${job.label} ✓` : `${job.label} · +$${job.pay}`,
      sub: j.done ? 'Done for today' : tired ? 'Ben is too tired for physical work' : `${fmtDur(job.mins)} · ${job.it ? 'IT work: Fun +' : 'Physical labor: Energy −− · Hygiene −'}`,
      disabled: j.done || tired,
      act: () => activity(job.mins, () => {
        j.done = true;
        S.jobsDone++;
        S.money += job.pay;
        S.earned += job.pay;
        n.chatAt = S.dayCount * 1440 + S.minutes;
        if (job.it) {
          addStat('fun', 10);
          addStat('energy', -job.mins / 20);
          addStat('stress', job.stress ?? -4);
        } else {
          addStat('energy', -job.mins / 5);
          addStat('hygiene', -job.mins / 6);
          addStat('stress', job.mins / 15);
          addStat('fun', 5); // she was there
        }
        sfx.buy();
        api.swoon();
        UI.toast(`${n.name}: "${pick(JOB_THANKS)}" (+$${job.pay})`, 'good');
        if (!job.it) UI.toast(`Ben: "${pick(['I would have done it for free. I would have PAID.', 'Physical labor. For her. I contain multitudes.', 'My back is ruined and I have never been happier.'])}"`);
      }, job.done),
    };
  }));
}

const GRUMBLES = [
  'Ugh. My back.',
  "This is basically cardio. I didn't sign up for cardio.",
  'I could be gaming right now.',
  'Who even needs grass? Gravel. We should get gravel.',
  'Is this what sweating feels like?',
  'My legs were built for sitting.',
  'I work in IT. My hands are for keyboards.',
  "If Dad wanted a lawn, he shouldn't have had a son.",
  'I have a degree. Sort of. Online.',
  'There has to be a robot for this.',
  'My smartwatch thinks I am being attacked.',
  'This is unpaid labor. I am being unpaid.',
  'Every step is a step I will never get back.',
  'I am sweating in places I did not know I had.',
];

/** Called every frame while Ben is doing physical labor. */
export function labor(dt, kind) {
  const ease = kind === 'mower' && S.upgrades.mower ? 0.5 : 1;
  addStat('energy', -0.3 * dt * ease);
  addStat('hygiene', -0.25 * dt); // sweat
  addStat('stress', 0.35 * dt * ease);
  grumbleCd -= dt;
  if (grumbleCd <= 0) {
    grumbleCd = 6 + Math.random() * 5;
    UI.toast(`Ben: "${pick(GRUMBLES)}"`);
  }
}

export function grassCut() {
  if (S.chore?.type === 'mow' && api.world.grassLeft() === 0) {
    api.dropCarried(true);
    completeChore();
  }
}

// ---------------- Activities ----------------
function activity(mins, apply, text, sleeping = false) {
  UI.fade(() => {
    skip(mins, sleeping);
    if (S.over) return;
    apply();
    if (text) UI.toast(text);
  });
}

/** Reluctant purchase: Ben argues with himself before any money leaves his wallet. */
function reluctantBuy(item, onBuy) {
  if (S.money < item.price) {
    UI.toast(`Ben can't afford that. Secretly relieved.`);
    return;
  }
  UI.menu(`$${item.price.toFixed(2)}?!`, `Ben: "${item.whine}"`, [
    {
      label: 'Ugh... fine. Buy it.',
      sub: 'Stress + · Fun −',
      act: () => {
        sfx.buy();
        S.money -= item.price;
        S.spent += item.price;
        addStat('stress', clamp(item.price / 10, 3, 25));
        addStat('fun', -4);
        onBuy();
        UI.toast(`Ben paid $${item.price.toFixed(2)}. He'll be thinking about it for weeks.`, 'bad');
      },
    },
  ], 'Put it back. Walk away.');
}

function pcMenu() {
  const kb = S.upgrades.keyboard ? 1.4 : 1;
  UI.menu("Ben's Battlestation", 'RGB on. Reality off.', [
    {
      label: 'Play video games', sub: '1 hr · Fun ++ · Stress −',
      act: () => activity(60, () => { addStat('fun', 25 * kb); addStat('energy', S.upgrades.chair ? -3 : -8); addStat('stress', -10); },
        pick(['Ben went 14-2 and only rage-quit twice.', 'Ben got called a slur by a 12-year-old. Classic.', 'Ben carried his team. As usual. Nobody noticed.'])),
    },
    {
      label: 'Play WoW', sub: '8 hr · Fun MAX · Stress −−− · everything else suffers',
      act: () => api.playWoW(() => activity(480, () => { S.fun = 100; addStat('stress', -35); addStat('energy', S.upgrades.chair ? -4 : -12); addStat('hygiene', -10); },
        pick([
          'Eight hours later: one raid cleared, zero loot for Ben. He regrets nothing.',
          '"Just one more quest" turned into eight hours. Ben\'s guild thinks he is 22.',
          'Ben wiped on the same boss for six hours, then got the mount. Best day of his year.',
          'Ben emerged blinking. The sun has moved. His guildmates are the only people who understand him.',
        ]))),
    },
    {
      label: 'Browse tech forums', sub: '30 min · Fun + · Stress −',
      act: () => activity(30, () => { addStat('fun', 10 * kb); addStat('stress', -6); }, 'Ben corrected a stranger about RAM timings. Feels good.'),
    },
    {
      label: 'Spec out a dream PC build', sub: '1 hr · Fun + · will never actually buy it',
      act: () => activity(60, () => { addStat('fun', 16); addStat('stress', -8); }, 'A $4,200 build. He will never buy it. That is the fun part.'),
    },
    {
      label: "Fix Mom's computer (again)", sub: "30 min · Parents' Patience + · Fun −",
      act: () => activity(30, () => { addStat('patience', 10); addStat('fun', -5); }, 'Mom "deleted the internet" again. Ben restored the desktop icon. Hero.'),
    },
  ]);
}

function couchMenu() {
  const opts = [];
  if (footballOn()) {
    opts.push({
      label: 'Watch the football game', sub: `2 hr · Fun +++ · Stress −${S.buzz > 0 ? ' · beer bonus!' : ''}`,
      act: () => api.watchTV(true, () => activity(120, () => { addStat('fun', 32 + (S.buzz > 0 ? 15 : 0)); addStat('stress', -18); addStat('patience', 3); },
        pick(['TOUCHDOWN! Ben and Dad yelled at the TV together. Bonding.', 'Ben explained the whole defensive scheme to nobody.', 'A missed field goal. Ben has never been more personally betrayed.']))),
    });
  } else {
    opts.push({
      label: 'Watch sports highlights', sub: '1 hr · Fun +',
      act: () => api.watchTV(false, () => activity(60, () => { addStat('fun', 10); addStat('stress', -4); }, 'Ben watched the same highlight 9 times.')),
    });
    opts.push({ label: 'When is the next game?', sub: 'Sun 1–8 PM · Mon & Thu 8–11 PM', disabled: true });
  }
  opts.push({
    label: 'Nap on the couch', sub: '1 hr · Energy +',
    act: () => activity(60, () => {}, 'Ben woke up with the remote stuck to his face.', true),
  });
  UI.menu('The Couch', footballOn() ? '🏈 THE GAME IS ON' : 'Imprinted with the exact shape of Ben.', opts);
}

function showerMenu() {
  UI.menu('The Shower', S.hygiene < 25 ? 'It is time. It has been time for a while.' : 'One bottle: shampoo, conditioner AND body wash.', [
    {
      label: 'Take a shower', sub: '15 min · Hygiene +++ · Stress −',
      act: () => api.shower(() => activity(15, () => { S.hygiene = 100; addStat('stress', -8); addStat('energy', 4); },
        pick(['Ben is clean. He used the 3-in-1 on everything.', 'Ben sang the entire halftime show in there.', 'Ben stood under the water thinking about RAM prices for ten minutes.']))),
    },
  ]);
}

function toiletMenu() {
  const urgent = S.bladder < 25;
  UI.menu('The Toilet', urgent ? 'Not a moment too soon.' : "Ben's second office.", [
    {
      label: 'Poop', sub: `${urgent ? '15' : '30'} min · Bladder +++ · Stress − · Fun +`,
      act: () => api.poop(() => activity(urgent ? 15 : 30, () => { S.bladder = 100; addStat('stress', -6); addStat('fun', 6); addStat('hygiene', -4); },
        pick(['Ben read three whole forum threads in there.', 'Ben emerged a new man. Light a candle.', 'Mom knocked twice. Ben said "OCCUPIED" both times.']))),
    },
  ]);
}

const NEIGHBOR_CHAT = {
  Hana: [
    'Hana showed Ben her new drawing tablet. He explained the drivers for ten minutes. She listened to all of it.',
    'Hana asked what games Ben plays. He said "a few". He has 9,000 hours in one of them.',
    'Hana laughed at Ben\'s joke. He will replay this moment for a decade.',
  ],
  Yuki: [
    'Yuki asked Ben to look at her router. It was unplugged. She called him a genius anyway.',
    'Yuki said she likes football too. Ben forgot every team name he has ever known.',
    'Yuki said "see you tomorrow, Ben." Tomorrow cannot come fast enough.',
  ],
};

const DEAD_CHAT = [
  (n) => `Ben tells ${n} about his raid schedule for twenty minutes. She does not interrupt once. Best conversation he has ever had.`,
  (n) => `Ben explains the difference between RAM and storage. ${n} listens with unusual patience.`,
  (n) => `Ben asks ${n} about her day. She has had a rough one. He fills the silence with football stats.`,
  (n) => `Ben sits beside ${n} and talks about Taco Bell's menu changes since 2009. No objections raised.`,
];
function deadNeighborMenu(n) {
  const d = n.down;
  UI.menu(n.name, 'She is lying very still. Ben has never felt this confident around her.', [
    {
      label: `Talk to ${n.name} anyway`, sub: d.talked ? 'You have said everything there is to say' : '20 min · Fun + · Stress −',
      disabled: d.talked,
      act: () => activity(20, () => { d.talked = true; addStat('fun', 10); addStat('stress', -10); }, pick(DEAD_CHAT)(n.name)),
    },
    {
      label: 'Tell her how you feel', sub: d.confessed ? 'Already done. It went great.' : 'Finally. No pressure.',
      disabled: d.confessed,
      act: () => {
        d.confessed = true;
        addStat('fun', 15);
        addStat('stress', -25);
        api.swoon();
        UI.toast(`Ben: "${n.name}, I have loved you since you moved in. ...You don't have to say anything."`);
        UI.toast(pick(['She does not say anything. Ben takes this as a maybe.', 'That went better than every rehearsal in the mirror.', 'No rejection. Ben is counting it as a win.']));
      },
    },
    {
      label: 'Check for a pulse', sub: 'Just to be sure',
      act: () => UI.toast(`Ben: "${pick(['Nothing. Well. She will be fine by morning. She always is.', 'I am in IT, not medicine. But no.', 'Have you tried turning her off and on again? ...Too soon.', 'This is exactly why I do not go outside.'])}"`),
    },
  ], 'Back away slowly');
}

function neighborMenu(n) {
  const recent = S.dayCount * 1440 + S.minutes - n.chatAt < 180;
  UI.menu(n.name, `Ben's neighbor. He is completely calm around her. Suspiciously calm.`, [
    {
      label: recent ? 'You just talked. Play it cool.' : `Talk to ${n.name}`, sub: recent ? 'Try again in a few hours' : '20 min · Fun ++ · Stress −−',
      disabled: recent,
      act: () => activity(20, () => {
        n.chatAt = S.dayCount * 1440 + S.minutes;
        addStat('fun', 18);
        addStat('stress', -15);
        api.swoon();
      }, pick(NEIGHBOR_CHAT[n.name])),
    },
    {
      label: 'Ask if she needs a hand with anything', sub: `Odd jobs for cash · ${jobsFor(n).filter((j) => !j.done).length} left today`,
      act: () => neighborJobsMenu(n),
    },
    {
      label: 'Tell her how you feel', sub: 'Absolutely not',
      act: () => UI.toast(`Ben: "${pick(['(...Nope. Maybe when I\'m 40.)', '(The words are RIGHT THERE. They will stay there.)', `"So, uh. Nice... siding." (Nailed it.)`])}"`),
    },
  ]);
}

function bedMenu() {
  const m = S.minutes;
  const canSleep = m >= 20 * 60 || m < 6 * 60 || S.energy < 30;
  UI.menu("Ben's Bed", 'Same twin bed since 1998.', [
    {
      label: 'Sleep until 7 AM', sub: canSleep ? 'Energy +++' : 'Not tired yet (after 8 PM, or when exhausted)', disabled: !canSleep,
      act: () => {
        const mins = ((7 * 60 - S.minutes) + 1440) % 1440;
        activity(mins, () => {}, 'Ben slept like a 39-year-old: badly, but for a long time.', true);
      },
    },
    { label: 'Nap', sub: '1 hr · Energy +', act: () => activity(60, () => {}, 'A strategic nap.', true) },
  ]);
}

function fridgeMenu() {
  UI.menu('The Fridge', `${S.beers} beer${S.beers === 1 ? '' : 's'} · ${S.burritos} frozen burrito${S.burritos === 1 ? '' : 's'}`, [
    {
      label: 'Crack open a beer', sub: S.beers > 0 ? 'Fun + · Stress − · no driving for 2 hrs' : 'None left. Tragic.', disabled: S.beers <= 0,
      act: () => {
        S.beers--;
        api.drinkBeer(() => {
          skip(10);
          addStat('fun', 10);
          addStat('stress', -8);
          addStat('bladder', -12);
          S.buzz = Math.max(S.buzz, 0) + 120;
          UI.toast('Ben: "Ahhh."');
          UI.toast('Crisp. Ben is not driving anywhere for a couple hours.');
        });
      },
    },
    {
      label: "Eat Mom's leftovers", sub: S.leftovers < 2 ? "15 min · Hunger + · Parents' Patience −" : 'Mom has hidden the rest.', disabled: S.leftovers >= 2,
      act: () => activity(15, () => { S.leftovers++; addStat('fullness', 25); addStat('patience', -1); }, pick(['Meatloaf. Again.', 'Ben ate the casserole Mom was saving for church.'])),
    },
    {
      label: 'Microwave a frozen burrito', sub: S.burritos > 0 ? '5 min · Hunger +' : 'Buy some at Mega Mart', disabled: S.burritos <= 0,
      act: () => activity(5, () => { S.burritos--; addStat('fullness', 22); addStat('fun', 3); }, 'Lava on the inside, ice on the outside. Perfect.'),
    },
  ]);
}

const MOM_LINES = [
  'Mom: "Did you eat today? You look thin." (He does not.)',
  'Mom: "Your cousin Kevin just bought a house!"',
  'Mom: "Can you show me how to do the Facebook again?"',
  'Mom: "I washed your Packers jersey. It was standing up on its own."',
];
function momMenu() {
  const opts = [
    {
      label: 'Talk to Mom', sub: 'Risky',
      act: () => {
        if (Math.random() < 0.35) {
          addStat('anxiety', 40);
          addStat('stress', 6);
          UI.toast('Mom: "So... have you met any nice girls lately?"', 'mom');
          UI.toast("Ben's soul briefly leaves his body.", 'bad');
        } else {
          addStat('patience', 3);
          UI.toast(pick(MOM_LINES), 'mom');
        }
      },
    },
  ];
  if (S.chore) {
    opts.push({ label: 'Ask about the chore', act: () => UI.toast(CHORES[S.chore.type].help, 'mom') });
  } else {
    opts.push({
      label: 'Ask if she needs anything', sub: 'Why would you do this',
      act: () => {
        S.chore = { type: 'trash', deadline: Math.min(23 * 60, S.minutes + 4 * 60) };
        api.world.trashBag.visible = true;
        addStat('stress', 5);
        UI.toast('Mom: "Oh! Well, the trash could go out." Ben immediately regrets asking.', 'mom');
      },
    });
  }
  opts.push({
    label: 'Give Mom $20 for groceries', sub: "Parents' Patience ++ · costs real money",
    act: () => reluctantBuy({ price: 20, whine: 'Twenty dollars? That is three Crunchwraps. That is a Party Pack, almost.' }, () => {
      addStat('patience', 18);
      UI.toast('Mom: "Oh, Benjamin! That\'s so sweet."', 'mom');
    }),
  });
  UI.menu('Mom', 'She loves you. She would also love you to move out.', opts);
}

const DAD_LINES = [
  ['Dad: "Good to see you, bud. Pull up a seat."', -4],
  ['Dad: "That sedan still running? I\'ll help you check the oil this weekend."', -2],
  ['Dad: "The refs were bought. All of them. Every year."', -4],
  ['Dad: "Your mother says you\'re a computer genius. I believe it. Can you fix the TV remote?"', -2],
  ['Dad: "You work hard at that IT job. I\'m proud of you, son."', -8],
  ['Dad: "No rush on moving out. I like having someone to watch the game with."', -6],
  ['Dad: *grunts approvingly at the TV*', -3],
];
function dadMenu() {
  const opts = [{
    label: 'Talk to Dad',
    act: () => { const [line, st] = pick(DAD_LINES); addStat('stress', st); UI.toast(line, 'mom'); },
  }];
  if (footballOn()) opts.push({ label: 'Watch the game with Dad', sub: 'Head to the couch', act: couchMenu });
  UI.menu('Dad', 'Has not left the recliner since 2011.', opts);
}

const TACO_MENU = [
  { name: 'Crunchwrap Supreme', prop: 'wrap', price: 6.49, full: 40, fun: 8 },
  { name: 'Cheesy Gordita Crunch', price: 5.29, full: 32, fun: 7 },
  { name: 'Nachos BellGrande', prop: 'nachos', price: 6.19, full: 35, fun: 6 },
  { name: 'Large Baja Blast', prop: 'cup', price: 2.99, full: 4, fun: 8, energy: 6 },
  { name: 'Taco Party Pack (12)', price: 25.99, full: 100, fun: 25 },
];
function tacoMenu(driveThru) {
  if (!driveThru) {
    addStat('anxiety', 35);
    UI.toast('The cashier is a woman. "Hi! What can I get you?"', 'bad');
    UI.toast(`Ben: "${line('cashier')}"`);
    if (S.anxiety >= 100) return api.panic();
  } else {
    addStat('anxiety', 6);
  }
  const opts = TACO_MENU.map((item) => ({
    label: `${item.name} — $${item.price.toFixed(2)}`,
    sub: `Hunger +${item.full}${item.fun ? ` · Fun +${item.fun}` : ''}`,
    disabled: S.money < item.price,
    act: () => {
      if (!driveThru) {
        addStat('anxiety', 15);
        if (S.anxiety >= 100) {
          UI.toast('She asked "Is that for here or to go?" Ben could not handle a follow-up question.', 'bad');
          return api.panic();
        }
      }
      sfx.buy();
      api.eat(item.prop ?? 'taco', () => activity(10, () => {
        S.money -= item.price;
        S.spent += item.price;
        addStat('fullness', item.full);
        addStat('bladder', -22); // Taco Bell does what Taco Bell does
        addStat('fun', item.fun);
        if (item.energy) addStat('energy', item.energy);
        addStat('stress', -4);
      }, pick(['Taco Bell does not count as spending money. It is an investment.', 'Ben is at peace.', 'Ben ate it in the parking lot. Perfect.'])));
    },
  }));
  UI.menu(driveThru ? 'Taco Bell Drive-Thru' : 'Taco Bell', driveThru ? 'A voice through a speaker. Manageable.' : "Don't make eye contact. Point at the menu.", opts);
}

const MART_ITEMS = [
  { name: 'Mechanical keyboard', price: 89, sub: 'Gaming is 40% more fun', key: 'keyboard', whine: 'Eighty-nine dollars?! My current keyboard only has three sticky keys.' },
  { name: 'Gaming chair', price: 179, sub: 'Gaming barely costs energy', key: 'chair', whine: 'I could sit on the floor for free. Humans did that for thousands of years.' },
  { name: 'Self-propelled mower', price: 249, sub: 'Mowing is half as miserable', key: 'mower', whine: 'Paying money so I do slightly less labor. The ultimate betrayal either way.' },
  { name: 'Beer 12-pack', price: 15.99, sub: '+12 beers in the fridge', whine: 'Fine. This is basically a utility bill.', buy: () => { S.beers += 12; } },
  { name: 'Frozen burritos (5)', price: 8.99, sub: '+5 microwave burritos', whine: 'Not Taco Bell, but it will do in an emergency.', buy: () => { S.burritos += 5; } },
  { name: 'Flowers for Mom', price: 12, sub: "Parents' Patience +25", whine: 'Flowers die in a week. Money is forever.', buy: () => { addStat('patience', 25); } },
];
const GUNS = [
  { key: 'pistol', name: 'Pistol', price: 60, sub: 'Drops one pedestrian', whine: 'Sixty dollars for a loud paperweight.' },
  { key: 'shotgun', name: 'Shotgun', price: 140, sub: 'Sends a whole group flying', whine: 'A hundred and forty? I could buy nine Crunchwraps a day for a week.' },
  { key: 'rpg', name: 'RPG', price: 300, sub: 'Rocket launcher. Explosions. Free rockets for life.', whine: 'Three hundred dollars. That is a graphics card. A BAD one, but still.' },
];
function gunMenu() {
  UI.toast(pick(['Big Al: "No background check for regulars, Ben."', 'Big Al: "Back again? The RPG is not going to buy itself."', 'Big Al: "Ammo is on the house. Always."']));
  UI.menu("Big Al's Guns", `Wallet: $${S.money.toFixed(2)}. Ammo is free. Ben likes free.`, GUNS.map((it) => ({
    label: `${it.name} — $${it.price.toFixed(2)}`,
    sub: S.weapons[it.key] ? 'Already own it' : it.sub,
    disabled: S.weapons[it.key],
    act: () => reluctantBuy(it, () => {
      S.weapons[it.key] = true;
      api.equip(it.key);
      UI.toast('Q switches weapon or puts it away. Left click fires.');
    }),
  })));
}

// ---------------- The other shops ----------------
/** Pay for something quick. `apply` runs after the time passes. */
function spend(price, mins, apply, text) {
  sfx.buy();
  activity(mins, () => { S.money -= price; S.spent += price; apply(); }, text);
}
const item = (label, price, sub, mins, apply, text) => ({
  label: `${label} — $${price.toFixed(2)}`, sub, disabled: S.money < price,
  act: () => spend(price, mins, apply, text),
});
/** A woman behind the counter is a problem on foot; from the car it is only a window. */
function counter(inCar, who) {
  addStat('anxiety', inCar ? 6 : 30);
  if (!inCar) {
    UI.toast(`${who} "Hi there! What can I get you?"`, 'bad');
    UI.toast(`Ben: "${line('cashier')}"`);
  }
  if (S.anxiety >= 100) { api.panic(); return false; }
  return true;
}

function pizzaMenu(inCar) {
  UI.menu("Sal's Pizza", inCar ? 'Curbside pickup. No conversation required.' : 'The guy at the counter does not look up. Ben respects that.', [
    item('Slice of pepperoni', 3.5, 'Hunger +25', 10, () => { addStat('fullness', 25); addStat('fun', 4); }, 'A solid slice. Not Taco Bell, but Ben will allow it.'),
    item('Whole pizza', 14, 'Hunger +75 · Fun +10 · leftovers for the fridge', 25, () => { addStat('fullness', 75); addStat('fun', 10); S.burritos += 2; }, 'Ben ate most of a pizza in the car and saved the rest for 2 AM.'),
    item('Garlic knots', 5, 'Hunger +15 · Hygiene −', 10, () => { addStat('fullness', 15); addStat('hygiene', -8); addStat('fun', 6); }, 'Garlic knots. Ben will be tasting these until Thursday.'),
  ]);
}

function laundromatMenu() {
  UI.menu('Suds Laundromat', 'Rows of machines. No one talks here. It is perfect.', [
    item('Wash what he is wearing', 4, '45 min · Hygiene +30', 45, () => { addStat('hygiene', 30); addStat('fun', -3); }, 'Ben sat in a plastic chair in a borrowed towel for 45 minutes. His clothes smell like a meadow.'),
    item('Wash a load for Mom', 6, "60 min · Parents' Patience +8", 60, () => { addStat('patience', 8); addStat('fun', -5); addStat('stress', 3); }, 'Mom: "You did LAUNDRY? Voluntarily? Are you feeling alright?"'),
  ]);
}

function gymMenu() {
  UI.menu('Iron Gym', 'Everyone here is doing physical labor ON PURPOSE.', [
    item('Day pass: lift weights', 10, "60 min · Energy −− · Parents' Patience +6", 60, () => {
      addStat('energy', -30); addStat('hygiene', -25); addStat('stress', 10); addStat('fun', -10); addStat('patience', 6);
    }, pick(['Ben lifted the bar. Just the bar. Dad says he is proud anyway.', 'Ben did four push-ups and lay on the mat for 50 minutes.', 'A woman asked if he was using the bench. Ben left the building.'])),
    item('Sit in the sauna', 5, '30 min · Stress −20', 30, () => { addStat('stress', -20); addStat('hygiene', -6); }, 'Sweating without moving. Ben has found his sport.'),
    item('Protein shake', 6, 'Hunger +20 · Energy +10', 5, () => { addStat('fullness', 20); addStat('energy', 10); }, 'It tastes like chalk and ambition.'),
  ]);
}

function bankMenu(inCar) {
  const today = S.bankDay === S.dayCount;
  UI.menu('First Bank', inCar ? 'The drive-up ATM. Ben does not have to see a teller.' : 'The ATM in the lobby. Ben avoids the tellers.', [
    {
      label: 'Check his balance', sub: today ? 'Still the same number' : 'Stress −10', disabled: today,
      act: () => { S.bankDay = S.dayCount; addStat('stress', -10); addStat('fun', 4); UI.toast(pick(['The number is still there. Ben breathes out.', 'Ben stares at his savings for a full minute. Beautiful.'])); },
    },
    {
      label: 'Withdraw birthday savings — +$200', sub: S.savingsTaken ? 'Already spent. He thinks about it nightly.' : 'One time only · Stress ++', disabled: S.savingsTaken,
      act: () => { S.savingsTaken = true; S.money += 200; addStat('stress', 18); sfx.buy(); UI.toast('Ben withdrew $200 he has been saving since he was 12. He feels physically ill.', 'bad'); },
    },
    {
      label: 'Ask Dad for a loan (by text) — +$50', sub: S.loanDay === S.dayCount ? 'Dad already said "that is it for today"' : "Parents' Patience −6", disabled: S.loanDay === S.dayCount,
      act: () => { S.loanDay = S.dayCount; S.money += 50; addStat('patience', -6); sfx.buy(); UI.toast("Dad: \"Fifty bucks. Don't tell your mother.\""); },
    },
  ]);
}

function coffeeMenu(inCar) {
  if (!counter(inCar, 'Barista:')) return;
  UI.menu(inCar ? 'Bean There (drive-up window)' : 'Bean There', inCar ? 'A hand passes things through a window. Tolerable.' : 'She is going to ask for his name. He has prepared: "Ben."', [
    item('Large coffee', 4, 'Energy +30 · Bladder −', 5, () => { addStat('energy', 30); addStat('bladder', -12); }, 'Four dollars for bean water. It does work, though.'),
    item('Energy-drink special', 6, 'Energy +50 · Stress + · Bladder −−', 5, () => { addStat('energy', 50); addStat('stress', 6); addStat('bladder', -18); }, 'Ben can hear colours.'),
    item('Blueberry muffin', 3, 'Hunger +15 · Fun +3', 5, () => { addStat('fullness', 15); addStat('fun', 3); }, 'The cup says "Ken". Close enough.'),
  ]);
}

function arcadeMenu() {
  UI.menu('Pixel Palace', 'Dim lights, sticky carpet, no eye contact. Home away from home.', [
    item('An hour of cabinets', 5, '60 min · Fun +35 · Stress −10', 60, () => { addStat('fun', 35); addStat('stress', -10); addStat('energy', -4); }, pick(['Ben put his initials on three machines: BEN, BEN and BEN.', 'A twelve-year-old beat Ben at a fighting game. He is not ready to talk about it.', 'High score. Nobody saw. Ben saw.'])),
    {
      label: 'Claw machine — $2.00', sub: 'Probably rigged', disabled: S.money < 2,
      act: () => {
        S.money -= 2; S.spent += 2; sfx.buy();
        if (Math.random() < 0.25) { addStat('fun', 20); addStat('patience', 5); UI.toast('Ben won a stuffed bear! He gives it to Mom. She cries a little.'); }
        else { addStat('stress', 4); UI.toast(pick(['The claw closed on nothing. Two dollars. Gone.', 'It HAD it. It dropped it on purpose.', 'Rigged. Ben will be writing a review.']), 'bad'); }
      },
    },
    item('Racing game', 3, '20 min · Fun +14', 20, () => { addStat('fun', 14); }, 'Ben drove a virtual sedan at 200 mph. No pedestrians were harmed. Virtually.'),
  ]);
}

function martMenu() {
  UI.toast('Ben uses self-checkout. Always. No humans.');
  UI.menu('Mega Mart', `Wallet: $${S.money.toFixed(2)}. Ben is already sweating about it.`, MART_ITEMS.map((it) => {
    const owned = it.key && S.upgrades[it.key];
    return {
      label: `${it.name} — $${it.price.toFixed(2)}`,
      sub: owned ? 'Already own it (still annoyed about it)' : it.sub,
      disabled: owned,
      act: () => reluctantBuy(it, () => { if (it.key) S.upgrades[it.key] = true; if (it.buy) it.buy(); }),
    };
  }));
}

const IT_STORIES = [
  'Ben closed 14 tickets. 11 were "have you tried turning it off and on again."',
  'Someone in Accounting plugged the printer into itself. Ben fixed it. No thanks given.',
  'Ben reset 9 passwords. All of them were "Password1".',
  'The CEO\'s "virus" was a sticky note on his monitor.',
];
function officeMenu() {
  const m = S.minutes;
  const opts = [];
  if (!isWeekday()) {
    opts.push({ label: "It's the weekend. The office is closed.", sub: 'Ben has never been happier to see a locked door.', disabled: true });
  } else if (S.workedToday) {
    opts.push({ label: 'Already worked today', sub: 'Ben has been useful enough.', disabled: true });
  } else if (m < 8 * 60) {
    opts.push({ label: 'Office opens at 8 AM', disabled: true });
  } else if (m > 16 * 60 + 30) {
    opts.push({ label: 'Too late — the shift is basically over', disabled: true });
  } else {
    const mins = 17 * 60 - m;
    const hours = mins / 60;
    const pay = Math.round(hours * 31);
    opts.push({
      label: `Work your IT shift until 5 PM (+$${pay})`,
      sub: `${fmtDur(mins)} · Money + · Energy − · Stress +`,
      act: () => {
        if (Math.random() < 0.4) { addStat('anxiety', 25); UI.toast('Linda from HR said "Good morning, Ben!" He said "You too."', 'bad'); }
        // Clocked in now: the shift runs the clock through 5 PM, when the boss checks who showed up.
        S.workedToday = true;
        activity(mins, () => {
          S.money += pay;
          addStat('energy', -3 * hours);
          addStat('stress', 2.5 * hours);
          addStat('fun', hours * 0.5);
        }, `${pick(IT_STORIES)} (+$${pay})`);
      },
    });
  }
  UI.menu('TechCorp IT Solutions', 'Ben is the guy who fixes the computers. Mon–Fri, 8 AM–5 PM, $31/hr.', opts);
}

// ---------------- Interaction list ----------------
// What turns up in Ben's mailbox, once a day.
const LETTERS = [
  { text: 'A birthday card from Grandma, a week early. There is $20 inside. Ben feels something. It might be love. It might be the $20.', money: 20, fun: 10 },
  { text: 'AARP: "Turning 50 soon? Join today!" Ben is 39. He takes this personally.', stress: 8 },
  { text: 'A Taco Bell coupon: free Baja Blast with any purchase. Ben tapes it to his monitor like a diploma.', fun: 8 },
  { text: 'Jury duty summons. Ben puts it back in the mailbox and closes the lid. Problem solved.', stress: 5 },
  { text: 'A letter from his guild leader, printed out and posted, because Ben has not logged in for two days. "Are you alive?"', fun: 12 },
  { text: 'A catalogue of gaming chairs. Ben reads it cover to cover, twice, standing at the mailbox.', fun: 6 },
  { text: 'A dating app flyer. "Meet singles in your area!" Ben\'s Woman Anxiety rises just from the picture.', anxiety: 20 },
  { text: 'A postcard with a picture of a gnome on it. "We are watching. — G." Ben looks around. There are gnomes in this town.', fun: 5 },
  { text: 'A rebate check for $3.47 from a keyboard he bought in 2019. Ben has been waiting for this. He was right to wait.', money: 3.47, fun: 6 },
  { text: 'A credit card offer addressed to "Benjamin or Current Resident." Ben is both.', fun: 2 },
  { text: 'A bill addressed to Dad. Ben puts it back very carefully, like it might go off.' },
  { text: 'Nothing. Just a spider. The spider and Ben look at each other. They have an understanding.', stress: 3 },
  { text: 'His high school reunion invite. "20 years! Can\'t wait to hear what everyone is up to!" Ben can wait.', stress: 12 },
  { text: 'A free sample of hair-growth shampoo. Ben checks the mirror. He keeps it.', hygiene: 10 },
];
function checkMail() {
  S.mailDay = S.dayCount;
  const pool = LETTERS.filter((l, i) => !(S.mailSeen ??= []).includes(i));
  const letter = pool.length ? pool[Math.floor(Math.random() * pool.length)] : LETTERS[Math.floor(Math.random() * LETTERS.length)];
  S.mailSeen.push(LETTERS.indexOf(letter));
  if (letter.money) { S.money += letter.money; S.earned += letter.money; }
  for (const k of ['fun', 'stress', 'anxiety', 'hygiene']) if (letter[k]) addStat(k, letter[k]);
  UI.toast(`📬 ${letter.text}`);
}

export function buildInteractables() {
  const W = api.world;
  const P = api.player;
  return [
    { pos: W.spots.pc, r: 1.6, when: 'foot', label: () => 'Use the gaming PC', act: pcMenu },
    { pos: W.spots.couch, r: 1.8, when: 'foot', label: () => (footballOn() ? 'Watch the football game 🏈' : 'Sit on the couch'), act: couchMenu },
    { pos: W.spots.bed, r: 1.8, when: 'foot', label: () => 'Go to bed', act: bedMenu },
    ...W.npcs.filter((n) => n.friendly).map((n) => ({
      pos: n.h.group.position, r: 2.2, when: 'foot',
      label: () => (P.carrying ? null : !n.down ? `Chat with ${n.name}` : n.down.dead && n.down.phase === 'ground' ? `Talk to ${n.name} (she seems... quiet)` : null),
      act: () => (n.down ? deadNeighborMenu(n) : neighborMenu(n)),
    })),
    {
      pos: W.shovelSpot, r: 1.7, when: 'foot',
      label: () => (P.carrying ? null : 'Grab the shovel 😀'),
      act: () => api.carry('shovel'),
    },
    {
      // Wherever Ben is standing, while he has the shovel.
      pos: P.pos, r: 1, when: 'foot',
      label: () => (P.carrying !== 'shovel' ? null : W.inYard(P.pos.x, P.pos.z) ? `Dig${S.buzz > 0 ? ' (beer-powered)' : ''}` : 'Stick the shovel in the ground'),
      act: () => (W.inYard(P.pos.x, P.pos.z) ? api.dig() : api.dropCarried(false)),
    },
    { pos: W.spots.shower, r: 1.4, when: 'foot', label: () => (P.carrying ? null : 'Take a shower'), act: showerMenu },
    { pos: W.spots.toilet, r: 1.2, when: 'foot', label: () => (P.carrying ? null : 'Use the toilet'), act: toiletMenu },
    { pos: W.spots.fridge, r: 1.6, when: 'foot', label: () => 'Open the fridge', act: fridgeMenu },
    { pos: W.spots.mom, r: 1.8, when: 'foot', label: () => 'Talk to Mom', act: momMenu },
    { pos: W.spots.dad, r: 1.6, when: 'foot', label: () => 'Talk to Dad', act: dadMenu },
    {
      pos: W.spots.trashBag, r: 1.6, when: 'foot',
      label: () => (W.trashBag.visible && !P.carrying ? 'Pick up the trash bag (ugh)' : null),
      act: () => api.carry('trash'),
    },
    {
      pos: W.spots.laundry, r: 1.5, when: 'foot',
      label: () => (W.laundry.visible && !P.carrying ? 'Pick up your clothes (ugh)' : null),
      act: () => api.carry('laundry'),
    },
    {
      pos: W.spots.shelf, r: 1.6, when: 'foot',
      label: () => (P.carrying === 'laundry' ? 'Put the clothes away' : null),
      act: () => {
        api.dropCarried(false);
        if (S.chore?.type === 'laundry') completeChore();
        else {
          addStat('patience', 6);
          UI.toast('Ben put his clothes away without being asked. Mom will be suspicious.');
        }
      },
    },
    {
      pos: W.spots.mailbox, r: 1.4, when: 'foot',
      label: () => (P.carrying || S.mailDay === S.dayCount ? null : 'Check the mail'),
      act: checkMail,
    },
    {
      pos: W.spots.bin, r: 2, when: 'foot',
      label: () => (P.carrying === 'trash' ? 'Throw the trash in the bin' : null),
      act: () => { api.dropCarried(false); if (S.chore?.type === 'trash') completeChore(); },
    },
    {
      pos: W.mowerHome, r: 1.8, when: 'foot',
      label: () => {
        if (P.carrying === 'mower') return 'Put the mower away';
        if (!P.carrying) return W.grassLeft() > 0 ? 'Push the lawn mower (ugh...)' : 'Admire the mower. From a distance.';
        return null;
      },
      act: () => {
        if (P.carrying === 'mower') api.dropCarried(true);
        else if (W.grassLeft() > 0) api.carry('mower');
        else UI.toast('Ben: "The lawn is already mowed. I am not doing that again."');
      },
    },
    {
      pos: api.car.pos, r: 3, when: 'foot',
      label: () => (P.carrying ? null : 'Get in the blue sedan'),
      act: () => {
        if (S.buzz > 0) {
          UI.toast(`Ben had a beer. Ben doesn't drink and drive. (${fmtDur(S.buzz)} to go)`);
          return;
        }
        api.enterCar();
      },
    },
    { pos: W.spots.tacoCounter, r: 2.4, when: 'foot', label: () => 'Order at the Taco Bell counter', act: () => tacoMenu(false) },
    { pos: W.spots.driveThru, r: 3.5, when: 'car', label: () => 'Order at the drive-thru', act: () => tacoMenu(true) },
    { pos: W.spots.mart, r: 2.4, when: 'foot', label: () => 'Shop at Mega Mart (reluctantly)', act: martMenu },
    { pos: W.spots.office, r: 2.4, when: 'foot', label: () => 'Enter TechCorp', act: officeMenu },
    { pos: W.spots.guns, r: 2.4, when: 'foot', label: () => "Shop at Big Al's Guns", act: gunMenu },
    // The rest of town: walk up to the door, or pull the sedan into the lot.
    ...[
      ['pizza', "Get pizza at Sal's", 'Order pizza from the car', pizzaMenu],
      ['laundromat', 'Use the laundromat', 'Park and use the laundromat', laundromatMenu],
      ['gym', 'Go into Iron Gym (why)', 'Park and go into Iron Gym', gymMenu],
      ['bank', 'Use the ATM at First Bank', 'Use the drive-up ATM', bankMenu],
      ['coffee', 'Get coffee at Bean There', 'Order at the coffee window', coffeeMenu],
      ['arcade', 'Go into Pixel Palace', 'Park and go into Pixel Palace', arcadeMenu],
    ].flatMap(([key, onFoot, inCar, menu]) => [
      { pos: W.spots[key], r: 2.6, when: 'foot', label: () => onFoot, act: () => menu(false) },
      { pos: W.spots[key], r: 6, when: 'car', label: () => inCar, act: () => menu(true) },
    ]),
  ];
}

// ---------------- HUD info ----------------
export function hudInfo(P) {
  const objectives = [];
  if (S.chore) {
    const late = S.minutes > S.chore.deadline;
    const what = CHORES[S.chore.type].what();
    objectives.push(`🧹 Chore: ${what} — ${late ? '<b class="late">LATE</b>' : 'due 6 PM'}`);
  }
  if (isWeekday() && !S.workedToday && S.minutes <= 16 * 60 + 30) objectives.push('💼 Work at TechCorp (8 AM – 5 PM)');
  if (footballOn()) objectives.push('🏈 Football is on!');
  if (S.fullness < 25) objectives.push('🌮 Ben is hungry. Taco Bell is calling.');
  if (S.energy < 20) objectives.push('😴 Ben needs sleep.');
  if (S.bladder < 25) objectives.push('🚽 Ben REALLY needs the bathroom.');
  if (S.hygiene < 25) objectives.push('🚿 Ben is ripe. Shower time.');
  objectives.push(`🎂 Survive to 40 (${S.daysTo40} days)`);

  const status = [];
  if (S.buzz > 0) status.push(`🍺 No driving: ${fmtDur(S.buzz)}`);
  if (P.weapon && !P.inCar) status.push(`🔫 ${{ pistol: 'Pistol', shotgun: 'Shotgun', rpg: 'RPG' }[P.weapon]} out ${keysHTML('mouse:left')} fire ${keysHTML('Q')} switch`);
  if (P.carrying) status.push({ mower: '🔧 Pushing the mower', trash: '🗑️ Carrying trash', laundry: '🧺 Carrying laundry', shovel: `⛏️ Shovel ${keysHTML('E')} dig in the back yard ${keysHTML('Q')} put down` }[P.carrying]);
  if (S.anxiety > 60) status.push('😰 A woman is nearby');
  return { dayName: DAYS[S.day], time: fmtTime(S.minutes), objectives, status };
}
