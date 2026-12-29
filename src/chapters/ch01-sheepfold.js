/* Chapter 1, Act V: "One shoots, one runs".
   On the retreat an enemy patrol holds the lower wall of a ruined sheepfold west of the trail.
   Arjun and Thapa bound down towards it, one firing while the other runs, and the player
   switches between them. Three men then come up the gully at Arjun, one with a knife and two
   with rifles, and Thapa runs back to save him. (At the bridge it is Arjun who carries Thapa.)

   Downhill, and home, is +Z. The patrol is at the bottom, so it is always in front. */
import { THREE } from '../core/three-global.js';
import { KargilGraphics } from '../kargil-graphics.js';
import { createAsset, createSoldier, disposeObject, placeOnTerrain } from '../core/model-loader.js';
import { BONE } from '../core/soldier-rig.js';
import { turnTo } from '../core/nav.js';
import { InteractiveScene } from '../features/interactive-scene.js';

const { smoothstep } = THREE.MathUtils;

/* 1 on the sheepfold's slope, 0 away from it. The terrain is smoothed there. */
export function foldMask(x, z) {
  return smoothstep(x, -80, -66) * (1 - smoothstep(x, -22, -12)) * smoothstep(z, -8, 0) * (1 - smoothstep(z, 58, 64));
}

/* Walls run east-west unless `along` is z. The names say who shelters there, on the uphill
   side except for the patrol. */
const WALLS = [
  { x: -42, z: 8, len: 5, h: 1.05 }, // Arjun first
  { x: -34, z: 19, len: 4, h: 1.05 }, // Thapa's first run
  { x: -47, z: 29, len: 4, h: 1.05 }, // Arjun's run, where he is flanked
  { x: -38, z: 40, len: 4, h: 1.05 }, // Thapa's second run
  { x: -49, z: 53, len: 4.5, h: 1.15 }, // Patrol
  { x: -41, z: 55, len: 4.5, h: 1.15 },
  { x: -33, z: 53.5, len: 4.5, h: 1.15 },
  { x: -62, z: 30, len: 5, h: 1.8 }, // Roofless hut at the mouth of the gully
  { x: -60, z: 22, len: 5, h: 1.8, along: 'z' },
  { x: -63, z: 18, len: 5.5, h: 1.5 },
];
const PATROL = [[-49, 54.1], [-41, 56.1], [-33, 54.6]];

export function buildSheepfold({ world, H, rockMat, addObstacle }) {
  const lists = [[], []];
  const o = new THREE.Object3D();
  for (const { x, z, len, h, along } of WALLS) {
    const at = (d) => (along === 'z' ? [x, z + d] : [x + d, z]);
    const rows = Math.round(h / 0.21);
    for (let r = 0; r < rows; r++) {
      for (let d = -len / 2 + (r % 2) * 0.21; d <= len / 2; d += 0.42) {
        const end = (len / 2 - Math.abs(d)) / 0.5;
        if (r > rows * 0.6 && Math.random() > end * 0.9 + 0.1) continue; // Tumbled ends
        const [sx, sz] = at(d);
        const s = 0.24 + Math.random() * 0.07;
        o.position.set(sx + (Math.random() - 0.5) * 0.08, H(sx, sz) + 0.06 + r * 0.21, sz + (Math.random() - 0.5) * 0.08);
        o.rotation.set((Math.random() - 0.5) * 0.2, Math.random() * 6.28, (Math.random() - 0.5) * 0.2);
        o.scale.set(s, s * 0.78, s * 1.1);
        o.updateMatrix();
        lists[lists[0].length > lists[1].length ? 1 : 0].push(o.matrix.clone());
      }
    }
    const n = Math.ceil(len / 1.2);
    for (let i = 0; i < n; i++) addObstacle(...at(((i + 0.5) / n - 0.5) * len), 0.65, h, true, 'rock');
  }
  const group = new THREE.Group();
  lists.forEach((list, i) => {
    const im = new THREE.InstancedMesh(KargilGraphics.rockGeometry(1, 2, 71 + i, 0.8), rockMat, list.length);
    list.forEach((m, k) => im.setMatrixAt(k, m));
    im.castShadow = im.receiveShadow = true;
    im.computeBoundingSphere();
    group.add(im);
  });
  world.add(group);

  // What the shepherds, and the men who used the place since, have left
  for (const [kind, x, z, ry, size] of [['wood_log', -61.4, 25.8, 0.6, 0.3], ['pot', -62.3, 26.5, 0, 0.28], ['backpack', -44, 7.1, 0.7, 0.5], ['canteen', -43.4, 6.8, 1.2, 0.26]]) {
    try {
      world.add(placeOnTerrain(createAsset(kind, size), H, x, z, ry));
    } catch { /* Optional model not loaded */ }
  }
}

