// Fixed-step rules for one level. Ported from ForeverTD/Engine.lua.
// Positions are milli-cells (1000 = one cell). Time is ticks at 30 Hz.
// The same seed and the same actions always play the same level.
// Nothing in this file knows a display name, a color, or a mesh.
import { campaignById, content, creepDef, levelById, towerDef } from "./content.ts";
import type {
  Action,
  ActiveWave,
  Birth,
  Burst,
  CampaignDef,
  CreepDef,
  CreepState,
  Geometry,
  LevelDef,
  Loadout,
  PathGeom,
  RankSpec,
  ShotState,
  SimEvent,
  SimState,
  TowerDef,
  TowerState,
  WaveGroup,
} from "./types.ts";

export const SCHEMA = 3;
export const HZ = 30;
export const STEP = 1 / 30;
export const MAX_FRAME = 0.25;
export const CELL = 1000;
export const SELL_PCT = 70;
export const SPREAD = 1500;
export const BURST = 1200;
export const MAX_HASTE = 75;
export const STEADY = 30;
/** Percent of bounty, wave bonus, and early-call bonus that is actually paid. */
export const INCOME = 80;
/** Real-time "1x" already plays this many game seconds per real second. */
export const PACE = 2;

const MOD = 2147483647;
const MUL = 16807;

const geometry = new WeakMap<LevelDef, Geometry>();

function floor(n: number): number {
  return Math.floor(n);
}

function mod(n: number, m: number): number {
  return ((n % m) + m) % m;
}

export function newRng(seed: number): { s: number } {
  let s = mod(floor(Number(seed) || 1), MOD);
  if (s <= 0) s = s + MOD - 1;
  return { s };
}

/** Park-Miller minimal standard. Returns an integer in 1..n. Never use Math.random. */
export function random(rng: { s: number }, n: number): number {
  rng.s = (rng.s * MUL) % MOD;
  return 1 + (rng.s % n);
}

function cellKey(cols: number, c: number, r: number): number {
  return (r - 1) * cols + c;
}

export function geometryOf(level: LevelDef): Geometry {
  const cached = geometry.get(level);
  if (cached) return cached;
  const g: Geometry = { paths: [], road: new Set(), blocked: new Set() };
  for (const pts of level.paths) {
    const path: PathGeom = { air: pts.air === true, x: [], y: [], cum: [], len: 0 };
    pts.points.forEach((pt, i) => {
      path.x[i] = pt[0] * CELL - CELL / 2;
      path.y[i] = pt[1] * CELL - CELL / 2;
      if (i === 0) path.cum[i] = 0;
      if (i > 0) {
        const dx = path.x[i] - path.x[i - 1];
        const dy = path.y[i] - path.y[i - 1];
        path.len += floor(Math.sqrt(dx * dx + dy * dy) + 0.5);
        path.cum[i] = path.len;
        if (!path.air) {
          const c0 = pts.points[i - 1][0];
          const r0 = pts.points[i - 1][1];
          const c1 = pt[0];
          const r1 = pt[1];
          const steps = Math.max(Math.abs(c1 - c0), Math.abs(r1 - r0));
          for (let s = 0; s <= steps; s++) {
            const c = c0 + (steps > 0 ? ((c1 - c0) * s) / steps : 0);
            const r = r0 + (steps > 0 ? ((r1 - r0) * s) / steps : 0);
            if (c >= 1 && c <= level.cols && r >= 1 && r <= level.rows) {
              g.road.add(cellKey(level.cols, c, r));
            }
          }
        }
      }
    });
    g.paths.push(path);
  }
  for (const cell of level.blocked ?? []) g.blocked.add(cellKey(level.cols, cell[0], cell[1]));
  geometry.set(level, g);
  return g;
}

export function pathXY(path: PathGeom, d: number): [number, number] {
  const { x, y, cum } = path;
  if (d <= 0) return [x[0], y[0]];
  for (let i = 1; i < x.length; i++) {
    if (d <= cum[i]) {
      const seg = cum[i] - cum[i - 1];
      const t = seg > 0 ? (d - cum[i - 1]) / seg : 0;
      return [x[i - 1] + (x[i] - x[i - 1]) * t, y[i - 1] + (y[i] - y[i - 1]) * t];
    }
  }
  const last = x.length - 1;
  return [x[last], y[last]];
}

function wholePercent(v: number | undefined): boolean {
  return v == null || (typeof v === "number" && v >= 1 && v === floor(v));
}

export function validateLevel(level: LevelDef): string[] {
  const problems: string[] = [];
  const bad = (msg: string) => problems.push(`${level.id}: ${msg}`);
  if (!(level.cols && level.rows && level.gold && level.lives && level.waves && level.paths)) {
    bad("missing cols, rows, gold, lives, waves or paths");
    return problems;
  }
  level.paths.forEach((pts, p) => {
    if (pts.points.length < 2) bad(`path ${p + 1} needs two points`);
    for (let i = 1; i < pts.points.length; i++) {
      const a = pts.points[i - 1];
      const b = pts.points[i];
      if (!pts.air && b[0] !== a[0] && b[1] !== a[1]) bad(`ground path ${p + 1} bends diagonally at point ${i + 1}`);
    }
  });
  if (level.airPath && !level.paths[level.airPath - 1]) bad(`airPath ${level.airPath} doesn't exist`);
  if (!wholePercent(level.hp)) bad("the level's hp must be a whole percent");
  level.waves.forEach((wave, w) => {
    if (wave.groups.length === 0) bad(`wave ${w + 1} is empty`);
    if (!wholePercent(wave.hp)) bad(`wave ${w + 1}: hp must be a whole percent`);
    for (const grp of wave.groups) {
      if (!creepDef(grp.creep)) bad(`wave ${w + 1}: unknown creep ${grp.creep}`);
      if (!(grp.count >= 1 && grp.gap >= 1)) bad(`wave ${w + 1}: count and gap must be at least 1`);
      if (!wholePercent(grp.hp)) bad(`wave ${w + 1}: a group's hp must be a whole percent`);
      if (grp.path && !level.paths[grp.path - 1]) bad(`wave ${w + 1}: no path ${grp.path}`);
      const def = creepDef(grp.creep);
      if (def?.air && !grp.path && !level.airPath) bad(`wave ${w + 1}: ${grp.creep} flies but the level has no airPath`);
    }
  });
  return problems;
}

