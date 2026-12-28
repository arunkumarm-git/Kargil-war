/* Epilogue: 26 July 1999 (Vijay Diwas)
   A quiet, peaceful finale at Arjun's family home after his sister's wedding is over:
   - Golden hour veranda courtyard with swaying marigold garlands, wooden table, flickering brass diya,
     Priya's saved plate of sweets (laddoos & barfi), folded note, and Thapa's cloth notebook.
   - Completely unarmed & calm (isPeaceful: true — hides combat HUD, crosshair, and rifle).
   - Interactive [E] to read Priya's note & open Thapa's notebook, write in Imran & Thapa's names,
     and linger on the quiet glowing-diya memorial screen. */
import { THREE } from '../core/three-global.js';
import { KargilGraphics } from '../kargil-graphics.js';
import { NotebookMemorialFeature } from '../features/notebook-memorial.js';

function buildCourtyard(world) {
  const group = new THREE.Group();
  const swayItems = [];

  // Warm textured sandstone ground courtyard
  const sandTex = KargilGraphics.sandstoneTextures();
  const floorMat = new THREE.MeshStandardMaterial({
    map: sandTex.map,
    normalMap: sandTex.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughness: 0.9,
    metalness: 0.0,
  });
  const floor = new THREE.Mesh(new THREE.BoxGeometry(34, 0.4, 34), floorMat);
  floor.position.set(0, -0.2, 0);
  floor.receiveShadow = true;
  group.add(floor);

  // Subtle decorative veranda platform slab (north side)
  const deckMat = new THREE.MeshStandardMaterial({
    color: 0xe6d2b4,
    map: sandTex.map,
    normalMap: sandTex.normalMap,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughness: 0.86,
  });
  const deck = new THREE.Mesh(new THREE.BoxGeometry(16, 0.24, 6.5), deckMat);
  deck.position.set(0, 0.12, -5.2);
  deck.receiveShadow = true;
  group.add(deck);

  // Soft outer meadow beyond courtyard walls
  const grassMat = new THREE.MeshStandardMaterial({ color: 0x6f7f50, roughness: 1.0 });
  const outer = new THREE.Mesh(new THREE.CircleGeometry(140, 32).rotateX(-Math.PI / 2), grassMat);
  outer.position.y = -0.22;
  outer.receiveShadow = true;
  group.add(outer);

  // Whitewashed textured plaster walls
  const plasterTex = KargilGraphics.plasterTextures();
  const wallMat = new THREE.MeshStandardMaterial({
    map: plasterTex.map,
    normalMap: plasterTex.normalMap,
    normalScale: new THREE.Vector2(0.65, 0.65),
    roughness: 0.92,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0xa6633e,
    normalMap: plasterTex.normalMap,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughness: 0.86,
  });

  const backWall = new THREE.Mesh(new THREE.BoxGeometry(16, 4.4, 0.6), wallMat);
  backWall.position.set(0, 2.2, -8.2);
  backWall.castShadow = true;
  backWall.receiveShadow = true;
  group.add(backWall);

  // Warm painted doorway in back wall
  const door = new THREE.Mesh(
    new THREE.BoxGeometry(2.0, 2.9, 0.18),
    new THREE.MeshStandardMaterial({ color: 0x5c3921, roughness: 0.85 })
  );
  door.position.set(0, 1.55, -7.85);
  group.add(door);

  // Side low walls defining a peaceful home garden
  for (const sx of [-1, 1]) {
    const sw = new THREE.Mesh(new THREE.BoxGeometry(0.45, 1.55, 18), wallMat);
    sw.position.set(sx * 9.5, 0.77, 0.5);
    sw.castShadow = true;
    sw.receiveShadow = true;
    group.add(sw);

    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.16, 18.2), trimMat);
    cap.position.set(sx * 9.5, 1.62, 0.5);
    group.add(cap);
  }
  const frontWallL = new THREE.Mesh(new THREE.BoxGeometry(7.0, 1.2, 0.45), wallMat);
  frontWallL.position.set(-6.0, 0.6, 9.2);
  const frontWallR = new THREE.Mesh(new THREE.BoxGeometry(7.0, 1.2, 0.45), wallMat);
  frontWallR.position.set(6.0, 0.6, 9.2);
  group.add(frontWallL, frontWallR);

  // Veranda roof overhang & timber pillars
  const roof = new THREE.Mesh(new THREE.BoxGeometry(16.6, 0.34, 7.2), trimMat);
  roof.position.set(0, 4.15, -5.0);
  roof.castShadow = true;
  group.add(roof);

  const pillarMat = new THREE.MeshStandardMaterial({ color: 0xf4ead8, roughness: 0.9 });
  const pillarXs = [-6.8, -2.4, 2.4, 6.8];
  for (const px of pillarXs) {
    const p = new THREE.Mesh(new THREE.BoxGeometry(0.42, 3.85, 0.42), pillarMat);
    p.position.set(px, 2.08, -2.25);
    p.castShadow = true;
    group.add(p);
  }

  // Wedding marigold garlands batched into 3 InstancedMeshes (down from 36 draw calls + 36 materials!)
  const mariColors = [0xffa31a, 0xff7b14, 0xffc633].map((h) => new THREE.Color(h));
  const beadGeo = new THREE.DodecahedronGeometry(0.14, 0);
  const beadMat = new THREE.MeshStandardMaterial({ roughness: 0.85 });
  const beadDummy = new THREE.Object3D();
  for (let s = 0; s < pillarXs.length - 1; s++) {
    const x1 = pillarXs[s];
    const x2 = pillarXs[s + 1];
    const beads = 11;
    const im = new THREE.InstancedMesh(beadGeo, beadMat, beads + 1);
    for (let i = 0; i <= beads; i++) {
      const u = i / beads;
      beadDummy.position.set(THREE.MathUtils.lerp(x1, x2, u), 3.68 - Math.sin(u * Math.PI) * 0.58, -2.02);
      beadDummy.rotation.set(0, i * 0.5, 0);
      beadDummy.scale.setScalar(1);
      beadDummy.updateMatrix();
      im.setMatrixAt(i, beadDummy.matrix);
      im.setColorAt(i, mariColors[i % mariColors.length]);
    }
    im.count = beads + 1;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    im.computeBoundingSphere();
    group.add(im);
    swayItems.push(im);
  }

  // Wooden courtyard table (focal point: plate of sweets, note, Thapa's notebook & diya!)
  const woodTex = KargilGraphics.woodTextures();
  const woodMat = new THREE.MeshStandardMaterial({
    map: woodTex.map,
    normalMap: woodTex.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughness: 0.78,
  });
  const tableTop = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.12, 1.35), woodMat);
  tableTop.position.set(0, 0.96, -4.1);
  tableTop.castShadow = true;
  tableTop.receiveShadow = true;
  group.add(tableTop);
  for (const [lx, lz] of [[-0.95, -0.52], [0.95, -0.52], [-0.95, 0.52], [0.95, 0.52]]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.82, 0.12), woodMat);
    leg.position.set(lx, 0.55, -4.1 + lz);
    leg.castShadow = true;
    group.add(leg);
  }

  // Steel thali plate of wedding sweets (laddoos & barfi!)
  const thali = new THREE.Mesh(
    new THREE.CylinderGeometry(0.38, 0.34, 0.04, 24),
    new THREE.MeshStandardMaterial({ color: 0xd9dde2, roughness: 0.25, metalness: 0.82 })
  );
  thali.position.set(-0.48, 1.04, -4.05);
  group.add(thali);

  const laddooMat = new THREE.MeshStandardMaterial({ color: 0xf4a836, roughness: 0.72 });
  for (let i = 0; i < 5; i++) {
    const ang = (i / 5) * Math.PI * 2;
    const lad = new THREE.Mesh(new THREE.SphereGeometry(0.085, 10, 10), laddooMat);
    lad.position.set(-0.48 + Math.cos(ang) * 0.15, 1.11, -4.05 + Math.sin(ang) * 0.15);
    group.add(lad);
  }
  const barfiMat = new THREE.MeshStandardMaterial({ color: 0xf5ecd9, roughness: 0.6 });
  for (let i = 0; i < 2; i++) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.055, 0.13), barfiMat);
    b.position.set(-0.48 + (i - 0.5) * 0.15, 1.09, -4.05);
    b.rotation.y = 0.4 + i * 0.5;
    group.add(b);
  }

  // Thapa's worn cloth notebook & ink pen
  const notebook = new THREE.Mesh(
    new THREE.BoxGeometry(0.36, 0.048, 0.46),
    new THREE.MeshStandardMaterial({ color: 0x5c3e26, roughness: 0.92 })
  );
  notebook.position.set(0.32, 1.045, -4.08);
  notebook.rotation.y = -0.18;
  group.add(notebook);

  const pageTop = new THREE.Mesh(
    new THREE.BoxGeometry(0.31, 0.015, 0.41),
    new THREE.MeshStandardMaterial({ color: 0xf2e3c2, roughness: 0.85 })
  );
  pageTop.position.set(0.32, 1.072, -4.08);
  pageTop.rotation.y = -0.18;
  group.add(pageTop);

  const pen = new THREE.Mesh(
    new THREE.CylinderGeometry(0.012, 0.012, 0.28, 8).rotateZ(Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: 0x1e2c42, metalness: 0.4, roughness: 0.35 })
  );
  pen.position.set(0.56, 1.035, -3.96);
  pen.rotation.y = 0.4;
  group.add(pen);

  // Priya's folded cream letter beside the plate
  const note = new THREE.Mesh(
    new THREE.BoxGeometry(0.26, 0.01, 0.18),
    new THREE.MeshStandardMaterial({ color: 0xfff5e0, roughness: 0.9 })
  );
  note.position.set(-0.08, 1.028, -3.72);
  note.rotation.y = 0.22;
  group.add(note);

  // Flickering brass diya (oil lamp) on the table
  const diyaBowl = new THREE.Mesh(
    new THREE.CylinderGeometry(0.11, 0.075, 0.06, 14),
    new THREE.MeshStandardMaterial({ color: 0xd49c3d, metalness: 0.72, roughness: 0.35 })
  );
  diyaBowl.position.set(0.06, 1.05, -4.34);
  group.add(diyaBowl);

  const flame = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: KargilGraphics.starFlareTexture(),
      color: 0xffbe55,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  flame.position.set(0.06, 1.15, -4.34);
  flame.scale.setScalar(0.55);
  group.add(flame);

  const diyaLight = new THREE.PointLight(0xffaa44, 5.2, 16);
  diyaLight.position.set(0.06, 1.42, -4.25);
  group.add(diyaLight);

  // Courtyard mango/neem tree for warmth & framing
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.28, 0.4, 3.8, 10),
    new THREE.MeshStandardMaterial({ color: 0x5c422c, roughness: 0.95 })
  );
  trunk.position.set(-6.8, 1.9, 2.8);
  trunk.castShadow = true;
  group.add(trunk);
  const canopyMat = new THREE.MeshStandardMaterial({ color: 0x4b7038, roughness: 0.9 });
  for (const [cx, cy, cz, r] of [[0, 4.4, 0, 2.3], [1.4, 3.9, 0.8, 1.6], [-1.3, 4.0, -0.7, 1.7]]) {
    const leaf = new THREE.Mesh(new THREE.DodecahedronGeometry(r, 1), canopyMat);
    leaf.position.set(-6.8 + cx, cy, 2.8 + cz);
    leaf.castShadow = true;
    group.add(leaf);
  }

  // Soft potted marigold planter on right corner
  const pot = new THREE.Mesh(
    new THREE.CylinderGeometry(0.42, 0.3, 0.56, 12),
    new THREE.MeshStandardMaterial({ color: 0xb25c39, roughness: 0.88 })
  );
  pot.position.set(5.4, 0.28, -0.4);
  group.add(pot);
  const bush = new THREE.Mesh(
    new THREE.DodecahedronGeometry(0.62, 1),
    new THREE.MeshStandardMaterial({ color: 0x4e7a3a, roughness: 0.92 })
  );
  bush.position.set(5.4, 0.9, -0.4);
  group.add(bush);
  for (let i = 0; i < 6; i++) {
    const ang = (i / 6) * Math.PI * 2;
    const bloom = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.11, 0),
      new THREE.MeshStandardMaterial({ color: 0xffa020, roughness: 0.85 })
    );
    bloom.position.set(5.4 + Math.cos(ang) * 0.42, 1.25 + (i % 2) * 0.14, -0.4 + Math.sin(ang) * 0.42);
    group.add(bloom);
  }

  // Subtle ambient warm golden motes drifting in courtyard sunlight
  const moteCount = 90;
  const motePos = new Float32Array(moteCount * 3);
  for (let i = 0; i < moteCount; i++) {
    motePos[i * 3] = (Math.random() - 0.5) * 18;
    motePos[i * 3 + 1] = 0.6 + Math.random() * 4.5;
    motePos[i * 3 + 2] = -6 + Math.random() * 14;
  }
  const moteGeo = new THREE.BufferGeometry();
  moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
  const motes = new THREE.Points(
    moteGeo,
    new THREE.PointsMaterial({ color: 0xffdf99, size: 0.08, transparent: true, opacity: 0.55, depthWrite: false })
  );
  group.add(motes);

  world.add(group);
  return { group, swayItems, flame, diyaLight, motes };
}

