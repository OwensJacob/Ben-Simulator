// Ben's voice lines, grouped by what he is reacting to.
export const LINES = {
  // ---- Idle thoughts, picked by situation ----
  home: [
    'I should really clean my keyboard. Tomorrow.',
    'Thirty-nine is basically twenty-nine with better credit.',
    'Rent-free is a lifestyle choice. A smart one.',
    'I wonder if the guild needs me.',
    'Mom moved my stuff again. I had a system.',
    'One day I will have my own place. With fibre.',
    'Did I leave a download running? I left a download running.',
    'This house has terrible Wi-Fi coverage. I have told them.',
    'I could reorganise my cables. That would be productive.',
    'Is it too early for a beer? It is never too early for a beer.',
  ],
  outside: [
    'Outside. Overrated.',
    'The sun is very... bright. Who approved this?',
    'I can feel myself getting a tan. Disgusting.',
    'Fresh air. Smells like effort.',
    'The graphics out here are good, but the gameplay is lacking.',
    'I should be inside. Everything I love is inside.',
    'Is that a bee? That had better not be a bee.',
    'No loading screens out here. Suspicious.',
  ],
  night: [
    'Night time. Prime gaming hours.',
    'Nobody around. Perfect.',
    'The best part of the day is when it is over.',
    'I should sleep. I will not, but I should.',
    'Street lamps: the only lighting I did not have to configure.',
  ],
  driving: [
    'Fifteen years, no accidents. Reported.',
    'She is not fast, but she is paid off.',
    'This sedan gets thirty-one miles to the gallon. Thirty-one.',
    'I can hear a rattle. That is a tomorrow problem.',
    'Blue. The fastest colour, statistically. I assume.',
    'If I keep driving, technically I do not have to mow.',
    'Taco Bell is only a few blocks away. Just saying.',
    'I should really check the oil. Dad keeps saying.',
    'Turn signals are a courtesy, not a law. Probably.',
  ],
  football: [
    'The game is on. Why am I not watching the game?',
    'They had better not blow this one.',
    'I could coach better than this. From the couch.',
  ],
  hungry: [
    'I could go for a Crunchwrap right now.',
    'My stomach is filing a support ticket.',
    'Is it Taco Bell o\'clock? It feels like Taco Bell o\'clock.',
    'Mom\'s leftovers are right there. No. Have some dignity. ...Maybe.',
  ],
  bladder: [
    'I need a bathroom. Urgently.',
    'Do not think about waterfalls. Do not think about waterfalls.',
    'That last burrito is making demands.',
  ],
  smelly: [
    'Is that smell me? ...It is me.',
    'I showered this week. I am fairly sure.',
    'Deodorant is a suggestion.',
  ],
  tired: [
    'I am so tired. I have done almost nothing.',
    'I need a nap. A long one. Eight hours.',
    'My energy bar is in the red. In real life.',
  ],
  stressed: [
    'Everything is fine. EVERYTHING IS FINE.',
    'I need a beer. Or a raid. Or both.',
    'My eye is twitching. That is new.',
    'Deep breaths. In through the nose. Out through the complaining.',
  ],
  broke: [
    'I am not poor. I am aggressively saving.',
    'Money is safest when you never spend it.',
  ],
  // ---- Reactions ----
  jog: [
    'Running. Gross.',
    'Why am I running? Nothing is chasing me.',
    'This is how people get injured.',
    'I am going to feel this tomorrow.',
    'My heart rate has not been this high since the server went down.',
    'Jogging is just falling forward on purpose.',
  ],
  land: ['My knees.', 'Oof.', 'Why did I do that.', 'I felt that in my back.', 'Nailed it.', 'Parkour.', 'That is enough exercise for the year.'],
  mowerStart: ['Fine. FINE.', 'Let us get this over with.', 'I am being exploited.', 'This mower is older than me. And works harder.'],
  laundry: [
    'The floor IS a shelf. It is just a big one.',
    'I knew where everything was.',
    'These are clean. Mostly. The top ones.',
    'Folding is a scam.',
  ],
  crash: ['Who put that there?!', 'That was already dented.', 'Dad is going to notice that.', 'The brakes are... fine.', 'It will buff out.'],
  hit: [
    'She came out of NOWHERE.',
    'I was checking my mirrors, I swear.',
    '...Dad cannot find out about this.',
    'This is why I stay inside.',
    'She is fine. Look, she is moving.',
    'Sidewalks are a suggestion, apparently.',
    'I am a very safe driver. Usually.',
    'Did anyone see that? Nobody saw that.',
    'In my defence, I was thinking about tacos.',
  ],
  carIn: ['Seatbelt. Mirrors. Anxiety. Good to go.', 'Hello, old friend.', 'Still smells like the last Taco Bell run.', 'Let us ride.'],
  womanNear: [
    "(Don't make eye contact. Don't make eye contact.)",
    '(Act natural. What do natural people do with their arms?)',
    '(Abort. ABORT.)',
    '(She said words. To me. Why.)',
    '(Just nod. No, not that much. Stop nodding.)',
    '(I have forgotten how to walk.)',
    '(Say "hi" back. SAY IT. ...Too late.)',
  ],
  panic: ['NOPE.', 'I HAVE TO GO.', 'I LEFT THE OVEN ON.', 'NOT TODAY.'],
  smitten: [
    '(She knows my name. She KNOWS my NAME.)',
    '(Be cool. You are a cool, normal neighbor.)',
    '(I would mow a thousand lawns for her.)',
    '(Is my shirt clean? It is not. It is never clean.)',
    '(She smiled. That is going in the memory bank.)',
    '(Do not mention the guild. Do NOT mention the guild.)',
  ],
  choreDone: [
    'I need to lie down for a week.',
    'Physical labor: complete. Never again (until tomorrow).',
    'I expect a medal. Or at least a beer.',
    'That counts as my workout for the month.',
  ],
};

const last = {};

/** A line from a pool, never the same one twice in a row. */
export function line(pool) {
  const options = LINES[pool];
  let i = Math.floor(Math.random() * options.length);
  if (options.length > 1 && i === last[pool]) i = (i + 1) % options.length;
  last[pool] = i;
  return options[i];
}