function cloneRank(s: RankSpec): RankSpec {
  return {
    ...s,
    dot: s.dot ? { ...s.dot } : undefined,
    vuln: s.vuln ? { ...s.vuln } : undefined,
    bane: s.bane ? { ...s.bane } : undefined,
    crit: s.crit ? { ...s.crit } : undefined,
  };
}

function buildStats(loadout: Loadout): Record<string, RankSpec[]> {
  const stats: Record<string, RankSpec[]> = {};
  for (const [kind, tower] of Object.entries(content().towers)) {
    const b = loadout.bonus?.[kind] ?? {};
    const dmgPct = b.dmgPct ?? 100;
    const rangePct = b.rangePct ?? 100;
    const costPct = b.costPct ?? 100;
    stats[kind] = tower.ranks.map((s) => {
      const e = cloneRank(s);
      e.dmg = floor((s.dmg * dmgPct) / 100);
      e.range = floor((s.range * rangePct) / 100);
      e.cost = floor((s.cost * costPct) / 100);
      if (s.reveal) e.reveal = floor((s.reveal * rangePct) / 100);
      return e;
    });
  }
  return stats;
}

function abilityStart(def: CreepDef | TowerDef): number {
  const ability = def.ability;
  if (!ability) return 0;
  return ability.first || ability.every || 0;
}

function index(state: SimState): SimState {
  const level = state._level ?? levelById(state.level);
  if (!level) throw new Error(`level ${state.level}`);
  state._level = level;
  state._geo = geometryOf(level);
  state.loadout.specs = state.loadout.specs ?? {};
  state._stats = buildStats(state.loadout);
  state._allowed = {};
  for (const kind of state.loadout.towers) state._allowed[kind] = true;
  if (state.loadout.hero) state._allowed[state.loadout.hero] = true;
  state._byId = new Map();
  state._cells = new Map();
  state._births = [];
  state._bursts = [];
  state.abilityCd = state.abilityCd || 0;
  state.lust = state.lust || 0;
  state.lustEnd = state.lustEnd || 0;
  state.wardEnd = state.wardEnd || 0;
  state.regrown = state.regrown || 0;
  state.purse = state.purse || 0;
  state.fall = state.fall ?? null;
  state.creeps = state.creeps.filter((c) => !c.dead);
  for (const wave of state.active) {
    if (!level.waves[wave.wave - 1]) throw new Error(`wave ${wave.wave}`);
  }
  for (const c of state.creeps) {
    const def = creepDef(c.kind);
    if (!def) throw new Error(`creep ${c.kind}`);
    state._byId.set(c.id, c);
    c.scale = c.scale || floor((c.maxHp * 100) / def.hp);
    c.cd = c.cd || 0;
    c.stunEnd = c.stunEnd || 0;
    c.steadyEnd = c.steadyEnd || 0;
    c.dot = c.dot || 0;
    c.dotEnd = c.dotEnd || 0;
    c.spread = c.spread || 0;
    c.vuln = c.vuln || 0;
    c.vulnEnd = c.vulnEnd || 0;
    c.bane = c.bane || 0;
    c.baneEnd = c.baneEnd || 0;
    c.silenceEnd = c.silenceEnd || 0;
    c.raged = c.raged || 0;
    c.acd = c.acd || abilityStart(def);
    const xy = pathXY(state._geo.paths[c.path - 1], c.d);
    c._x = xy[0];
    c._y = xy[1];
  }
  for (const t of state.towers) {
    if (!state._stats[t.kind]?.[t.rank - 1]) throw new Error(`tower ${t.kind}`);
    state._cells.set(cellKey(level.cols, t.c, t.r), t);
    t.stunEnd = t.stunEnd || 0;
  }
  return state;
}

export function defaultLoadout(): Loadout {
  return {
    towers: [...content().towerOrder],
    difficulty: "normal",
    hpPct: 100,
    goldPct: 100,
    lives: 0,
    bonus: {},
    specs: {},
  };
}

function copyLoadout(loadout: Loadout): Loadout {
  const copy: Loadout = {
    towers: [...(loadout.towers ?? [])],
    difficulty: loadout.difficulty || "normal",
    hpPct: loadout.hpPct ?? 100,
    goldPct: loadout.goldPct ?? 100,
    lives: loadout.lives || 0,
    bonus: {},
    specs: {},
    hero: loadout.hero ?? null,
  };
  for (const [kind, n] of Object.entries(loadout.specs ?? {})) copy.specs[kind] = n;
  for (const [kind, b] of Object.entries(loadout.bonus ?? {})) {
    copy.bonus[kind] = { dmgPct: b.dmgPct, rangePct: b.rangePct, costPct: b.costPct };
  }
  return copy;
}

