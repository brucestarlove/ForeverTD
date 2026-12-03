// Shapes shared by the rules and the presentation. Display strings are not here.

export type DamageKind = "physical" | "magic";

export interface DotSpec {
  dmg: number;
  seconds: number;
}

export interface PctTicks {
  pct: number;
  ticks: number;
}

export interface BaneSpec {
  dmg: number;
  ticks: number;
}

export interface CritSpec {
  pct: number;
  mult: number;
}

export interface HealSpec {
  pct: number;
  range: number;
  every: number;
}

export interface SplitSpec {
  creep: string;
  count: number;
}

export interface EnrageSpec {
  below: number;
  pct: number;
}

/** Numbers only. `kind` selects a rule the engine already knows. */
export interface AbilitySpec {
  kind: string;
  cd?: number;
  first?: number;
  ticks?: number;
  pct?: number;
  range?: number;
  dmg?: number;
  every?: number;
  silence?: number;
  stun?: number;
  distance?: number;
  count?: number;
  creep?: string;
}

export interface RankSpec {
  cost: number;
  dmg: number;
  range: number;
  cd: number;
  damage: DamageKind;
  air?: boolean;
  pulse?: boolean;
  shot?: number;
  multi?: number;
  splash?: number;
  chain?: number;
  jump?: number;
  falloff?: number;
  slow?: number;
  slowTicks?: number;
  /** False clears a stun inherited from an earlier rank. */
  stun?: number | false;
  dot?: DotSpec;
  spread?: boolean;
  vuln?: PctTicks;
  bane?: BaneSpec;
  holy?: number;
  airBonus?: number;
  bonusVsSlowed?: number;
  crit?: CritSpec;
  misfire?: number;
  haste?: number;
  might?: number;
  aura?: number;
  reveal?: number;
  regrow?: number;
  spec?: number;
}

export interface TowerDef {
  role: string;
  hero?: boolean;
  campaign?: string;
  ranks: RankSpec[];
  ability?: AbilitySpec;
}

export interface CreepDef {
  hp: number;
  speed: number;
  bounty: number;
  armor?: number;
  resist?: number;
  lives?: number;
  air?: boolean;
  stealth?: boolean;
  undead?: boolean;
  demon?: boolean;
  boss?: boolean;
  size?: number;
  regen?: number;
  heal?: HealSpec;
  split?: SplitSpec;
  ability?: AbilitySpec;
  enrage?: EnrageSpec;
}

export interface WaveGroup {
  creep: string;
  count: number;
  gap: number;
  delay?: number;
  hp?: number;
  path?: number;
}

export interface WaveDef {
  hp?: number;
  groups: WaveGroup[];
}

export interface PathDef {
  air?: boolean;
  points: [number, number][];
}

export interface LevelDef {
  id: string;
  campaign: string;
  number: number;
  index: number;
  length: string;
  cols: number;
  rows: number;
  gold: number;
  lives: number;
  /** Whole-level health percent. Multiplies every group. */
  hp?: number;
  airPath?: number;
  earlyBonus?: number;
  waveBonus?: { base: number; step: number };
  paths: PathDef[];
  blocked?: [number, number][];
  waves: WaveDef[];
  unlock?: { stars: number };
}

export interface CampaignDef {
  id: string;
  index: number;
  accent: [number, number, number];
  roster: [string, number][];
  hero?: { kind: string; at: number };
  unlock?: { stars: number };
  levels: LevelDef[];
}

export interface Mechanics {
  towers: Record<string, TowerDef>;
  creeps: Record<string, CreepDef>;
  campaigns: CampaignDef[];
  towerOrder: string[];
}

export interface Bonus {
  dmgPct?: number;
  rangePct?: number;
  costPct?: number;
}

export interface Loadout {
  towers: string[];
  hero?: string | null;
  difficulty: string;
  hpPct: number;
  goldPct: number;
  lives: number;
  bonus: Record<string, Bonus>;
  specs: Record<string, number>;
}

export interface CreepState {
  id: number;
  kind: string;
  path: number;
  d: number;
  hp: number;
  maxHp: number;
  wave: number;
  scale: number;
  slow: number;
  slowEnd: number;
  stunEnd: number;
  steadyEnd: number;
  cd: number;
  dot: number;
  dotEnd: number;
  spread: number;
  vuln: number;
  vulnEnd: number;
  bane: number;
  baneEnd: number;
  silenceEnd: number;
  raged: number;
  acd: number;
  dead?: boolean;
  _x: number;
  _y: number;
  _seen?: boolean;
}

export interface TowerState {
  id: number;
  kind: string;
  c: number;
  r: number;
  rank: number;
  cd: number;
  spent: number;
  stunEnd: number;
}

export interface ShotState {
  id: number;
  tower: string;
  rank: number;
  from: number;
  target: number;
  fire: number;
  land: number;
  sx: number;
  sy: number;
  ax: number;
  ay: number;
  pct: number;
  dead?: boolean;
}

export interface ActiveWave {
  wave: number;
  t: number;
  pending: number;
  alive: number;
}

export interface Birth {
  kind: string;
  path: number;
  d: number;
  scale: number;
  wave: number;
}

export interface Burst {
  x: number;
  y: number;
  dmg: number;
}

export interface Starfall {
  x: number;
  y: number;
  r: number;
  dmg: number;
  every: number;
  start: number;
  stop: number;
}

export interface RunStats {
  kills: number;
  leaks: number;
  built: number;
  spent: number;
}

export interface PathGeom {
  air: boolean;
  x: number[];
  y: number[];
  cum: number[];
  len: number;
}

export interface Geometry {
  paths: PathGeom[];
  road: Set<number>;
  blocked: Set<number>;
}

export interface SimState {
  schema: number;
  level: string;
  seed: number;
  rng: { s: number };
  tick: number;
  gold: number;
  lives: number;
  maxLives: number;
  wave: number;
  active: ActiveWave[];
  creeps: CreepState[];
  towers: TowerState[];
  shots: ShotState[];
  nextId: number;
  over: false | "won" | "lost";
  loadout: Loadout;
  stats: RunStats;
  purse: number;
  abilityCd: number;
  lust: number;
  lustEnd: number;
  wardEnd: number;
  regrown: number;
  heroId?: number;
  fall: Starfall | null;
  _level: LevelDef;
  _geo: Geometry;
  _stats: Record<string, RankSpec[]>;
  _allowed: Record<string, true>;
  _byId: Map<number, CreepState>;
  _cells: Map<number, TowerState>;
  _births: Birth[];
  _bursts: Burst[];
}

export interface SimEvent {
  kind: string;
  reason?: string;
  id?: number;
  tower?: string;
  rank?: number;
  hero?: boolean;
  creep?: string;
  x?: number;
  y?: number;
  x1?: number;
  y1?: number;
  sx?: number;
  sy?: number;
  gold?: number;
  bonus?: number;
  wave?: number;
  lives?: number;
  warded?: boolean;
  boss?: boolean;
  r?: number;
  ability?: string;
  ticks?: number;
  result?: string;
  damage?: string;
}

export type Action =
  | { kind: "place"; tower: string; c: number; r: number }
  | { kind: "upgrade"; id: number; spec?: number | null }
  | { kind: "sell"; id: number }
  | { kind: "wave" }
  | { kind: "ability" };