/* ------------------------------------------------------------------ actors and gunfire */

class Actor {
  constructor(mesh, H, audio) {
    Object.assign(this, { mesh, H, audio });
    this.path = [];
    this.speed = 5.4;
    this.pose = 'crouch';
    this.look = null; // Vector3 he faces and aims at
    this.t = Math.random() * 6;
    this.stepped = 0;
    this.dead = false;
  }

  get pos() { return this.mesh.position; }

  place(x, z, look = this.look) {
    this.path = [];
    this.look = look;
    const yaw = look ? Math.atan2(look.x - x, look.z - z) : this.mesh.rotation.y;
    this.mesh.position.set(x, this.H(x, z), z);
    this.mesh.rotation.set(0, yaw, 0);
    this.mesh.visible = true;
    this.mesh.userData.setPose(this.pose, this.t, 0.1);
    return this;
  }

  run(points, speed = 5.4) {
    this.path = points.map(([x, z]) => ({ x, z }));
    this.speed = speed;
  }

  point(up = 1.3) {
    return new THREE.Vector3(this.pos.x, this.pos.y + up, this.pos.z);
  }

  tick(dt) {
    if (this.dead || !this.mesh.visible) return;
    const p = this.mesh.position;
    const data = this.mesh.userData;
    let pose = this.pose;
    const next = this.path[0];
    if (next) {
      const dx = next.x - p.x, dz = next.z - p.z;
      const d = Math.hypot(dx, dz);
      const step = Math.min(d, this.speed * dt);
      if (d > 0.01) {
        p.x += (dx / d) * step;
        p.z += (dz / d) * step;
        turnTo(this.mesh, Math.atan2(dx, dz), dt, 11);
      }
      if (d - step < 0.05) this.path.shift();
      p.y = this.H(p.x, p.z);
      pose = 'sprint';
      this.stepped += step;
      if (this.stepped > 1.4) {
        this.stepped = 0;
        this.audio.step(p.x, p.y, p.z, { vol: 0.8 });
      }
    } else if (this.look) {
      const dx = this.look.x - p.x, dz = this.look.z - p.z;
      turnTo(this.mesh, Math.atan2(dx, dz), dt, 10);
      data.aimPitch = Math.atan2(this.look.y - p.y - 1.2, Math.max(2, Math.hypot(dx, dz)));
    }
    data.kick = Math.max(0, (data.kick || 0) - dt * 14);
    this.t += dt;
    data.setPose(pose, this.t, dt);
  }
}

