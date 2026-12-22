// Easter eggs: garden gnomes hidden around town, the Konami code, and a few words you can type.
import * as THREE from 'three';
import { mat, box, cyl, makeFood } from './models.js';

// Where the gnomes hide: behind shops and houses, where only someone wandering would look.
const GNOMES = [
  { at: [-12, 34.6], name: 'Gary', says: 'Gary has been behind Mega Mart since 1997. Gary has seen things.' },
  { at: [138, 31.6], name: 'Pixel', says: 'Pixel guards the back door of the arcade. He has the high score on everything.' },
  { at: [-34, -18.6], name: 'Doug', says: 'Doug lives behind the neighbors\' house. Doug pays no rent either. Respect.' },
  { at: [110, -58.4], name: 'Sir Reginald', says: 'Sir Reginald has a tiny monocle. He has never once been asked to mow.' },
  { at: [-152, 78.6], name: 'Big Steve', says: 'Big Steve is eleven inches tall. Big Steve is the tallest gnome in town.' },
  { at: [-150, 31.6], name: 'Pepperoni', says: 'Pepperoni hangs out behind the pizza place. He smells amazing.' },
];

function makeGnome(i) {
  const g = new THREE.Group();
  const hats = [0xc8261c, 0x2a5fb0, 0x2f8a3a, 0x8a2fb0, 0xd98a1a, 0xc8261c];
  const skin = mat(0xf0c4a0, { roughness: 0.6 });
  const coat = mat([0x2a5fb0, 0xc8261c, 0x8a5a2a, 0x2f8a3a, 0x3a3a8a, 0x2a5fb0][i], { roughness: 0.55 });
  const beard = mat(0xf4f4ef, { roughness: 0.9 });
  const hat = mat(hats[i], { roughness: 0.5 });
  g.add(cyl(0.11, 0.14, 0.05, mat(0x6a6a66), 0, 0.025, 0, 16)); // little plinth
  g.add(cyl(0.08, 0.12, 0.2, coat, 0, 0.15, 0, 16));
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.07, 16, 12), skin);
  head.position.y = 0.3;
  g.add(head);
  const b = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.14, 14), beard);
  b.position.set(0, 0.24, 0.035);
  b.rotation.x = Math.PI;
  g.add(b);
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.022, 10, 8), mat(0xe89a80));
  nose.position.set(0, 0.3, 0.068);
  g.add(nose);
  const cap = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.2, 16), hat);
  cap.position.y = 0.43;
  cap.rotation.z = 0.15;
  g.add(cap);
  g.add(box(0.05, 0.03, 0.08, mat(0x2a1a10), -0.04, 0.015, 0.05), box(0.05, 0.03, 0.08, mat(0x2a1a10), 0.04, 0.015, 0.05));
  g.scale.setScalar(1.6);
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}

const KONAMI = ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'KeyB', 'KeyA'];

/**
 * api: { scene, world, player, ben, S, UI, addStat, sfx, spawn, onFoot() }
 */