export function newRun(level: LevelDef | string, loadout?: Loadout, seed = 1): SimState | null {
  const levelDef = typeof level === "string" ? levelById(level) : level;
  if (!levelDef) return null;
  const copy = copyLoadout(loadout ?? defaultLoadout());
  const state: SimState = {
    schema: SCHEMA,
    level: levelDef.id,
    seed: seed || 1,
    rng: newRng(seed || 1),
    tick: 0,
    gold: floor((levelDef.gold * copy.goldPct) / 100),
    lives: levelDef.lives + copy.lives,
    maxLives: levelDef.lives + copy.lives,
    wave: 0,
    active: [],
    creeps: [],
    towers: [],
    shots: [],
    nextId: 1,
    over: false,
    loadout: copy,
    stats: { kills: 0, leaks: 0, built: 0, spent: 0 },
    purse: 0,
    abilityCd: 0,
    lust: 0,
    lustEnd: 0,
    wardEnd: 0,
    regrown: 0,
    fall: null,
    _level: levelDef,
    _geo: geometryOf(levelDef),
    _stats: {},
    _allowed: {},
    _byId: new Map(),
    _cells: new Map(),
    _births: [],
    _bursts: [],
  };
  return index(state);
}

function push(out: SimEvent[] | undefined, e: SimEvent): void {
  if (out) out.push(e);
}

export function towerAt(state: SimState, c: number, r: number): TowerState | undefined {
  return state._cells.get(cellKey(state._level.cols, c, r));
}

export function isRoad(state: SimState, c: number, r: number): boolean {
  return state._geo.road.has(cellKey(state._level.cols, c, r));
}

export function isBlocked(state: SimState, c: number, r: number): boolean {
  return state._geo.blocked.has(cellKey(state._level.cols, c, r));
}

export function creepById(state: SimState, id: number): CreepState | undefined {
  return state._byId.get(id);
}

export function statsAt(state: SimState, kind: string, rank: number): RankSpec | undefined {
  return state._stats[kind]?.[rank - 1];
}

export function towerXY(t: TowerState): [number, number] {
  return [t.c * CELL - CELL / 2, t.r * CELL - CELL / 2];
}

export function seen(c: CreepState): boolean {
  return c._seen !== false;
}

function flying(c: CreepState): boolean {
  return creepDef(c.kind)?.air === true;
}

export function heroTower(state: SimState): TowerState | undefined {
  if (!state.heroId) return undefined;
  return state.towers.find((t) => t.id === state.heroId);
}

export function upgradeCost(state: SimState, t: TowerState): number | null {
  if (t.rank >= 3) return null;
  return state._stats[t.kind]?.[t.rank]?.cost ?? null;
}

export function specRank(state: SimState, kind: string, i: number): { spec: RankSpec; open: boolean } | null {
  const spec = state._stats[kind]?.[3 + i - 1];
  if (!spec) return null;
  return { spec, open: (state.loadout.specs[kind] ?? 0) >= i };
}

export function sellValue(t: TowerState): number {
  return floor((t.spent * SELL_PCT) / 100);
}

export function canBuild(state: SimState, kind: string, c: number, r: number): { ok: true } | { ok: false; reason: string } {
  const level = state._level;
  if (state.over) return { ok: false, reason: "over" };
  if (!Number.isInteger(c) || !Number.isInteger(r) || c < 1 || r < 1 || c > level.cols || r > level.rows) {
    return { ok: false, reason: "bounds" };
  }
  if (isRoad(state, c, r)) return { ok: false, reason: "road" };
  if (isBlocked(state, c, r)) return { ok: false, reason: "blocked" };
  if (towerAt(state, c, r)) return { ok: false, reason: "occupied" };
  if (!state._allowed[kind]) return { ok: false, reason: "locked" };
  if (towerDef(kind)?.hero && state.heroId) return { ok: false, reason: "hero" };
  const cost = state._stats[kind]?.[0]?.cost;
  if (cost == null) return { ok: false, reason: "locked" };
  if (state.gold < cost) return { ok: false, reason: "gold" };
  return { ok: true };
}

function reject(reason: string): SimEvent[] {
  return [{ kind: "rejected", reason }];
}

function activeWave(state: SimState, w: number): ActiveWave | undefined {
  return state.active.find((a) => a.wave === w);
}

function inRange(c: CreepState, x: number, y: number, range: number): boolean {
  const dx = c._x - x;
  const dy = c._y - y;
  return dx * dx + dy * dy <= range * range;
}

function removeCreep(state: SimState, c: CreepState): void {
  c.dead = true;
  state._byId.delete(c.id);
  const wave = activeWave(state, c.wave);
  if (wave) wave.alive -= 1;
}

function applyDot(state: SimState, c: CreepState, dmg: number, ticks: number, spread: boolean): void {
  if (c.dotEnd < state.tick || dmg >= c.dot) {
    c.dot = dmg;
    c.dotEnd = state.tick + ticks;
    c.spread = spread ? 1 : 0;
  }
}

function curse(state: SimState, c: CreepState, vuln: { pct: number; ticks: number }): void {
  if (c.vulnEnd < state.tick || vuln.pct >= c.vuln) {
    c.vuln = vuln.pct;
    c.vulnEnd = state.tick + vuln.ticks;
  }
}

function spreadFrom(state: SimState, from: CreepState, out?: SimEvent[]): void {
  let best: CreepState | undefined;
  let bestD = Infinity;
  for (const c of state.creeps) {
    if (!c.dead && c !== from) {
      const dx = c._x - from._x;
      const dy = c._y - from._y;
      const d = dx * dx + dy * dy;
      if (d <= SPREAD * SPREAD && d < bestD) {
        best = c;
        bestD = d;
      }
    }
  }
  if (!best) return;
  applyDot(state, best, from.dot, from.dotEnd - state.tick, true);
  push(out, { kind: "spread", x1: from._x, y1: from._y, x: best._x, y: best._y });
}

/** Pays INCOME percent. The remainder waits in purse so it isn't lost to rounding. */
function earn(state: SimState, amount: number): number {
  const cents = state.purse + amount * INCOME;
  const paid = floor(cents / 100);
  state.purse = cents - paid * 100;
  state.gold += paid;
  return paid;
}

