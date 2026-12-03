// Progress between levels: stars, research currency, unlocks, and the loadout a run starts with.
// Ported from ForeverTD/Meta.lua. Currency is called marks in the interface; the rules only see numbers.
import { campaignById, campaignList, content, levelById, towerDef } from "./content.ts";
import type { CampaignDef, LevelDef, Loadout } from "./types.ts";

export interface LevelRecord {
  stars: number;
  heroicStars: number;
  wins: number;
  plays: number;
}

export interface Profile {
  warmarks: number;
  runs: number;
  claimed: string[];
  levels: Record<string, LevelRecord>;
  stats: { won: number; lost: number; kills: number };
  armory: Record<string, number>;
  supplies: { gold: number; lives: number };
  seen: Record<string, boolean>;
  sandbox?: boolean;
}

export interface RewardBreakdown {
  total: number;
  base: number;
  firstClear: number;
  starBonus: number;
  finale: number;
}

export interface RunResult {
  runId: string;
  level: string;
  difficulty: string;
  won: boolean;
  lives: number;
  maxLives: number;
  kills: number;
}

export interface CommitSummary {
  stars: number;
  previousStars: number;
  reward: RewardBreakdown;
  newBest: boolean;
  opened: { levels: LevelDef[]; towers: string[]; campaigns: CampaignDef[] };
}

export const DIFFICULTY = {
  normal: { name: "Normal", hpPct: 100, goldPct: 100, rewardPct: 100 },
  heroic: { name: "Heroic", hpPct: 130, goldPct: 80, rewardPct: 150 },
} as const;

export const REWARD: Record<string, number> = { short: 30, standard: 60, siege: 90 };
export const STAR_REWARD = 15;
export const LOSS_PCT = 25;
export const FINALE_BONUS = 100;
export const MAX_CLAIMED = 50;

export const ARMORY: { cost: number; dmgPct?: number; rangePct?: number; costPct?: number; spec?: number; text: string }[] = [
  { cost: 30, dmgPct: 10, text: "+10% damage" },
  { cost: 60, rangePct: 10, text: "+10% range" },
  { cost: 120, spec: 1, text: "Specialization 1" },
  { cost: 200, dmgPct: 10, costPct: -10, text: "+10% damage, -10% build cost" },
  { cost: 320, spec: 2, text: "Specialization 2" },
];

export const SUPPLIES = {
  gold: { costs: [100, 200, 300], step: 5, text: "+5% starting gold in every level" },
  lives: { costs: [150, 300], step: 1, text: "+1 life in every level" },
} as const;

export function freshProfile(): Profile {
  return {
    warmarks: 0,
    runs: 0,
    claimed: [],
    levels: {},
    stats: { won: 0, lost: 0, kills: 0 },
    armory: {},
    supplies: { gold: 0, lives: 0 },
    seen: {},
  };
}

export function record(profile: Profile, levelId: string): LevelRecord {
  let row = profile.levels[levelId];
  if (!row) {
    row = { stars: 0, heroicStars: 0, wins: 0, plays: 0 };
    profile.levels[levelId] = row;
  }
  return row;
}

export function totalStars(profile: Profile): number {
  let n = 0;
  for (const level of levelListSafe()) {
    const row = profile.levels[level.id];
    if (row) n += (row.stars || 0) + (row.heroicStars || 0);
  }
  return n;
}

function levelListSafe(): LevelDef[] {
  return campaignList().flatMap((camp) => camp.levels);
}

export function campaignStars(profile: Profile, camp: CampaignDef): { normal: number; heroic: number; max: number } {
  let normal = 0;
  let heroic = 0;
  for (const level of camp.levels) {
    const row = profile.levels[level.id];
    if (row) {
      normal += row.stars || 0;
      heroic += row.heroicStars || 0;
    }
  }
  return { normal, heroic, max: 3 * camp.levels.length };
}

export function starsFor(won: boolean, lives: number, maxLives: number): number {
  if (!won) return 0;
  if (lives >= maxLives) return 3;
  if (lives * 2 >= maxLives) return 2;
  return 1;
}

export function cleared(profile: Profile, levelId: string): boolean {
  const row = profile.levels[levelId];
  return row != null && (row.stars || 0) > 0;
}

export function campaignUnlocked(profile: Profile, camp: CampaignDef | string | undefined): boolean {
  const resolved = typeof camp === "string" ? campaignById(camp) : camp;
  if (!resolved) return false;
  if (profile.sandbox) return true;
  const need = resolved.unlock?.stars;
  return !(need && totalStars(profile) < need);
}

export function previousLevel(level: LevelDef): LevelDef | undefined {
  const camp = campaignById(level.campaign);
  if (!camp || level.number <= 1) return undefined;
  return camp.levels[level.number - 2];
}