export default {
  id: 'epilogue-memorial',
  label: 'EPILOGUE',
  title: '26 July 1999',
  date: '26 July 1999',
  atmosphere: 'memorial',
  isPeaceful: true,
  lockPlayer: false,
  windLevel: 0.015,
  windFreq: 210,
  allowEnemyFire: false,
  endingLine: 'He opens Thapa’s notebook and writes in the names of those who did not return.',

  init(ctx) {
    const { world, player, hud, atmosphere, quality, cutscene, featureHud, audio, input } = ctx;

    const H = (x, z) => (Math.abs(x) < 8 && z < -2 && z > -8.4 ? 0.24 : 0);
    this._H = H;
    atmosphere.apply('memorial', { heightAt: H, quality, snowOverride: 0, fogBaseY: 0.0 });
    this._courtyard = buildCourtyard(world);

    const obstacles = [
      { x: 0, z: -4.1, r: 1.3, h: 1.1, y: 0.24, blocksLOS: false },
      { x: -6.8, z: 2.8, r: 0.6, h: 3.0, y: 0, blocksLOS: false },
    ];
    player.configureWorld({
      heightAt: H,
      obstacles,
      bounds: { minX: -8.6, maxX: 8.6, minZ: -1.8, maxZ: 8.2 },
      maxHealth: 100,
      magSize: 20,
      reserve: 0,
      grenades: 0,
    });
    player.smokeGrenades = 0;
    player.canShoot = false;
    player.reset({ x: 0.2, z: 4.6, yaw: 0 });
    this._hideWeapons(player);

    this.lockPlayer = false;
    this.time = 0;
    this.noteRead = false;
    this.notebookOpened = false;
    this.memorialDone = false;

    this.notebook = new NotebookMemorialFeature(featureHud, audio, {
      onEntryWritten: (_entry, step) => {
        if (step === 2) {
          hud.queueSubtitle('Sepoy Arjun Singh', 'Rest easy, Imran. Rest easy, Havildar sahib.', 3.8);
        }
      },
      onMemorialShown: () => {
        this.memorialDone = true;
        this.lockPlayer = true;
        ctx.markChapterCompleted('epilogue-memorial');
      },
      onReturnMenu: () => ctx.openMenu(),
      onReplay: () => ctx.restartChapter(),
    });

    hud.setChapterMeta('EPILOGUE · 26 JULY 1999', 'Walk to the veranda table.', '');

    // Quiet opening pan across the wedding marigold garlands & plate of sweets
    cutscene.play(
      [
        {
          duration: 5.0,
          fov: 46,
          fromPos: new THREE.Vector3(6.8, 2.8, 3.8),
          toPos: new THREE.Vector3(2.8, 1.95, -0.6),
          fromLook: new THREE.Vector3(0, 2.2, -3.5),
          toLook: new THREE.Vector3(-0.2, 1.15, -4.1),
          speaker: 'Priya (Note)',
          text: 'Welcome home, Arjun. The wedding finished two days ago — I saved you a plate of sweets on the veranda.',
          onStart: () => {
            this.noteRead = true;
          },
        },
        {
          duration: 4.6,
          fov: 44,
          fromPos: new THREE.Vector3(2.4, 1.85, -1.0),
          toPos: new THREE.Vector3(1.1, 1.65, -2.2),
          fromLook: new THREE.Vector3(-0.3, 1.1, -4.05),
          toLook: new THREE.Vector3(0.32, 1.1, -4.08),
          speaker: 'Sepoy Arjun Singh',
          text: 'I promised I would be home for the wedding. At least I brought their names back.',
        },
      ],
      {
        onComplete: () => {
          hud.setPeacefulMode(true);
          hud.setObjective('Step to the veranda table and press [E] to open Thapa’s notebook.', '');
          input.exitPointerLock();
        },
      }
    );
  },

  _hideWeapons(player) {
    const parts = player.mesh?.userData?.parts;
    if (parts?.rifle) parts.rifle.visible = false;
    if (parts?.launcher) parts.launcher.visible = false;
    if (player.muzzle) player.muzzle.material.opacity = 0;
  },

  update(dt, ctx) {
    const { player, hud, cutscene, input } = ctx;
    this.time += dt;
    this._hideWeapons(player);

    // Gentle living courtyard ambiance (swaying garlands, flickering brass diya, golden dust motes)
    if (this._courtyard) {
      this._courtyard.swayItems.forEach((g, idx) => {
        g.rotation.z = Math.sin(this.time * 0.9 + idx) * 0.015;
      });
      const flick = 0.9 + Math.sin(this.time * 11.5) * 0.08 + Math.sin(this.time * 19.2) * 0.04;
      this._courtyard.diyaLight.intensity = 5.0 * flick;
      this._courtyard.flame.scale.setScalar(0.5 + flick * 0.08);
      this._courtyard.motes.position.y = Math.sin(this.time * 0.45) * 0.16;
    }

    if (cutscene.active || this.memorialDone || this.notebookOpened) {
      hud.setPrompt('');
      return;
    }

    const distTable = Math.hypot(player.position.x, player.position.z - -4.1);
    if (distTable <= 4.3) {
      hud.setPrompt('[E] Open Thapa’s Notebook (beside Priya’s plate of sweets)');
      if (input.consumeJustPressed('KeyE')) {
        this.notebookOpened = true;
        this.lockPlayer = true;
        hud.setPrompt('');
        this.notebook.openNotebook();
      }
    } else {
      hud.setPrompt('Walk toward the veranda table [W]');
    }
  },

  dispose() {
    if (this.notebook) {
      this.notebook.dispose();
      this.notebook = null;
    }
    this._courtyard = null;
    this._H = null;
  },
};