function hurt(state: SimState, c: CreepState, dmg: number, damageType: string | undefined, out?: SimEvent[]): void {
  if (c.dead) return;
  const def = creepDef(c.kind);
  if (!def) return;
  const cut = damageType === "magic" ? def.resist ?? 0 : def.armor ?? 0;
  let amount = Math.max(1, floor((dmg * (100 - cut)) / 100));
  if (c.vulnEnd >= state.tick) amount = floor((amount * (100 + c.vuln)) / 100);
  c.hp -= amount;
  if (c.hp <= 0) {
    const paid = earn(state, def.bounty);
    state.stats.kills += 1;
    removeCreep(state, c);
    push(out, { kind: "killed", id: c.id, creep: c.kind, x: c._x, y: c._y, gold: paid, boss: def.boss === true });
    if (def.split) {
      for (let i = 1; i <= def.split.count; i++) {
        state._births.push({
          kind: def.split.creep,
          path: c.path,
          d: Math.max(0, c.d - (i - 1) * 150),
          scale: c.scale,
          wave: c.wave,
        });
      }
    }
    if (c.spread === 1 && c.dotEnd > state.tick) spreadFrom(state, c, out);
    if (c.bane > 0 && c.baneEnd >= state.tick) {
      state._bursts.push({ x: floor(c._x), y: floor(c._y), dmg: c.bane });
    }
  }
}

function spawnCreep(
  state: SimState,
  kind: string,
  path: number,
  d: number,
  scale: number,
  wave: number,
  out?: SimEvent[],
): void {
  const def = creepDef(kind);
  if (!def) return;
  const hp = Math.max(1, floor((def.hp * scale) / 100));
  const xy = pathXY(state._geo.paths[path - 1], d);
  const c: CreepState = {
    id: state.nextId,
    kind,
    path,
    d,
    hp,
    maxHp: hp,
    wave,
    scale,
    slow: 0,
    slowEnd: 0,
    stunEnd: 0,
    steadyEnd: 0,
    cd: def.heal?.every ?? 0,
    dot: 0,
    dotEnd: 0,
    spread: 0,
    vuln: 0,
    vulnEnd: 0,
    bane: 0,
    baneEnd: 0,
    silenceEnd: 0,
    raged: 0,
    acd: abilityStart(def),
    _x: xy[0],
    _y: xy[1],
  };
  state.nextId += 1;
  if (def.stealth) c._seen = false;
  state.creeps.push(c);
  state._byId.set(c.id, c);
  const active = activeWave(state, wave);
  if (active) active.alive += 1;
  push(out, { kind: "spawn", id: c.id, creep: kind });
}

export function groupHpPct(level: LevelDef, w: number, grp: WaveGroup, hpPct?: number): number {
  const wave = level.waves[w - 1];
  return floor(( (grp.hp ?? 100) * (wave?.hp ?? 100) * (level.hp ?? 100) * (hpPct ?? 100) ) / 1_000_000);
}

function spawnGroup(state: SimState, active: ActiveWave, grp: WaveGroup, out?: SimEvent[]): void {
  const def = creepDef(grp.creep);
  const path = grp.path || (def?.air && state._level.airPath) || 1;
  active.pending -= 1;
  spawnCreep(state, grp.creep, path, 0, groupHpPct(state._level, active.wave, grp, state.loadout.hpPct), active.wave, out);
}

function chill(state: SimState, c: CreepState, pct: number, ticks: number): void {
  if (c.slowEnd < state.tick || c.slow <= pct) {
    c.slow = pct;
    c.slowEnd = state.tick + ticks;
  }
}

/** A stun sticks, then the creep is immune for STEADY ticks so stuns cannot chain. */
function stun(state: SimState, c: CreepState, ticks: number): boolean {
  if (c.steadyEnd >= state.tick) return false;
  c.stunEnd = state.tick + ticks;
  c.steadyEnd = c.stunEnd + STEADY;
  return true;
}

function speedOf(state: SimState, c: CreepState): number {
  if (c.stunEnd >= state.tick) return 0;
  const def = creepDef(c.kind);
  if (!def) return 0;
  let speed = def.speed;
  if (def.enrage && c.hp * 100 < c.maxHp * def.enrage.below) speed = floor((speed * def.enrage.pct) / 100);
  if (c.slowEnd >= state.tick) speed = floor((speed * (100 - c.slow)) / 100);
  return speed;
}

function bossAbility(state: SimState, c: CreepState, ability: NonNullable<CreepDef["ability"]>, out?: SimEvent[]): void {
  const tick = state.tick;
  if (ability.kind === "stomp") {
    const range = ability.range ?? 0;
    for (const t of state.towers) {
      const [tx, ty] = towerXY(t);
      const dx = tx - c._x;
      const dy = ty - c._y;
      if (dx * dx + dy * dy <= range * range) t.stunEnd = tick + (ability.ticks ?? 0);
    }
    push(out, { kind: "stomp", id: c.id, creep: c.kind, x: c._x, y: c._y, r: range });
  } else if (ability.kind === "summon" && ability.creep) {
    const count = ability.count ?? 0;
    for (let i = 1; i <= count; i++) {
      state._births.push({
        kind: ability.creep,
        path: c.path,
        d: Math.max(0, c.d - i * 300),
        scale: c.scale,
        wave: c.wave,
      });
    }
    push(out, { kind: "summon", id: c.id, creep: c.kind, x: c._x, y: c._y });
  } else if (ability.kind === "blink") {
    const path = state._geo.paths[c.path - 1];
    const x1 = c._x;
    const y1 = c._y;
    c.d = Math.min(path.len - 1, c.d + (ability.distance ?? 0));
    const xy = pathXY(path, c.d);
    c._x = xy[0];
    c._y = xy[1];
    push(out, { kind: "blink", id: c.id, creep: c.kind, x1, y1, x: c._x, y: c._y });
  }
}

