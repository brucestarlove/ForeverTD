// Three.js graybox board. Reads positions from the rules and never decides them.
import * as THREE from "three";
import { creepDef, towerDef } from "../sim/content.ts";
import { CELL, creepXY, pathXY, towerXY } from "../sim/engine.ts";
import type { CreepState, Geometry, LevelDef, SimEvent, SimState, TowerState } from "../sim/types.ts";
import { ROLE_COLOR } from "../theme/pack.ts";

const ROLE_HEX: Record<string, number> = {
  ranged: 0xd7c4a3,
  control: 0x7eb6d6,
  area: 0xd9896a,
  siege: 0xc6a15b,
  signature: 0xb79cff,
  hero: 0xf0c84a,
};

interface Fx {
  obj: THREE.Object3D;
  life: number;
  max: number;
  grow: number;
}

function creepColor(kind: string): number {
  const def = creepDef(kind);
  if (!def) return 0xc5bea8;
  if (def.boss) return 0xc4544a;
  if (def.air) return 0x8ec8e6;
  if (def.stealth) return 0x6d6488;
  if (def.undead) return 0x8d947c;
  if (def.demon) return 0xb07ad4;
  if ((def.armor ?? 0) >= 30) return 0x8e98a6;
  return 0xc5bea8;
}

function paint(color: number, roughness = 0.78): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness: 0.04 });
}

export class BoardView {
  readonly canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private ray = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private staticGroup = new THREE.Group();
  private dynamic = new THREE.Group();
  private pick: THREE.Mesh;
  private rangeRing: THREE.Mesh;
  private hoverMark: THREE.Mesh;
  private towers = new Map<number, THREE.Group>();
  private creeps = new Map<number, THREE.Group>();
  private shots = new Map<number, THREE.Mesh>();
  private fx: Fx[] = [];
  private level: LevelDef | null = null;
  private selected = 0;
  private sized = "";

  constructor(host: HTMLElement) {
    this.canvas = document.createElement("canvas");
    this.canvas.id = "board";
    host.appendChild(this.canvas);
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setClearColor(0x14110e);
    this.renderer.shadowMap.enabled = true;
    this.camera = new THREE.PerspectiveCamera(38, 1, 0.1, 200);
    this.scene.fog = new THREE.Fog(0x14110e, 22, 52);
    this.scene.add(new THREE.HemisphereLight(0xfff2d8, 0x2c261f, 0.95));
    const sun = new THREE.DirectionalLight(0xfff6e8, 1.45);
    sun.position.set(12, 20, 8);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    this.scene.add(sun);
    this.scene.add(this.staticGroup, this.dynamic);
    this.pick = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    this.pick.rotation.x = -Math.PI / 2;
    this.scene.add(this.pick);
    this.rangeRing = new THREE.Mesh(
      new THREE.RingGeometry(0.94, 1, 64),
      new THREE.MeshBasicMaterial({ color: 0x9ddead, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false }),
    );
    this.rangeRing.rotation.x = -Math.PI / 2;
    this.rangeRing.visible = false;
    this.scene.add(this.rangeRing);
    this.hoverMark = new THREE.Mesh(
      new THREE.BoxGeometry(0.92, 0.05, 0.92),
      new THREE.MeshBasicMaterial({ color: 0xf0c84a, transparent: true, opacity: 0.35, depthWrite: false }),
    );
    this.hoverMark.visible = false;
    this.scene.add(this.hoverMark);
    this.resize();
  }