export function nextLevel(level: LevelDef): LevelDef | undefined {
  const camp = campaignById(level.campaign);
  return camp?.levels[level.number];
}

export function levelUnlocked(profile: Profile, level: LevelDef | string | undefined): boolean {
  const resolved = typeof level === "string" ? levelById(level) : level;
  if (!resolved) return false;
  if (profile.sandbox) return true;
  if (!campaignUnlocked(profile, resolved.campaign)) return false;
  const previous = previousLevel(resolved);
  if (previous && !cleared(profile, previous.id)) return false;
  if (resolved.unlock?.stars && totalStars(profile) < resolved.unlock.stars) return false;
  return true;
}

export function lockReason(profile: Profile, level: LevelDef): { campaignStars?: number; levelId?: string; stars?: number } | null {
  const camp = campaignById(level.campaign);
  if (!camp) return { levelId: level.id };
  if (!campaignUnlocked(profile, camp)) return { campaignStars: camp.unlock?.stars };
  const previous = previousLevel(level);
  if (previous && !cleared(profile, previous.id)) return { levelId: previous.id };
  if (level.unlock?.stars && totalStars(profile) < level.unlock.stars) return { stars: level.unlock.stars };
  return null;
}

export function difficultyUnlocked(profile: Profile, levelId: string, difficulty: string): boolean {
  if (difficulty === "normal") return levelUnlocked(profile, levelId);
  if (difficulty === "heroic") {
    if (profile.sandbox) return levelById(levelId) != null;
    const row = profile.levels[levelId];
    return row != null && (row.stars || 0) >= 3;
  }
  return false;
}

export function towerUnlocked(profile: Profile, kind: string): boolean {
  const tower = towerDef(kind);
  if (!tower?.campaign) return false;
  const camp = campaignById(tower.campaign);
  if (!camp) return false;
  const at = tower.hero ? camp.hero?.at : camp.roster.find((entry) => entry[0] === kind)?.[1];
  const level = at ? camp.levels[at - 1] : undefined;
  return level != null && levelUnlocked(profile, level);
}

export function resumeLevel(profile: Profile, camp: CampaignDef): LevelDef {
  for (const level of camp.levels) {
    if (!cleared(profile, level.id)) return level;
  }
  return camp.levels[camp.levels.length - 1];
}

export function armoryTier(profile: Profile, kind: string): number {
  return profile.armory[kind] || 0;
}

export function price(profile: Profile, what: "armory" | "supply", key: string): { cost: number } | { error: string } {
  if (what === "armory") {
    const tower = towerDef(key);
    if (!tower || tower.hero) return { error: "unknown" };
    if (!towerUnlocked(profile, key)) return { error: "locked" };
    const next = ARMORY[armoryTier(profile, key)];
    if (!next) return { error: "max" };
    return { cost: next.cost };
  }
  const supply = SUPPLIES[key as "gold" | "lives"];
  if (!supply) return { error: "unknown" };
  const cost = supply.costs[profile.supplies[key as "gold" | "lives"] || 0];
  if (!cost) return { error: "max" };
  return { cost };
}

export function buy(profile: Profile, what: "armory" | "supply", key: string): { cost: number } | { error: string } {
  const quoted = price(profile, what, key);
  if ("error" in quoted) return quoted;
  if (profile.warmarks < quoted.cost) return { error: "warmarks" };
  profile.warmarks -= quoted.cost;
  if (what === "armory") profile.armory[key] = armoryTier(profile, key) + 1;
  else {
    const which = key as "gold" | "lives";
    profile.supplies[which] = (profile.supplies[which] || 0) + 1;
  }
  return { cost: quoted.cost };
}

export function loadoutFor(profile: Profile, difficulty: string, levelId: string): Loadout {
  const diff = DIFFICULTY[difficulty as "normal" | "heroic"] ?? DIFFICULTY.normal;
  const level = levelById(levelId);
  const camp = level ? campaignById(level.campaign) : undefined;
  const towers: string[] = [];
  const bonus: Loadout["bonus"] = {};
  const specs: Record<string, number> = {};
  for (const kind of camp?.roster.map((entry) => entry[0]) ?? []) {
    if (towerUnlocked(profile, kind)) towers.push(kind);
    const b = { dmgPct: 100, rangePct: 100, costPct: 100 };
    for (let tier = 0; tier < armoryTier(profile, kind); tier++) {
      const step = ARMORY[tier];
      b.dmgPct += step.dmgPct ?? 0;
      b.rangePct += step.rangePct ?? 0;
      b.costPct += step.costPct ?? 0;
      if (step.spec) specs[kind] = step.spec;
    }
    bonus[kind] = b;
  }
  let hero: string | null = null;
  if (camp?.hero && towerUnlocked(profile, camp.hero.kind)) hero = camp.hero.kind;
  const purse = SUPPLIES.gold.step * (profile.supplies.gold || 0);
  return {
    towers,
    hero,
    difficulty: DIFFICULTY[difficulty as "normal" | "heroic"] ? difficulty : "normal",
    hpPct: diff.hpPct,
    goldPct: Math.floor((diff.goldPct * (100 + purse)) / 100),
    lives: SUPPLIES.lives.step * (profile.supplies.lives || 0),
    bonus,
    specs,
  };
}