function abilities(state: SimState, out?: SimEvent[]): void {
  const tick = state.tick;
  const second = tick % HZ === 0;
  for (const c of state.creeps) {
    const def = creepDef(c.kind);
    if (!def) continue;
    const silenced = c.silenceEnd >= tick;
    if (!c.dead && second && def.regen && !silenced && c.hp < c.maxHp) {
      c.hp = Math.min(c.maxHp, c.hp + Math.max(1, floor((def.regen * c.scale) / 100)));
    }
    if (!c.dead && second && c.dotEnd >= tick) hurt(state, c, c.dot, "magic", out);
    const heal = def.heal;
    if (!c.dead && heal && !silenced) {
      c.cd -= 1;
      if (c.cd <= 0) {
        c.cd = heal.every;
        let healed = false;
        for (const other of state.creeps) {
          if (
            other !== c &&
            !other.dead &&
            other.hp < other.maxHp &&
            other.silenceEnd < tick &&
            inRange(other, c._x, c._y, heal.range)
          ) {
            other.hp = Math.min(other.maxHp, other.hp + Math.max(1, floor((other.maxHp * heal.pct) / 100)));
            healed = true;
          }
        }
        if (healed) push(out, { kind: "healed", id: c.id, x: c._x, y: c._y, r: heal.range });
      }
    }
    if (!c.dead && def.ability && !silenced) {
      c.acd -= 1;
      if (c.acd <= 0) {
        c.acd = def.ability.every ?? 0;
        bossAbility(state, c, def.ability, out);
      }
    }
    if (!c.dead && def.enrage && c.raged === 0 && c.hp * 100 < c.maxHp * def.enrage.below) {
      c.raged = 1;
      push(out, { kind: "enraged", id: c.id, creep: c.kind, x: c._x, y: c._y });
    }
  }
  const fall = state.fall;
  if (fall) {
    if (tick > fall.stop) state.fall = null;
    else if ((tick - fall.start) % fall.every === 0) {
      for (const c of state.creeps) {
        if (!c.dead && seen(c) && inRange(c, fall.x, fall.y, fall.r)) hurt(state, c, fall.dmg, "magic", out);
      }
      push(out, { kind: "starfall", x: fall.x, y: fall.y, r: fall.r });
    }
  }
}

function reveal(state: SimState): void {
  let any = false;
  for (const c of state.creeps) {
    if (creepDef(c.kind)?.stealth) {
      c._seen = false;
      any = true;
    }
  }
  if (!any) return;
  for (const t of state.towers) {
    const spec = state._stats[t.kind][t.rank - 1];
    if (!spec?.reveal) continue;
    const [x, y] = towerXY(t);
    for (const c of state.creeps) {
      if (c._seen === false && !c.dead && inRange(c, x, y, spec.reveal)) c._seen = true;
    }
  }
}

function bonus(state: SimState, spec: RankSpec, c: CreepState, dmg: number): number {
  const def = creepDef(c.kind);
  if (!def) return dmg;
  let pct = 100;
  if (spec.holy && (def.undead || def.demon)) pct += spec.holy;
  if (spec.airBonus && def.air) pct += spec.airBonus;
  if (spec.bonusVsSlowed && (c.slowEnd >= state.tick || c.stunEnd >= state.tick)) pct += spec.bonusVsSlowed;
  if (pct === 100) return dmg;
  return floor((dmg * pct) / 100);
}

function afflict(state: SimState, spec: RankSpec, c: CreepState, splashed = false): void {
  if (spec.slow && spec.slowTicks) chill(state, c, spec.slow, spec.slowTicks);
  if (spec.stun && !splashed) stun(state, c, spec.stun);
  if (spec.dot) applyDot(state, c, spec.dot.dmg, spec.dot.seconds * HZ, spec.spread === true);
  if (spec.vuln) curse(state, c, spec.vuln);
  if (spec.bane) {
    c.bane = spec.bane.dmg;
    c.baneEnd = state.tick + spec.bane.ticks;
  }
}

function chain(state: SimState, from: CreepState, dmg: number, spec: RankSpec, out?: SimEvent[]): void {
  const hit = new Set<number>([from.id]);
  let x = from._x;
  let y = from._y;
  const jumps = spec.chain ?? 0;
  const falloff = spec.falloff ?? 100;
  const reach = spec.jump ?? 0;
  for (let n = 0; n < jumps; n++) {
    dmg = floor((dmg * falloff) / 100);
    if (dmg < 1) return;
    let best: CreepState | undefined;
    let bestD = Infinity;
    for (const c of state.creeps) {
      if (!c.dead && !hit.has(c.id) && seen(c)) {
        const dx = c._x - x;
        const dy = c._y - y;
        const d = dx * dx + dy * dy;
        if (d <= reach * reach && d < bestD) {
          best = c;
          bestD = d;
        }
      }
    }
    if (!best) return;
    hit.add(best.id);
    push(out, { kind: "zap", x1: x, y1: y, x: best._x, y: best._y, damage: spec.damage });
    x = best._x;
    y = best._y;
    hurt(state, best, bonus(state, spec, best, dmg), spec.damage, out);
  }
}