export function makeEggs(api) {
  const { scene, world, player, ben, S, UI, addStat, sfx } = api;
  S.gnomes ??= {};
  const gnomes = GNOMES.map((d, i) => {
    const mesh = makeGnome(i);
    mesh.position.set(d.at[0], world.groundAt(d.at[0], d.at[1]), d.at[1]);
    mesh.rotation.y = Math.random() * Math.PI * 2;
    scene.add(mesh);
    return { ...d, mesh };
  });

  // Tacos falling from the sky.
  const tacos = [];
  let tacoCd = 0;
  const tacoRain = () => {
    if (tacoCd > 0) return;
    tacoCd = 30;
    for (let i = 0; i < 24; i++) {
      const m = makeFood('taco');
      m.position.set(player.pos.x + (Math.random() - 0.5) * 12, 9 + Math.random() * 12, player.pos.z + (Math.random() - 0.5) * 12);
      m.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      m.scale.setScalar(1.6);
      scene.add(m);
      tacos.push({ m, vy: 0, spin: new THREE.Vector3(Math.random() * 4, Math.random() * 4, Math.random() * 4), life: 12 });
    }
    addStat('fullness', 15);
    addStat('fun', 15);
    UI.toast('It is raining tacos. Ben has never believed in a higher power until this moment.');
  };

  let bigHead = false;
  const toggleBigHead = () => {
    bigHead = !bigHead;
    ben.head.scale.setScalar(bigHead ? 1.9 : 1);
    sfx.heart();
    UI.toast(bigHead ? 'BIG HEAD MODE. Ben\'s ego, finally visible from space.' : 'Big head mode off. Ben\'s head returns to its regular, slightly-too-big size.');
  };

  // Words typed anywhere, out of the keys pressed.
  const WORDS = {
    taco: tacoRain,
    iddqd: () => UI.toast('Ben is not that kind of nerd. (He is exactly that kind of nerd. God mode is not available. Mom is.)'),
    mom: () => UI.toast('Mom (from somewhere in the house): "WHAT?"'),
    beer: () => { S.beers += 1; UI.toast('A beer has appeared in the fridge. Ben asks no questions.'); },
    guild: () => UI.toast('Ben\'s guild has not raided since 2014. He still logs in every Tuesday. Just in case.'),
  };
  let typed = '';
  let combo = 0;

  let gnomeCheck = 0;
  const E = {
    gnomes,
    tacoRain,
    toggleBigHead,
    key(e) {
      // The Konami code.
      combo = e.code === KONAMI[combo] ? combo + 1 : e.code === KONAMI[0] ? 1 : 0;
      if (combo === KONAMI.length) { combo = 0; toggleBigHead(); }
      if (e.key && e.key.length === 1 && /[a-z]/i.test(e.key)) {
        typed = (typed + e.key.toLowerCase()).slice(-12);
        for (const [w, act] of Object.entries(WORDS)) if (typed.endsWith(w)) { typed = ''; act(); }
      }
    },
    update(dt) {
      tacoCd = Math.max(0, tacoCd - dt);
      for (let i = tacos.length - 1; i >= 0; i--) {
        const t = tacos[i];
        t.life -= dt;
        const floor = world.groundAt(t.m.position.x, t.m.position.z) + 0.05;
        if (t.m.position.y > floor) {
          t.vy -= 9.8 * dt;
          t.m.position.y = Math.max(floor, t.m.position.y + t.vy * dt);
          t.m.rotation.x += t.spin.x * dt;
          t.m.rotation.y += t.spin.y * dt;
          t.m.rotation.z += t.spin.z * dt;
          if (t.m.position.y === floor) { t.m.rotation.x = 0; t.m.rotation.z = 0; }
        }
        if (t.life < 1) t.m.scale.setScalar(Math.max(0.01, t.life * 1.6));
        if (t.life <= 0) { scene.remove(t.m); tacos.splice(i, 1); }
      }
      // Gnomes bob very slightly. Nobody can prove they don't.
      for (const g of gnomes) g.mesh.rotation.z = Math.sin(performance.now() / 900 + g.at[0]) * 0.02;
      gnomeCheck -= dt;
      if (gnomeCheck > 0 || !api.onFoot()) return;
      gnomeCheck = 0.25;
      for (const g of gnomes) {
        if (S.gnomes[g.name] || Math.hypot(player.pos.x - g.at[0], player.pos.z - g.at[1]) > 2.4) continue;
        S.gnomes[g.name] = true;
        const found = Object.keys(S.gnomes).length;
        sfx.heart();
        addStat('fun', 10);
        api.spawn?.(g.mesh.position.clone().setY(g.mesh.position.y + 0.8), 10);
        UI.toast(`You found ${g.name} the gnome (${found}/${gnomes.length}). ${g.says}`);
        if (found === gnomes.length) {
          addStat('fun', 40);
          addStat('stress', -30);
          UI.toast('Ben has found every gnome in town. He feels a deep kinship with them: short, stay in the same yard their whole lives, and nobody expects anything of them.');
        }
      }
    },
  };
  return E;
}