/* Tracers and muzzle flashes. The game's own bullets stand still during cutscenes. */
class Gunfire {
  constructor({ world, audio, combat, ballistics }, H) {
    Object.assign(this, { world, audio, combat, ballistics, H });
    this.queue = []; // Shots still to come in a burst
    this.shots = Array.from({ length: 10 }, () => {
      const tracer = new THREE.Mesh(
        new THREE.CylinderGeometry(0.022, 0.008, 1, 5).rotateX(Math.PI / 2),
        new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false })
      );
      const flash = new THREE.Sprite(new THREE.SpriteMaterial({
        map: KargilGraphics.muzzleFlashTexture(), color: 0xffc27a, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
      }));
      tracer.visible = flash.visible = false;
      tracer.frustumCulled = false;
      world.add(tracer, flash);
      return { tracer, flash, from: new THREE.Vector3(), to: new THREE.Vector3(), age: 9, time: 0.1, hit: null, busy: false };
    });
  }

  fire(actor, to, { sound = 'shotInsas', hit = 'rock', friendly = true } = {}) {
    if (actor.dead) return;
    const s = this.shots.find((x) => !x.busy);
    if (!s) return;
    actor.mesh.userData.muzzlePoint.getWorldPosition(s.from);
    s.to.copy(to);
    s.time = Math.max(0.05, s.from.distanceTo(to) / 210);
    s.age = 0;
    s.hit = hit;
    s.busy = true;
    s.tracer.material.color.setHex(friendly ? 0xffe885 : 0xff6a3c);
    s.tracer.lookAt(to);
    s.flash.position.copy(s.from);
    s.flash.scale.setScalar(0.55 + Math.random() * 0.35);
    s.flash.material.rotation = Math.random() * 6.28;
    actor.mesh.userData.kick = 1;
    this.combat._flashLight(s.from.x, s.from.y, s.from.z, 8, 12, 0.06);
    this.audio.play(sound, { pos: s.from });
  }

  /* A burst that kicks up the ground or stone around a point. */
  burst(actor, around, { rounds = 3, spread = 0.9, ...opts } = {}) {
    for (let i = 0; i < rounds; i++) {
      const to = new THREE.Vector3(around.x + (Math.random() - 0.5) * spread * 2, around.y, around.z + (Math.random() - 0.5) * spread);
      to.y = Math.max(this.H(to.x, to.z) + 0.05, to.y + (Math.random() - 0.5) * 0.4);
      this.queue.push({ delay: i * 0.12, actor, to, opts });
    }
  }

  tick(dt) {
    for (const q of [...this.queue]) {
      q.delay -= dt;
      if (q.delay > 0) continue;
      this.queue.splice(this.queue.indexOf(q), 1);
      this.fire(q.actor, q.to, q.opts);
    }
    for (const s of this.shots) {
      if (!s.busy) continue;
      s.age += dt;
      s.flash.visible = s.age < 0.05;
      const u = s.age / s.time;
      s.tracer.visible = u < 1;
      if (u < 1) {
        s.tracer.position.lerpVectors(s.from, s.to, u);
        s.tracer.scale.z = Math.min(6, s.from.distanceTo(s.to) * 0.4);
      } else if (s.hit) {
        this.ballistics.spawnImpact(s.to, s.hit);
        s.hit = null;
      }
      s.busy = u < 1 || s.flash.visible;
    }
  }

  dispose() {
    this.queue = [];
    for (const { tracer, flash } of this.shots) {
      this.world.remove(tracer, flash);
      tracer.geometry.dispose();
      tracer.material.dispose();
      flash.material.dispose();
    }
  }
}

/* The rifle stays on the rig, shrunk away, because its grip is what drives the arms. */
function giveKnife(mesh) {
  const rig = mesh.userData.rig;
  if (!rig) return;
  mesh.userData.parts.rifle.scale.setScalar(0.001);
  const knife = new THREE.Group();
  const blade = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.03, 0.2), new THREE.MeshStandardMaterial({ color: 0xc9ced2, metalness: 0.9, roughness: 0.28 }));
  blade.position.z = -0.16;
  const handle = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.032, 0.12), new THREE.MeshStandardMaterial({ color: 0x2c2018, roughness: 0.8 }));
  knife.add(blade, handle);
  knife.position.set(-0.032, 0.082, 0); // Where the right fist closes
  rig.bones[BONE.hand_r].add(knife);
}

/* Cuts a run into n rushes of equal length; the corners of the route are kept. */
function rushes(from, route, n) {
  const pts = [from, ...route];
  const lens = route.map((p, i) => Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]));
  const total = lens.reduce((a, b) => a + b, 0);
  const out = Array.from({ length: n }, () => []);
  let walked = 0;
  route.forEach((p, i) => {
    for (let k = 1; k < n; k++) {
      const d = (total * k) / n - walked;
      if (d <= 0 || d >= lens[i]) continue;
      const u = d / lens[i];
      out[k - 1].push([pts[i][0] + (p[0] - pts[i][0]) * u, pts[i][1] + (p[1] - pts[i][1]) * u]);
    }
    walked += lens[i];
    out[Math.min(n - 1, Math.ceil((walked / total) * n - 1e-6) - 1)].push(p);
  });
  return out;
}

/* ------------------------------------------------------------------ the scene */

const ARJUN = 'Sepoy Arjun Singh';
const THAPA = 'Havildar Thapa';