function land(state: SimState, shot: ShotState, out?: SimEvent[]): void {
  const spec = state._stats[shot.tower][shot.rank - 1];
  const target = state._byId.get(shot.target);
  if (spec.misfire && random(state.rng, 100) <= spec.misfire) {
    const x = target ? target._x : shot.ax;
    const y = target ? target._y : shot.ay;
    push(out, { kind: "misfire", x, y });
    return;
  }
  let base = spec.dmg;
  if (spec.crit && random(state.rng, 100) <= spec.crit.pct) {
    base = floor((base * spec.crit.mult) / 100);
    if (target) push(out, { kind: "crit", x: target._x, y: target._y });
  }
  if (shot.pct !== 100) base = floor((base * shot.pct) / 100);
  if (spec.splash) {
    const x = target ? target._x : shot.ax;
    const y = target ? target._y : shot.ay;
    if (target && spec.stun) stun(state, target, spec.stun);
    for (const other of state.creeps) {
      if (!other.dead && seen(other) && !flying(other) && inRange(other, x, y, spec.splash)) {
        afflict(state, spec, other, true);
        hurt(state, other, bonus(state, spec, other, base), spec.damage, out);
      }
    }
    push(out, { kind: "blast", x, y, r: spec.splash, tower: shot.tower, rank: shot.rank });
  } else if (target) {
    afflict(state, spec, target);
    push(out, { kind: "hit", tower: shot.tower, rank: shot.rank, x: target._x, y: target._y, sx: shot.sx, sy: shot.sy });
    hurt(state, target, bonus(state, spec, target, base), spec.damage, out);
    if (spec.chain) chain(state, target, base, spec, out);
  }
}

function bursts(state: SimState, out?: SimEvent[]): void {
  const queue = state._bursts;
  let i = 0;
  while (i < queue.length) {
    const burst = queue[i];
    i += 1;
    for (const c of state.creeps) {
      if (!c.dead && seen(c) && !flying(c) && inRange(c, burst.x, burst.y, BURST)) hurt(state, c, burst.dmg, "magic", out);
    }
    push(out, { kind: "burst", x: burst.x, y: burst.y, r: BURST });
  }
  queue.length = 0;
}

const picked: CreepState[] = [];

function alreadyPicked(c: CreepState): boolean {
  return picked.includes(c);
}

function targets(state: SimState, x: number, y: number, range: number, hitsAir: boolean, n: number, stuns: boolean): CreepState[] {
  picked.length = 0;
  const paths = state._geo.paths;
  const tick = state.tick;
  for (let i = 0; i < n; i++) {
    let best: CreepState | undefined;
    let bestLeft = Infinity;
    let fresh: CreepState | undefined;
    let freshLeft = Infinity;
    for (const c of state.creeps) {
      if (!c.dead && seen(c) && (hitsAir || !flying(c)) && inRange(c, x, y, range) && !alreadyPicked(c)) {
        const left = paths[c.path - 1].len - c.d;
        if (left < bestLeft) {
          best = c;
          bestLeft = left;
        }
        if (stuns && c.steadyEnd < tick && left < freshLeft) {
          fresh = c;
          freshLeft = left;
        }
      }
    }
    const choice = fresh ?? best;
    if (!choice) break;
    picked.push(choice);
  }
  return picked;
}

function aura(state: SimState, self: TowerState, field: "haste" | "might", x: number, y: number): number {
  let best = 0;
  for (const other of state.towers) {
    if (other === self) continue;
    const spec = state._stats[other.kind][other.rank - 1];
    const value = spec[field];
    if (value && value > best && spec.aura) {
      const [ox, oy] = towerXY(other);
      if ((ox - x) * (ox - x) + (oy - y) * (oy - y) <= spec.aura * spec.aura) best = value;
    }
  }
  return best;
}

function cooldown(state: SimState, t: TowerState, spec: RankSpec, x: number, y: number): number {
  let haste = aura(state, t, "haste", x, y);
  if (state.lustEnd >= state.tick) haste += state.lust;
  haste = Math.min(MAX_HASTE, haste);
  return haste > 0 ? Math.max(1, floor((spec.cd * (100 - haste)) / 100)) : spec.cd;
}

function fire(state: SimState, t: TowerState, out?: SimEvent[]): void {
  const spec = state._stats[t.kind][t.rank - 1];
  const [x, y] = towerXY(t);
  const hitsAir = spec.air === true;
  const pct = 100 + aura(state, t, "might", x, y);
  if (spec.pulse) {
    let hit = false;
    const base = pct !== 100 ? floor((spec.dmg * pct) / 100) : spec.dmg;
    for (const c of state.creeps) {
      if (!c.dead && seen(c) && (hitsAir || !flying(c)) && inRange(c, x, y, spec.range)) {
        hit = true;
        afflict(state, spec, c);
        hurt(state, c, bonus(state, spec, c, base), spec.damage, out);
      }
    }
    if (hit) {
      t.cd = cooldown(state, t, spec, x, y);
      push(out, { kind: "pulse", id: t.id, tower: t.kind, rank: t.rank, x, y, r: spec.range });
    }
    return;
  }
  const aimed = targets(state, x, y, spec.range, hitsAir, spec.multi ?? 1, Boolean(spec.stun));
  if (aimed.length === 0) return;
  for (const c of aimed) {
    const dx = c._x - x;
    const dy = c._y - y;
    const travel = Math.max(1, Math.ceil(Math.sqrt(dx * dx + dy * dy) / (spec.shot || 1)));
    state.shots.push({
      id: state.nextId,
      tower: t.kind,
      rank: t.rank,
      from: t.id,
      target: c.id,
      fire: state.tick,
      land: state.tick + travel,
      sx: x,
      sy: y,
      ax: floor(c._x),
      ay: floor(c._y),
      pct,
    });
    state.nextId += 1;
  }
  t.cd = cooldown(state, t, spec, x, y);
  push(out, { kind: "fire", id: t.id, tower: t.kind, rank: t.rank });
}

function compact<T extends { dead?: boolean }>(list: T[]): void {
  let n = 0;
  for (let i = 0; i < list.length; i++) {
    const value = list[i];
    if (!value.dead) list[n++] = value;
  }
  list.length = n;
}

function births(state: SimState, out?: SimEvent[]): void {
  const queue = state._births;
  const born = queue.splice(0, queue.length);
  for (const birth of born) spawnCreep(state, birth.kind, birth.path, birth.d, birth.scale, birth.wave, out);
}