  resize(): void {
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const width = Math.max(1, Math.floor(parent.clientWidth));
    const height = Math.max(1, Math.floor(parent.clientHeight));
    const key = `${width}x${height}x${this.renderer.getPixelRatio()}`;
    if (key === this.sized) return;
    this.sized = key;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  setLevel(level: LevelDef, geo: Geometry): void {
    this.level = level;
    this.clearDynamic();
    this.disposeGroup(this.staticGroup);
    this.staticGroup.clear();
    const ground = paint(0x2a261f, 1);
    const road = paint(0x3d342b, 0.92);
    const rock = paint(0x4a453f, 0.9);
    for (let r = 1; r <= level.rows; r++) {
      for (let c = 1; c <= level.cols; c++) {
        const key = (r - 1) * level.cols + c;
        const blocked = geo.blocked.has(key);
        const onRoad = geo.road.has(key);
        const tile = new THREE.Mesh(
          new THREE.BoxGeometry(onRoad ? 0.98 : 0.94, onRoad ? 0.06 : 0.1, onRoad ? 0.98 : 0.94),
          onRoad ? road : blocked ? rock : ground,
        );
        if (!onRoad && !blocked) {
          (tile.material as THREE.MeshStandardMaterial).color.set((c + r) % 2 === 0 ? 0x66755c : 0x5c6b54);
        }
        tile.position.set(c - 0.5, onRoad ? 0.03 : 0.05, r - 0.5);
        tile.receiveShadow = true;
        this.staticGroup.add(tile);
        if (blocked) {
          const stone = new THREE.Mesh(new THREE.DodecahedronGeometry(0.22, 0), rock);
          stone.position.set(c - 0.5, 0.28, r - 0.5);
          stone.castShadow = true;
          this.staticGroup.add(stone);
        }
      }
    }
    const yard = new THREE.Mesh(new THREE.PlaneGeometry(level.cols + 6, level.rows + 6), paint(0x1c1915, 1));
    yard.rotation.x = -Math.PI / 2;
    yard.position.set(level.cols / 2, -0.04, level.rows / 2);
    yard.receiveShadow = true;
    this.staticGroup.add(yard);
    this.addChevrons(geo);
    this.pick.geometry.dispose();
    this.pick.geometry = new THREE.PlaneGeometry(level.cols, level.rows);
    this.pick.position.set(level.cols / 2, 0.08, level.rows / 2);
    const cx = level.cols / 2;
    const cz = level.rows / 2;
    this.camera.position.set(cx, Math.max(level.cols, level.rows) * 1.05, cz + level.rows * 0.92);
    this.camera.lookAt(cx, 0, cz - 0.4);
  }

  private addChevrons(geo: Geometry): void {
    const mat = new THREE.MeshBasicMaterial({ color: 0xe7d7b0 });
    const up = new THREE.Vector3(0, 1, 0);
    for (const path of geo.paths) {
      if (path.air) continue;
      for (let d = 700; d < path.len - 200; d += 2000) {
        const [x, y] = pathXY(path, d);
        const [nx, ny] = pathXY(path, Math.min(path.len, d + 250));
        const cone = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.2, 4), mat);
        cone.position.set(x / CELL, 0.12, y / CELL);
        const dir = new THREE.Vector3(nx - x, 0, ny - y);
        if (dir.lengthSq() > 0) cone.quaternion.setFromUnitVectors(up, dir.normalize());
        this.staticGroup.add(cone);
      }
    }
  }

  setHover(cell: { c: number; r: number } | null, ok: boolean | null): void {
    if (!cell || !this.level) {
      this.hoverMark.visible = false;
      return;
    }
    this.hoverMark.visible = true;
    this.hoverMark.position.set(cell.c - 0.5, 0.16, cell.r - 0.5);
    (this.hoverMark.material as THREE.MeshBasicMaterial).color.set(ok ? 0x9ddead : 0xd46a5a);
  }

  setRange(cell: { c: number; r: number } | null, milli: number | null, ok: boolean): void {
    if (!cell || !milli) {
      this.rangeRing.visible = false;
      return;
    }
    this.rangeRing.visible = true;
    this.rangeRing.position.set(cell.c - 0.5, 0.14, cell.r - 0.5);
    const scale = milli / CELL;
    this.rangeRing.scale.set(scale, scale, scale);
    (this.rangeRing.material as THREE.MeshBasicMaterial).color.set(ok ? 0x9ddead : 0xd46a5a);
  }

  setSelected(id: number): void {
    this.selected = id;
  }

  cellAt(event: { clientX: number; clientY: number }): { c: number; r: number } | null {
    if (!this.level) return null;
    const rect = this.canvas.getBoundingClientRect();
    this.pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    this.ray.setFromCamera(this.pointer, this.camera);
    const hit = this.ray.intersectObject(this.pick)[0];
    if (!hit) return null;
    const c = Math.floor(hit.point.x) + 1;
    const r = Math.floor(hit.point.z) + 1;
    if (c < 1 || r < 1 || c > this.level.cols || r > this.level.rows) return null;
    return { c, r };
  }

  project(milliX: number, milliY: number, height: number): { x: number; y: number } | null {
    const rect = this.canvas.getBoundingClientRect();
    const v = new THREE.Vector3(milliX / CELL, height, milliY / CELL).project(this.camera);
    if (v.z > 1) return null;
    return { x: (v.x * 0.5 + 0.5) * rect.width, y: (-v.y * 0.5 + 0.5) * rect.height };
  }

  flash(event: SimEvent, effects: boolean): void {
    if (!effects) return;
    const kind = event.kind;
    if (kind === "zap" && event.x != null && event.y != null && event.x1 != null && event.y1 != null) {
      const geo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(event.x1 / CELL, 0.7, event.y1 / CELL),
        new THREE.Vector3(event.x / CELL, 0.7, event.y / CELL),
      ]);
      const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0xf2e2a0 }));
      this.dynamic.add(line);
      this.fx.push({ obj: line, life: 0.12, max: 0.12, grow: 1 });
      return;
    }
    const rings: Record<string, number> = {
      pulse: 0xf0c84a,
      blast: 0xd9896a,
      burst: 0x9ddead,
      stomp: 0xd46a5a,
      starfall: 0xf4f0ff,
      healed: 0x7eb6d6,
      spread: 0x8d947c,
    };
    const color = rings[kind];
    if (color == null || event.x == null || event.y == null) return;
    const radius = Math.max(0.4, (event.r ?? CELL) / CELL);
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.86, 1, 40),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.7, side: THREE.DoubleSide, depthWrite: false }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(event.x / CELL, 0.2, event.y / CELL);
    ring.scale.setScalar(radius);
    this.dynamic.add(ring);
    this.fx.push({ obj: ring, life: 0.45, max: 0.45, grow: radius });
  }

  sync(state: SimState, alpha: number, effects: boolean, dt: number): void {
    this.resize();
    this.syncTowers(state);
    this.syncCreeps(state, alpha);
    this.syncShots(state, alpha, effects);
    for (let i = this.fx.length - 1; i >= 0; i--) {
      const fx = this.fx[i];
      fx.life -= dt;
      const mat = (fx.obj as THREE.Mesh).material as THREE.Material | undefined;
      if (mat && "opacity" in mat) (mat as THREE.MeshBasicMaterial).opacity = Math.max(0, fx.life / fx.max);
      if (fx.life <= 0) {
        this.dynamic.remove(fx.obj);
        this.fx.splice(i, 1);
      }
    }
    this.renderer.render(this.scene, this.camera);
  }

  renderStill(): void {
    this.renderer.render(this.scene, this.camera);
  }

  private syncTowers(state: SimState): void {
    const live = new Set<number>();
    for (const tower of state.towers) {
      live.add(tower.id);
      let mesh = this.towers.get(tower.id);
      const rank = mesh?.userData.rank as number | undefined;
      if (!mesh || rank !== tower.rank) {
        if (mesh) this.dynamic.remove(mesh);
        mesh = this.makeTower(tower);
        this.towers.set(tower.id, mesh);
        this.dynamic.add(mesh);
      }
      mesh.position.set(tower.c - 0.5, 0, tower.r - 0.5);
      const selected = tower.id === this.selected;
      mesh.traverse((child) => {
        const mat = (child as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
        if (mat?.emissive) mat.emissive.setHex(selected ? 0x3a2a10 : 0x000000);
      });
    }
    for (const [id, mesh] of this.towers) {
      if (!live.has(id)) {
        this.dynamic.remove(mesh);
        this.towers.delete(id);
      }
    }
  }

  private makeTower(tower: TowerState): THREE.Group {
    const def = towerDef(tower.kind);
    const role = def?.role ?? "ranged";
    const color = ROLE_HEX[role] ?? 0xd7c4a3;
    const group = new THREE.Group();
    group.userData.rank = tower.rank;
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.36, 0.18, 8), paint(color, 0.6));
    base.position.y = 0.14;
    base.castShadow = true;
    group.add(base);
    let top: THREE.Mesh;
    if (role === "siege") top = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.26, 0.32), paint(color, 0.55));
    else if (role === "area") top = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.2, 0.42, 10), paint(color, 0.5));
    else if (role === "control") top = new THREE.Mesh(new THREE.OctahedronGeometry(0.26), paint(color, 0.35));
    else if (role === "hero" || role === "signature") top = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.78, 6), paint(color, 0.45));
    else top = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.72, 0.14), paint(color, 0.5));
    top.position.y = role === "siege" ? 0.38 : 0.58;
    if (def?.hero) top.scale.setScalar(1.2);
    top.castShadow = true;
    group.add(top);
    const pips = Math.min(tower.rank, 3);
    for (let i = 0; i < pips; i++) {
      const pip = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 8), paint(0xf3ead7, 0.4));
      pip.position.set(-0.12 + i * 0.12, 0.26, 0.28);
      group.add(pip);
    }
    if (tower.rank > 3) {
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.03, 6, 16), paint(0xf0c84a, 0.4));
      band.rotation.x = Math.PI / 2;
      band.position.y = 0.22;
      group.add(band);
    }
    return group;
  }

  private syncCreeps(state: SimState, alpha: number): void {
    const live = new Set<number>();
    for (const creep of state.creeps) {
      if (creep.dead) continue;
      live.add(creep.id);
      let mesh = this.creeps.get(creep.id);
      if (!mesh) {
        mesh = this.makeCreep(creep);
        this.creeps.set(creep.id, mesh);
        this.dynamic.add(mesh);
      }
      const [x, y] = creepXY(state, creep, alpha);
      const def = creepDef(creep.kind);
      mesh.position.set(x / CELL, def?.air ? 1.05 : 0.32, y / CELL);
      const body = mesh.userData.body as THREE.Mesh;
      const mat = body.material as THREE.MeshStandardMaterial;
      const visible = creep._seen !== false;
      mat.opacity = visible ? 1 : 0.35;
      mat.transparent = true;
      if (!visible) mat.emissive.setHex(0x24182e);
      else if (creep.stunEnd >= state.tick) mat.emissive.setHex(0x8a7040);
      else if (creep.slowEnd >= state.tick) mat.emissive.setHex(0x1d3c55);
      else if (creep.raged) mat.emissive.setHex(0x6a2218);
      else mat.emissive.setHex(0x000000);
      const ratio = Math.max(0, creep.hp / creep.maxHp);
      const fill = mesh.userData.fill as THREE.Mesh;
      fill.scale.x = Math.max(0.04, ratio);
      fill.position.x = -0.22 * (1 - ratio);
      const fillMat = fill.material as THREE.MeshBasicMaterial;
      fillMat.color.set(def?.boss ? 0xd46a5a : creep.dotEnd >= state.tick ? 0x8d947c : 0x8fce78);
      const bar = mesh.userData.bar as THREE.Object3D;
      bar.quaternion.copy(this.camera.quaternion);
    }
    for (const [id, mesh] of this.creeps) {
      if (!live.has(id)) {
        this.dynamic.remove(mesh);
        this.creeps.delete(id);
      }
    }
  }

  private makeCreep(creep: CreepState): THREE.Group {
    const def = creepDef(creep.kind);
    const size = ((def?.size ?? 24) / 24) * (def?.boss ? 1.35 : 1);
    const radius = 0.16 * size;
    const group = new THREE.Group();
    const geo = def?.air
      ? new THREE.SphereGeometry(radius, 14, 10)
      : new THREE.CapsuleGeometry(radius * 0.85, radius * 1.1, 4, 8);
    const body = new THREE.Mesh(geo, paint(creepColor(creep.kind), 0.62));
    body.castShadow = true;
    group.add(body);
    const bar = new THREE.Group();
    const back = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.06), new THREE.MeshBasicMaterial({ color: 0x1a1612 }));
    const fill = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.06), new THREE.MeshBasicMaterial({ color: 0x8fce78 }));
    fill.position.z = 0.001;
    bar.add(back, fill);
    bar.position.y = radius * 2 + 0.28;
    group.add(bar);
    group.userData.body = body;
    group.userData.fill = fill;
    group.userData.bar = bar;
    return group;
  }

  private syncShots(state: SimState, alpha: number, effects: boolean): void {
    const live = new Set<number>();
    if (effects) {
      const now = state.tick + alpha;
      for (const shot of state.shots) {
        if (shot.dead) continue;
        live.add(shot.id);
        let mesh = this.shots.get(shot.id);
        if (!mesh) {
          const role = towerDef(shot.tower)?.role ?? "ranged";
          mesh = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 8), new THREE.MeshBasicMaterial({ color: ROLE_HEX[role] ?? 0xf3ead7 }));
          this.shots.set(shot.id, mesh);
          this.dynamic.add(mesh);
        }
        const span = Math.max(1, shot.land - shot.fire);
        const t = Math.min(1, Math.max(0, (now - shot.fire) / span));
        const target = state.creeps.find((c) => c.id === shot.target);
        const tx = target ? target._x : shot.ax;
        const ty = target ? target._y : shot.ay;
        mesh.position.set(
          (shot.sx + (tx - shot.sx) * t) / CELL,
          0.55,
          (shot.sy + (ty - shot.sy) * t) / CELL,
        );
      }
    }
    for (const [id, mesh] of this.shots) {
      if (!live.has(id)) {
        this.dynamic.remove(mesh);
        this.shots.delete(id);
      }
    }
  }

  private clearDynamic(): void {
    for (const mesh of this.towers.values()) this.dynamic.remove(mesh);
    for (const mesh of this.creeps.values()) this.dynamic.remove(mesh);
    for (const mesh of this.shots.values()) this.dynamic.remove(mesh);
    for (const fx of this.fx) this.dynamic.remove(fx.obj);
    this.towers.clear();
    this.creeps.clear();
    this.shots.clear();
    this.fx = [];
  }

  private disposeGroup(group: THREE.Group): void {
    group.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
    });
  }
}

export function roleSwatch(role: string): string {
  return ROLE_COLOR[role] ?? "#d7c4a3";
}