/* Plays the scene. onDone({ foundAmmo }) runs when it ends or is skipped, not if Arjun dies. */
export function playSheepfoldScene(ctx, { H, thapaMesh, trailX, onDone }) {
  const { world, player, audio, physics, combat, cutscene, featureHud, camera, input, hud, difficulty } = ctx;
  const easy = difficulty === 'standard';
  const at = (x, z, up = 0) => new THREE.Vector3(x, H(x, z) + up, z);

  const s = new InteractiveScene({ mountEl: featureHud, camera, input, hud, audio, player, heightAt: H, patience: easy ? 1.4 : 1 });
  const guns = new Gunfire(ctx, H);
  const enemy = (role, weapon) => {
    const mesh = createSoldier(role, weapon);
    mesh.visible = false;
    world.add(mesh);
    return new Actor(mesh, H, audio);
  };
  const arjun = new Actor(player.mesh, H, audio);
  const thapa = new Actor(thapaMesh, H, audio);
  const patrol = [enemy('enemy', 'insas'), enemy('gunner', 'slr'), enemy('enemy', 'insas')];
  const knife = enemy('flanker', 'smg');
  const rifles = [enemy('enemy', 'insas'), enemy('flanker', 'smg')];
  giveKnife(knife.mesh);
  const hostiles = [...patrol, knife, ...rifles];
  const everyone = [arjun, thapa, ...hostiles];

  player.health = Math.max(player.health, 75);
  player.position.copy(at(-42, 7)); // Shells already falling on the trail would still hit him there
  const bystanders = combat.enemies.filter((e) => e.alive && e.mesh.visible); // They stand still during cutscenes
  bystanders.forEach((e) => { e.mesh.visible = false; });
  let foundAmmo = false;
  let sawGully = false;
  let shelledAt = null; // The patrol keeps firing at this point
  let nextBurst = 1;

  s.onTick = (dt) => {
    for (const a of everyone) a.tick(dt);
    guns.tick(dt);
    if (!shelledAt) return;
    nextBurst -= dt;
    if (nextBurst > 0) return;
    nextBurst = 0.9 + Math.random() * 1.2;
    const e = patrol[Math.floor(Math.random() * patrol.length)];
    e.look = shelledAt;
    guns.burst(e, shelledAt, { sound: e === patrol[1] ? 'shotSlr' : 'shotInsas', friendly: false });
  };
  s.onDispose = (completed) => {
    guns.dispose();
    bystanders.forEach((e) => { e.mesh.visible = true; });
    for (const e of hostiles) {
      if (completed && e.dead) continue; // The fallen stay where they fell
      world.remove(e.mesh);
      disposeObject(e.mesh);
    }
  };

  const hurt = (amount, from) => player.damage(easy ? amount * 0.6 : amount, 0.4, from.pos);
  const kill = (target, from) => {
    if (target.dead) return;
    const dir = target.pos.clone().sub(from.pos).setY(0).normalize().multiplyScalar(5.2);
    target.dead = true;
    target.mesh.userData.triggerFlinch(1);
    physics.spawnRagdoll(target.pos, target.mesh.rotation.y, dir, false, true, target.mesh);
  };

  /* One man fires, the other runs. Each gun silenced buys the runner one rush. */
  async function cover({ shooter, runner, route, count, missLines }) {
    const parts = rushes([runner.pos.x, runner.pos.z], route, count);
    let last = null;
    let misses = 0;
    shooter.pose = 'crouchAim';
    for (let done = 0; done < count;) {
      s.hint(`Click the man who rises, before he fires · ${done} / ${count}`);
      await s.wait(0.35 + Math.random() * 0.5);
      const e = patrol.filter((p) => p !== last)[Math.floor(Math.random() * (last ? 2 : 3))];
      last = e;
      e.look = runner.point(1);
      e.pose = 'aim';
      shooter.look = e.point();
      await s.wait(0.25);
      const result = await s.target({ pos: () => e.point(1.35), time: 1.7 });
      if (result === 'hit') {
        guns.fire(shooter, e.point(1.0));
        guns.burst(shooter, e.point(0.9), { rounds: 2, spread: 0.5 });
        e.mesh.userData.triggerFlinch(1);
        e.pose = 'crouch';
        runner.run(parts[done]);
        done += 1;
        await s.until(() => !runner.path.length, 6);
      } else {
        guns.burst(e, runner.point(0.6), { friendly: false, sound: e === patrol[1] ? 'shotSlr' : 'shotInsas' });
        s.line(...missLines[misses++ % missLines.length]);
        await s.wait(0.3);
        hurt(11, e);
        await s.wait(0.5);
        e.pose = 'crouch';
      }
    }
    s.hint();
  }

  /* Someone running under fire, with moves to time in slow motion. */
  async function dash(runner, route, moves) {
    const parts = rushes([runner.pos.x, runner.pos.z], route, moves.length + 1);
    for (let i = 0; i <= moves.length; i++) {
      runner.run(parts[i], 4.6);
      await s.until(() => runner.path.length === 0 || (i < moves.length && runner.path.length === 1
        && Math.hypot(runner.path[0].x - runner.pos.x, runner.path[0].z - runner.pos.z) < 1.4), 8);
      const move = moves[i];
      if (!move) break;
      const e = patrol[i % 3];
      e.look = runner.point(1);
      e.pose = 'aim';
      s.timeScale = 0.22;
      const ok = await s.qte(move);
      s.timeScale = 1;
      guns.burst(e, runner.point(0.3), { friendly: false, spread: ok ? 1.6 : 0.6 });
      if (!ok) hurt(12, e);
      e.pose = 'crouch';
      await s.wait(0.12);
    }
    await s.until(() => !runner.path.length, 6);
  }

  async function script() {
    /* --- Cut off on the trail --- */
    patrol.forEach((e, i) => { e.pose = 'aim'; e.place(...PATROL[i], at(trailX, 14, 1)); });
    arjun.pose = thapa.pose = 'crouch';
    arjun.place(trailX, 9, at(trailX, 30, 1)).run([[trailX - 1, 15.5]], 5);
    thapa.place(trailX - 1.8, 11.5, at(trailX, 30, 1)).run([[trailX - 2.6, 18]], 5);
    s.view({ from: at(trailX - 5, 23, 1.5), to: at(trailX - 4.2, 22, 1.3), look: () => thapa.point(1.1), time: 3, fov: 44 });
    await s.wait(0.9);
    for (const e of patrol) guns.burst(e, at(trailX - 2, 19.5, 0.1), { rounds: 4, spread: 1.6, friendly: false });
    player.screenShake = 0.4;
    await s.say(THAPA, 'Down! They are below us, behind the sheepfold wall!');
    arjun.run([[trailX - 14, 13]], 6);
    thapa.run([[trailX - 14, 15]], 6);
    s.line(THAPA, 'Off the trail! Into the old stone walls, Arjun, move!');
    await s.wait(1.4);
    await s.fade(1, 0.5);

    /* --- Behind the first wall: look around --- */
    arjun.place(-42, 7, at(-41, 55, 1));
    thapa.place(-40.3, 7, at(-41, 55, 1));
    patrol.forEach((e, i) => { e.look = at(-42, 8, 1); e.place(...PATROL[i]); });
    shelledAt = at(-41.5, 8.4, 0.8);
    s.view({ from: at(-38, 3, 2.6), to: at(-38.4, 3.4, 2.5), look: at(-46, 24, 1), time: 9, fov: 55 });
    s.playAs('ARJUN', 'Look around before you move');
    await s.fade(0, 0.6);
    await s.explore({
      hint: 'Click what Arjun should look at',
      spots: [
        {
          id: 'patrol',
          label: 'The lower wall',
          pos: at(-41, 55, 1.4),
          onPick: async () => {
            s.view({ from: at(-41, 9.5, 2.2), to: at(-41, 11, 2.4), look: at(-41, 55, 1), time: 4, fov: 22 });
            await s.say(ARJUN, 'Three of them, dug in across our way home. We cannot go around.');
            s.view({ from: at(-38, 3, 2.6), look: at(-46, 24, 1), fov: 55 });
          },
        },
        {
          id: 'gully',
          label: 'The gully',
          pos: at(-60.5, 26.5, 1),
          onPick: async () => {
            sawGully = true;
            s.view({ from: at(-44, 9.5, 2.4), to: at(-46, 11, 2.6), look: at(-60.5, 26.5, 1), time: 4, fov: 34 });
            await s.say(ARJUN, 'That gully comes up beside the ruined hut. A man could reach us from there unseen.');
            s.view({ from: at(-38, 3, 2.6), look: at(-46, 24, 1), fov: 55 });
          },
        },
        {
          id: 'pack',
          label: 'Abandoned pack',
          pos: at(-44, 7.1, 0.4),
          when: (seen) => !seen.has('pack'),
          onPick: async () => {
            foundAmmo = true;
            audio.play('reload');
            await s.say(ARJUN, 'Magazines, still dry. Somebody left in a hurry.');
          },
        },
        { id: 'thapa', label: 'Talk to Thapa', pos: () => thapa.point(1.35), exit: true, when: (seen) => seen.has('patrol') },
      ],
    });

    /* --- Who goes first --- */
    s.view({ from: at(-41.1, 10.6, 2.3), to: at(-41.1, 10.2, 2.2), look: at(-41.1, 7, 1.0), time: 8, fov: 40 });
    arjun.look = thapa.point(1.2);
    thapa.look = arjun.point(1.2);
    await s.say(THAPA, 'One man shoots, one man runs. Then we change over. Never both at once.');
    const first = await s.choice({
      prompt: 'Thapa checks his magazine and waits for you.',
      time: 8,
      silent: 'quiet',
      options: [
        { id: 'pin', label: '“You run, sahib. I will keep their heads down.”' },
        { id: 'run', label: '“Let me go first. I am faster.”' },
        { id: 'both', label: '“We should run together.”' },
      ],
    });
    await s.say(THAPA, {
      pin: 'Good. Short bursts. When a man stands up, you make him sorry.',
      run: 'You are. But your hands are steadier than mine. I run, you shoot.',
      both: 'Then one burst kills us both. No. I run, and you keep me alive.',
      quiet: 'No answer? Then I decide. I run, you shoot.',
    }[first]);

    /* --- Arjun covers, Thapa runs --- */
    shelledAt = null;
    patrol.forEach((e) => { e.pose = 'crouch'; });
    arjun.look = at(-41, 55, 1);
    thapa.look = at(-34, 19, 1);
    s.view({ from: at(-43.2, 4.4, 2.3), look: at(-39, 32, 1.4), fov: 36 });
    s.playAs('ARJUN', 'Pin them down while Thapa runs');
    s.line(THAPA, 'Cover me!');
    await cover({
      shooter: arjun, runner: thapa, count: 3, route: [[-38.8, 7.4], [-34, 18]],
      missLines: [[THAPA, 'Too close! Keep shooting!'], [ARJUN, 'Stay down, sahib! I have him!']],
    });
    thapa.look = at(-41, 55, 1);
    thapa.pose = 'crouchAim';
    s.view({ from: at(-31.6, 21.6, 2.2), look: () => thapa.point(1), fov: 42 });
    await s.say(THAPA, 'I am in! My turn to shoot. Run, Arjun!');

    /* --- Change over: Thapa covers, Arjun runs --- */
    arjun.pose = 'crouch';
    s.view({ from: at(-32.4, 14.8, 2.4), look: at(-42, 36, 1.2), fov: 44 });
    s.playAs('THAPA', 'Pin them down while Arjun runs');
    await cover({
      shooter: thapa, runner: arjun, count: 4, route: [[-45.2, 7.2], [-47, 28]],
      missLines: [[ARJUN, 'That one was for me!'], [THAPA, 'Flat on the ground, Arjun! Wait for my shot!']],
    });

    /* --- Change over: Arjun covers, Thapa runs, seen from the runner --- */
    arjun.look = at(-41, 55, 1);
    arjun.pose = 'crouchAim';
    thapa.pose = 'crouch';
    s.playAs('THAPA', 'Run. Press the key as it appears');
    s.line(ARJUN, 'Go, sahib! I have them!');
    s.view({ from: () => thapa.pos.clone().add(new THREE.Vector3(3.1, 2.6, -4)), look: () => thapa.pos.clone().add(new THREE.Vector3(-0.8, 0.6, 4)), fov: 52 });
    await s.wait(0.7);
    guns.burst(arjun, patrol[0].point(0.9), { rounds: 4, spread: 0.6 });
    await dash(thapa, [[-37, 18.1], [-41, 30], [-38, 39]], [
      { key: 'KeyA', label: 'BREAK LEFT', time: 1.4 },
      { key: 'Space', label: 'JUMP THE BOULDER', time: 1.3 },
      { key: 'KeyC', label: 'SLIDE INTO COVER', time: 1.2 },
    ]);
    thapa.look = at(-41, 55, 1);
    s.view({ from: at(-35.6, 42.6, 2.2), look: () => thapa.point(1), fov: 42 });
    await s.say(THAPA, 'One more run and we are on top of them!');

    /* --- The gully --- */
    s.view({ from: at(-44.6, 24.6, 2.3), look: at(-42, 48, 1), fov: 40 });
    s.playAs('ARJUN', 'Keep them pinned');
    const e = patrol[1];
    e.pose = 'aim';
    arjun.look = e.point();
    await s.wait(0.4);
    if ((await s.target({ pos: () => e.point(1.35), time: 1.9 })) === 'hit') guns.burst(arjun, e.point(0.9), { rounds: 3, spread: 0.5 });
    else guns.burst(e, arjun.point(0.8), { friendly: false, sound: 'shotSlr' });
    e.pose = 'crouch';
    await s.wait(0.5);

    knife.pose = 'crouch';
    rifles.forEach((r) => { r.pose = 'crouch'; });
    knife.place(-62, 26, arjun.pos).run([[-58.5, 26.8]], 3.2);
    rifles[0].place(-64, 27.5, arjun.pos).run([[-61, 26.5], [-56, 26.2]], 3.4);
    rifles[1].place(-65, 25.5, arjun.pos).run([[-61.2, 25.6], [-58, 25.4], [-54.5, 22.5]], 3.8);
    s.view({ from: at(-51.5, 28.6, 1.1), to: at(-52.4, 28.2, 1.0), look: at(-60.5, 26.3, 1), time: 3, fov: 40 });
    await s.wait(2.3);

    s.view({ from: at(-45.2, 30.8, 2.2), look: () => arjun.point(1.1), fov: 36 });
    const warned = await s.choice({
      prompt: sawGully ? 'A stone rolls in the gully. You knew they would come that way.' : 'A stone rolls somewhere behind you.',
      time: sawGully ? 5 : 3.5,
      options: [
        { id: 'turn', label: 'Turn, rifle across your chest' },
        { id: 'shout', label: '“Thapa! The gully!”' },
      ],
    });
    if (warned === 'shout') s.line(ARJUN, 'Thapa! The gully!');

    /* --- The knife --- */
    knife.run([[-48.3, 28]], 7);
    arjun.look = knife.pos;
    arjun.pose = warned === 'turn' ? 'aim' : 'crouch';
    s.view({ from: at(-46.4, 24.9, 1.7), to: at(-46.9, 25.3, 1.6), look: at(-48.2, 28, 1.1), time: 2, fov: 46 });
    await s.until(() => knife.path.length === 0 || knife.pos.x > -51, 3);
    s.playAs('ARJUN', 'Stay alive');
    s.timeScale = 0.3;
    const dodged = await s.qte({ key: 'KeyD', label: 'TWIST AWAY', time: warned === 'turn' ? 2 : 1.3 });
    s.timeScale = 1;
    await s.until(() => knife.path.length === 0, 3);
    knife.pose = 'throw';
    knife.look = arjun.pos;
    audio.play('hurt', { pos: knife.pos });
    if (!dodged) hurt(18, knife);
    await s.wait(0.35);

    arjun.pose = 'wounded'; // Knocked onto his back
    player.screenShake = 0.6;
    knife.pose = 'crouch';
    rifles.forEach((r) => { r.look = arjun.pos; r.pose = 'aim'; });
    await s.wait(0.15);
    knife.pose = 'throw'; // Stabbing down from a crouch
    s.view({ from: at(-45.9, 26.2, 1.0), to: at(-46.3, 26.4, 0.9), look: at(-47.8, 28, 0.75), time: 5, fov: 40 });
    s.line(ARJUN, 'Get… off…!');
    if (!(await s.mash({ key: 'KeyE', label: 'HOLD THE KNIFE BACK', count: easy ? 9 : 13, time: 4 }))) hurt(22, knife);

    s.view({ from: at(-57.8, 22.6, 1.9), to: at(-57.4, 23, 1.8), look: at(-47.4, 27.8, 0.6), time: 3, fov: 38 });
    await s.wait(1.6);

    /* --- Thapa comes back --- */
    thapa.look = arjun.pos;
    s.view({ from: at(-39.6, 36.6, 1.5), to: at(-39.4, 37, 1.45), look: () => thapa.point(1.35), time: 2, fov: 34 });
    await s.say(THAPA, 'ARJUN!');
    thapa.run([[-40.7, 38.4], [-41.6, 34], [-41.5, 28.6]], 6.6);
    s.view({ from: at(-44.4, 31.8, 1.5), look: () => thapa.point(1.1), fov: 46 });
    await s.until(() => thapa.path.length === 0, 4);
    thapa.pose = 'aim';

    s.timeScale = 0.3;
    s.view({ from: at(-39.2, 27.7, 2.0), look: at(-52, 26.4, 0.9), fov: 42 });
    s.playAs('THAPA', 'Save Arjun: the rifles first, then the knife');
    const extra = warned === 'shout' ? 0.8 : 0;
    for (const r of rifles) {
      thapa.look = r.point(1.2);
      while ((await s.target({ pos: () => r.point(1.25), label: 'Rifle', time: 2.3 + extra })) !== 'hit') {
        guns.fire(r, arjun.point(0.4), { friendly: false, hit: 'dirt' });
        hurt(20, r);
      }
      s.timeScale = 1;
      guns.fire(thapa, r.point(1.2), { hit: 'flesh' });
      await s.wait(0.1);
      kill(r, thapa);
      await s.wait(0.4);
      s.timeScale = 0.3;
    }
    s.hint('Fire only when Arjun is out of the line');
    s.view({ from: at(-40.2, 27.5, 1.9), look: at(-48, 27.9, 0.9), fov: 26 });
    thapa.look = knife.pos.clone().setY(knife.pos.y + 1.0);
    for (;;) {
      const shot = await s.target({ pos: () => knife.point(1.0), label: 'Knife', time: 4 + extra, clear: () => Math.sin(s.time * 3.6) > 0 });
      if (shot === 'hit') break;
      if (shot === 'blocked') s.line(THAPA, 'No! I will hit Arjun!');
      else hurt(24, knife);
    }
    s.hint();
    s.timeScale = 1;
    guns.fire(thapa, knife.point(1.0), { hit: 'flesh' });
    await s.wait(0.1);
    kill(knife, thapa);
    await s.wait(0.9);

    /* --- Afterwards --- */
    thapa.pose = 'crouch';
    thapa.run([[-45.9, 27.3]], 4.5);
    thapa.look = arjun.pos;
    s.view({ from: at(-44.6, 24.9, 1.4), to: at(-45, 25.2, 1.25), look: at(-46.6, 27.8, 0.8), time: 8, fov: 42 });
    await s.until(() => thapa.path.length === 0, 3);
    await s.say(THAPA, 'Breathe. Look at me. Are you cut?');
    arjun.look = thapa.pos;
    arjun.pose = 'crouch';
    const thanks = await s.choice({
      prompt: 'Your hands will not stop shaking.',
      time: 8,
      silent: 'quiet',
      options: [
        { id: 'back', label: '“You left good cover to come back.”' },
        { id: 'owe', label: '“I owe you my life, sahib.”' },
        { id: 'fine', label: '“I am fine. Is the way clear?”' },
      ],
    });
    await s.say(THAPA, {
      back: 'Cover is only stone. You are my man. I will always come back.',
      owe: 'There are no debts up here. One day you will carry me.',
      fine: 'You are not fine. But you are standing, and that will do.',
      quiet: 'Say nothing, then. I shook too, my first time.',
    }[thanks]);
    s.view({ from: at(-44.5, 25.4, 2.5), look: at(-41, 55, 1), fov: 30 });
    patrol.forEach((p, i) => { p.pose = 'crouch'; p.run([[PATROL[i][0] - 14, PATROL[i][1] + 1]], 5); });
    await s.say(THAPA, 'They have lost their nerve. The wall is empty. Down to the bridge, quickly!');
    await s.fade(1, 0.5);
  }

  cutscene.runScene(s, script, () => onDone({ foundAmmo }));
}