function cast(state: SimState, hero: TowerState): SimEvent[] {
  const out: SimEvent[] = [];
  const ability = towerDef(hero.kind)?.ability;
  if (!ability) return reject("nohero");
  const [x, y] = towerXY(hero);
  const tick = state.tick;
  if (ability.kind === "bloodlust") {
    state.lust = ability.pct ?? 0;
    state.lustEnd = tick + (ability.ticks ?? 0);
  } else if (ability.kind === "shield") {
    state.wardEnd = tick + (ability.ticks ?? 0);
  } else if (ability.kind === "starfall") {
    state.fall = {
      x,
      y,
      r: ability.range ?? 0,
      dmg: ability.dmg ?? 0,
      every: ability.every ?? 1,
      start: tick + 1,
      stop: tick + (ability.ticks ?? 0),
    };
  } else if (ability.kind === "wail") {
    const range = ability.range ?? 0;
    for (const c of state.creeps) {
      if (!c.dead && seen(c) && inRange(c, x, y, range)) {
        c.silenceEnd = tick + (ability.silence ?? 0);
        if (ability.stun) stun(state, c, ability.stun);
        hurt(state, c, ability.dmg ?? 0, "magic", out);
      }
    }
  }
  state.abilityCd = ability.cd ?? 0;
  bursts(state, out);
  births(state, out);
  compact(state.creeps);
  out.unshift({
    kind: "ability",
    ability: ability.kind,
    tower: hero.kind,
    id: hero.id,
    x,
    y,
    r: ability.range ?? 0,
    ticks: ability.ticks ?? 0,
  });
  return out;
}

export function apply(state: SimState, action: Action | undefined): SimEvent[] {
  if (!action || typeof action !== "object") return reject("invalid");
  if (state.over) return reject("over");
  if (action.kind === "place") {
    const check = canBuild(state, action.tower, action.c, action.r);
    if (!check.ok) return reject(check.reason);
    const cost = state._stats[action.tower][0].cost;
    const tower: TowerState = {
      id: state.nextId,
      kind: action.tower,
      c: action.c,
      r: action.r,
      rank: 1,
      cd: 0,
      spent: cost,
      stunEnd: 0,
    };
    state.nextId += 1;
    state.gold -= cost;
    state.stats.built += 1;
    state.stats.spent += cost;
    state.towers.push(tower);
    state._cells.set(cellKey(state._level.cols, tower.c, tower.r), tower);
    const def = towerDef(tower.kind);
    if (def?.hero && def.ability) {
      state.heroId = tower.id;
      state.abilityCd = def.ability.first || floor((def.ability.cd ?? 0) / 3);
    }
    return [{ kind: "placed", id: tower.id, tower: tower.kind, hero: def?.hero === true }];
  }
  if (action.kind === "upgrade" || action.kind === "sell") {
    const indexOf = state.towers.findIndex((tower) => tower.id === action.id);
    const tower = indexOf >= 0 ? state.towers[indexOf] : undefined;
    if (!tower) return reject("missing");
    if (action.kind === "sell") {
      if (towerDef(tower.kind)?.hero) return reject("hero");
      const refund = sellValue(tower);
      state.gold += refund;
      state.towers.splice(indexOf, 1);
      state._cells.delete(cellKey(state._level.cols, tower.c, tower.r));
      return [{ kind: "sold", id: tower.id, gold: refund }];
    }
    let cost = upgradeCost(state, tower);
    let rank = tower.rank + 1;
    if (action.spec) {
      const pickedSpec = tower.rank === 3 && (action.spec === 1 || action.spec === 2) ? specRank(state, tower.kind, action.spec) : null;
      if (!pickedSpec) return reject("max");
      if (!pickedSpec.open) return reject("research");
      cost = pickedSpec.spec.cost;
      rank = 3 + action.spec;
    }
    if (cost == null) return reject("max");
    if (state.gold < cost) return reject("gold");
    state.gold -= cost;
    tower.rank = rank;
    tower.spent += cost;
    state.stats.spent += cost;
    return [{ kind: "upgraded", id: tower.id, rank: tower.rank }];
  }
  if (action.kind === "wave") {
    const waves = state._level.waves;
    if (state.wave >= waves.length) return reject("nowaves");
    const early = state.active.length > 0;
    state.wave += 1;
    let pending = 0;
    for (const grp of waves[state.wave - 1].groups) pending += grp.count;
    state.active.push({ wave: state.wave, t: 0, pending, alive: 0 });
    const bonusGold = early ? earn(state, state._level.earlyBonus ?? 0) : 0;
    return [{ kind: "waveStart", wave: state.wave, bonus: bonusGold }];
  }
  if (action.kind === "ability") {
    const hero = heroTower(state);
    if (!hero) return reject("nohero");
    if (state.abilityCd > 0) return reject("cooldown");
    return cast(state, hero);
  }
  return reject("unknown");
}

/**
 * One tick, in the addon's order: spawn, move, reveal, abilities, land shots,
 * towers fire, corpse bursts, births, then waves and the win or loss.
 */