export function newRunId(profile: Profile): string {
  profile.runs = (profile.runs || 0) + 1;
  return `run${profile.runs}`;
}

function claimed(profile: Profile, runId: string): boolean {
  return profile.claimed.includes(runId);
}

export function rewardFor(level: LevelDef, difficulty: string, won: boolean, stars: number, previousStars: number): RewardBreakdown {
  const diff = DIFFICULTY[difficulty as "normal" | "heroic"] ?? DIFFICULTY.normal;
  const baseFull = Math.floor(((REWARD[level.length] ?? REWARD.standard) * diff.rewardPct) / 100);
  if (!won) {
    const total = Math.floor((baseFull * LOSS_PCT) / 100);
    return { total, base: total, firstClear: 0, starBonus: 0, finale: 0 };
  }
  const firstClear = previousStars === 0 ? baseFull : 0;
  const starBonus = Math.max(0, stars - previousStars) * STAR_REWARD;
  const camp = campaignById(level.campaign);
  const finale = firstClear > 0 && difficulty !== "heroic" && camp && camp.levels[camp.levels.length - 1] === level ? FINALE_BONUS : 0;
  return { total: baseFull + firstClear + starBonus + finale, base: baseFull, firstClear, starBonus, finale };
}

interface OpenSets {
  levels: Set<string>;
  towers: Set<string>;
  campaigns: Set<string>;
}

function openings(profile: Profile): OpenSets {
  const open: OpenSets = { levels: new Set(), towers: new Set(), campaigns: new Set() };
  for (const camp of campaignList()) {
    if (campaignUnlocked(profile, camp)) open.campaigns.add(camp.id);
    for (const level of camp.levels) if (levelUnlocked(profile, level)) open.levels.add(level.id);
    for (const [kind] of camp.roster) if (towerUnlocked(profile, kind)) open.towers.add(kind);
    if (camp.hero && towerUnlocked(profile, camp.hero.kind)) open.towers.add(camp.hero.kind);
  }
  return open;
}

function openedSince(before: OpenSets, after: OpenSets): CommitSummary["opened"] {
  const opened: CommitSummary["opened"] = { levels: [], towers: [], campaigns: [] };
  for (const camp of campaignList()) {
    if (after.campaigns.has(camp.id) && !before.campaigns.has(camp.id)) opened.campaigns.push(camp);
    for (const level of camp.levels) if (after.levels.has(level.id) && !before.levels.has(level.id)) opened.levels.push(level);
    const kinds = camp.roster.map((entry) => entry[0]);
    if (camp.hero) kinds.push(camp.hero.kind);
    for (const kind of kinds) if (after.towers.has(kind) && !before.towers.has(kind)) opened.towers.push(kind);
  }
  return opened;
}

export function commit(profile: Profile, result: RunResult): CommitSummary | { error: string } {
  const level = levelById(result.level);
  if (!level) return { error: "level" };
  if (!result.runId || claimed(profile, result.runId)) return { error: "claimed" };
  const before = openings(profile);
  profile.claimed.push(result.runId);
  while (profile.claimed.length > MAX_CLAIMED) profile.claimed.shift();
  const row = record(profile, level.id);
  const field = result.difficulty === "heroic" ? "heroicStars" : "stars";
  const previous = row[field] || 0;
  const stars = starsFor(result.won, result.lives, result.maxLives);
  const reward = rewardFor(level, result.difficulty, result.won, stars, previous);
  row.plays += 1;
  if (result.won) row.wins += 1;
  if (stars > previous) row[field] = stars;
  profile.warmarks += reward.total;
  if (result.won) profile.stats.won += 1;
  else profile.stats.lost += 1;
  profile.stats.kills += result.kills || 0;
  return { stars, previousStars: previous, reward, newBest: stars > previous, opened: openedSince(before, openings(profile)) };
}

export function rosterKinds(camp: CampaignDef): string[] {
  return camp.roster.map((entry) => entry[0]);
}

export function contentReady(): boolean {
  return content().campaigns.length > 0;
}