export function tick(state: SimState, out?: SimEvent[]): SimEvent[] | undefined {
  if (state.over) return out;
  state.tick += 1;
  const tickNow = state.tick;
  const level = state._level;
  const paths = state._geo.paths;
  if (state.abilityCd > 0) state.abilityCd -= 1;
  for (const active of state.active) {
    for (const grp of level.waves[active.wave - 1].groups) {
      const k = active.t - (grp.delay ?? 0);
      if (k >= 0 && k % grp.gap === 0 && k / grp.gap < grp.count) spawnGroup(state, active, grp, out);
    }
    active.t += 1;
  }
  for (const c of state.creeps) {
    if (c.dead) continue;
    c.d += speedOf(state, c);
    const path = paths[c.path - 1];
    if (c.d >= path.len) {
      const def = creepDef(c.kind);
      let lost = def?.lives ?? 1;
      const warded = state.wardEnd >= tickNow;
      if (warded) lost = 0;
      state.lives = Math.max(0, state.lives - lost);
      state.stats.leaks += 1;
      removeCreep(state, c);
      push(out, { kind: "leaked", id: c.id, creep: c.kind, lives: lost, warded, x: c._x, y: c._y });
    } else {
      const xy = pathXY(path, c.d);
      c._x = xy[0];
      c._y = xy[1];
    }
  }
  reveal(state);
  abilities(state, out);
  for (const shot of state.shots) {
    if (shot.land <= tickNow) {
      shot.dead = true;
      land(state, shot, out);
    }
  }
  for (const tower of state.towers) {
    if (tower.cd > 0) tower.cd -= 1;
    if (tower.cd <= 0 && tower.stunEnd < tickNow) fire(state, tower, out);
  }
  bursts(state, out);
  births(state, out);
  compact(state.creeps);
  compact(state.shots);
  for (let i = state.active.length - 1; i >= 0; i--) {
    const active = state.active[i];
    if (active.pending === 0 && active.alive <= 0) {
      state.active.splice(i, 1);
      const bonusSpec = level.waveBonus;
      const bonusGold = bonusSpec ? earn(state, bonusSpec.base + bonusSpec.step * active.wave) : 0;
      push(out, { kind: "waveCleared", wave: active.wave, bonus: bonusGold });
      let grower: TowerState | undefined;
      let most = 0;
      for (const tower of state.towers) {
        const spec = state._stats[tower.kind][tower.rank - 1];
        if (spec.regrow && spec.regrow > most) {
          grower = tower;
          most = spec.regrow;
        }
      }
      if (grower && state.regrown < most && state.lives > 0 && state.lives < state.maxLives) {
        state.lives += 1;
        state.regrown += 1;
        const [x, y] = towerXY(grower);
        push(out, { kind: "regrow", id: grower.id, x, y });
      }
    }
  }
  if (state.lives <= 0) {
    state.over = "lost";
    push(out, { kind: "over", result: "lost" });
  } else if (state.wave >= level.waves.length && state.active.length === 0) {
    state.over = "won";
    push(out, { kind: "over", result: "won" });
  }
  return out;
}

export function advance(state: SimState, clock: { acc: number }, elapsed: number, speed: number, out?: SimEvent[]): number {
  clock.acc += Math.min(Math.max(Number(elapsed) || 0, 0), MAX_FRAME) * (speed || 1);
  let steps = 0;
  while (clock.acc >= STEP) {
    clock.acc -= STEP;
    steps += 1;
    tick(state, out);
  }
  return steps;
}

export function creepXY(state: SimState, c: CreepState, alpha: number): [number, number] {
  if (!alpha || alpha <= 0) return [c._x, c._y];
  return pathXY(state._geo.paths[c.path - 1], c.d + speedOf(state, c) * alpha);
}

export function waveSummary(level: LevelDef, w: number): { creep: string; count: number }[] {
  const list: { creep: string; count: number }[] = [];
  const at = new Map<string, number>();
  for (const grp of level.waves[w - 1]?.groups ?? []) {
    let indexOf = at.get(grp.creep);
    if (indexOf == null) {
      indexOf = list.length;
      at.set(grp.creep, indexOf);
      list.push({ creep: grp.creep, count: 0 });
    }
    list[indexOf].count += grp.count;
  }
  return list;
}

function copyPlain(value: unknown): unknown {
  if (value == null || typeof value !== "object") return value;
  if (value instanceof Map || value instanceof Set) return undefined;
  if (Array.isArray(value)) return value.map((item) => copyPlain(item));
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (key.startsWith("_")) continue;
    out[key] = copyPlain(item);
  }
  return out;
}

export function snapshot(state: SimState): Record<string, unknown> {
  return copyPlain(state) as Record<string, unknown>;
}

export function restore(snap: Record<string, unknown> | null | undefined): { state: SimState } | { error: string } {
  if (!snap || typeof snap !== "object") return { error: "missing" };
  if (snap.schema !== SCHEMA) return { error: `schema ${String(snap.schema)}` };
  const levelId = String(snap.level ?? "");
  const level = levelById(levelId);
  if (!level) return { error: `level ${levelId}` };
  try {
    const state = copyPlain(snap) as SimState;
    state._level = level;
    index(state);
    reveal(state);
    return { state };
  } catch (err) {
    return { error: `corrupt: ${err instanceof Error ? err.message : String(err)}` };
  }
}

export function campaignOf(level: LevelDef | undefined): CampaignDef | undefined {
  return level ? campaignById(level.campaign) : undefined;
}

export function creepTags(kind: string): string[] {
  const def = creepDef(kind);
  if (!def) return [];
  const tags: string[] = [];
  if (def.boss) tags.push("boss");
  if (def.air) tags.push("flying");
  if (def.stealth) tags.push("stealthed");
  if ((def.armor ?? 0) >= 30) tags.push("armoured");
  if ((def.resist ?? 0) >= 30) tags.push("warded");
  if (def.speed >= 50) tags.push("fast");
  if (def.undead) tags.push("undead");
  if (def.demon) tags.push("demon");
  if (def.regen) tags.push("regenerates");
  if (def.heal) tags.push("heals");
  if (def.split) tags.push("splits");
  const ability = def.ability;
  if (ability) {
    tags.push(
      ability.kind === "stomp" ? "stuns towers" : ability.kind === "summon" ? "calls help" : ability.kind === "blink" ? "blinks ahead" : ability.kind,
    );
  }
  if (def.enrage) tags.push("enrages");
  return tags;
}
