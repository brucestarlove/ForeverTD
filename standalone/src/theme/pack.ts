// Graybox theme. Swap this module (or add another pack and point the boot at it)
// to change names, colors-on-top, and lines. The rules never import this file.
import type { AbilitySpec, CreepDef, LevelDef, RankSpec } from "../sim/types.ts";
import { creepTags } from "../sim/engine.ts";

export const GAME = {
  title: "Roadhold",
  eyebrow: "Graybox tower defense",
  currency: "marks",
  stub:
    "Graybox meshes only. Map paintings, portraits, and spoken lines from the original are not in this build. Drop in another theme pack to replace names and briefings.",
};

export const GATES = ["Cut", "Bend", "Fork", "Shelf", "Ring", "Cross", "Maze", "Pit"];

export interface CompanyTheme {
  name: string;
  title: string;
  zone: string;
  blurb: string;
}

export const COMPANIES: Record<string, CompanyTheme> = {
  horde: {
    name: "Red Company",
    title: "The First Road",
    zone: "Ash Flats",
    blurb: "A new company holds a hard country. Axes, hexes, and a captain who can rally the line.",
  },
  alliance: {
    name: "Blue Company",
    title: "Farms in Shadow",
    zone: "Green Vale",
    blurb: "Hold the valleys, the yard, and the mine. Rifles, frost, and a warden's shield.",
  },
  sentinels: {
    name: "Green Company",
    title: "Wild Border",
    zone: "Deep Wood",
    blurb: "The forest answers. Bows, thorns, and a caller of falling stars. Opens at 30 stars.",
  },
  forsaken: {
    name: "Pale Company",
    title: "The Last Watch",
    zone: "Grey Ruins",
    blurb: "Ruins, plague, and a long siege. Opens at 55 stars.",
  },
};

export interface TowerTheme {
  name: string;
  blurb: string;
  specs: [string, string];
}

export const TOWERS: Record<string, TowerTheme> = {
  headhunter: { name: "Axethrower", blurb: "Fast physical shots. Hits flyers.", specs: ["Rapid", "Venom"] },
  witchdoctor: { name: "Hexer", blurb: "Magic bolts that slow. Hits flyers.", specs: ["Lock", "Mark"] },
  earthshaker: { name: "Stomper", blurb: "A pulse that hits every ground creep nearby.", specs: ["Quake", "Crush"] },
  catapult: { name: "Lobber", blurb: "Slow splash shots. Ground only.", specs: ["Tar", "Overcharge"] },
  shaman: { name: "Chainer", blurb: "Lightning that jumps from creep to creep. Hits flyers.", specs: ["Fork", "Totem"] },
  thrall: { name: "Captain", blurb: "Chain lightning, and nearby towers fire a little faster.", specs: ["Rally", "Rally"] },
  rifleman: { name: "Rifle", blurb: "Long hard shots. Hits flyers.", specs: ["Keen", "Skycrew"] },
  frost: { name: "Frostbinder", blurb: "Light magic bolts that slow. Hits flyers.", specs: ["Shatter", "Storm"] },
  engineer: { name: "Sapper", blurb: "Slow bombs that splash. Ground only.", specs: ["Mortar", "Freeze"] },
  priest: { name: "Lantern", blurb: "A holy pulse. Extra harm to undead and demons.", specs: ["Nova", "Afterglow"] },
  paladin: { name: "Banner", blurb: "Nearby towers hit harder. Reveals the hidden. Extra harm to undead and demons.", specs: ["Aura", "Hallow"] },
  bolvar: { name: "Warden", blurb: "A heavy hammer, and nearby towers hit a little harder.", specs: ["Aegis", "Aegis"] },
  archer: { name: "Longbow", blurb: "Heavy single shots. Hits flyers.", specs: ["True", "Glaive"] },
  dryad: { name: "Thorn", blurb: "Slows and poisons. Hits flyers.", specs: ["Root", "Dose"] },
  moonwell: { name: "Well", blurb: "A pulse that hits flyers too.", specs: ["Bright", "Regrow"] },
  ancient: { name: "Hurler", blurb: "Boulders that splash. Ground only.", specs: ["Boulder", "Grasp"] },
  talon: { name: "Marker", blurb: "Marks creeps so everything hurts them more. Reveals the hidden.", specs: ["Lift", "Trio"] },
  tyrande: { name: "Star Caller", blurb: "Nearby towers hit a little harder.", specs: ["Skyfall", "Skyfall"] },
  ranger: { name: "Quickbow", blurb: "Fast shots. Hits flyers.", specs: ["Blacktip", "Volley"] },
  necromancer: { name: "Shade", blurb: "Magic bolts that slow. Hits flyers.", specs: ["Cripple", "Corpses"] },
  apothecary: { name: "Cauldron", blurb: "A plague pulse on ground creeps.", specs: ["Jump", "Weaken"] },
  meatwagon: { name: "Wagon", blurb: "Splash shots that leave a plague. Ground only.", specs: ["Spread", "Heavy"] },
  banshee: { name: "Mourner", blurb: "Curses creeps and reveals the hidden. Hits flyers.", specs: ["Agony", "Wail"] },
  sylvanas: { name: "Pale Captain", blurb: "Poisoned shots, and nearby towers hit a little harder.", specs: ["Keen Shot", "Keen Shot"] },
};

export const ROLES: Record<string, string> = {
  ranged: "Ranged",
  control: "Control",
  area: "Area",
  siege: "Siege",
  signature: "Signature",
  hero: "Hero",
};

export const ROLE_COLOR: Record<string, string> = {
  ranged: "#d7c4a3",
  control: "#7eb6d6",
  area: "#d9896a",
  siege: "#c6a15b",
  signature: "#b79cff",
  hero: "#f0c84a",
};

const ABILITY_NAME: Record<string, string> = {
  bloodlust: "Rally",
  shield: "Aegis",
  starfall: "Skyfall",
  wail: "Keen Shot",
};

const LEFT = ["Ash", "Brass", "Cinder", "Dusk", "Elm", "Flint", "Gale", "Hearth", "Iris", "Jade", "Kite", "Loom", "Moss", "Nettle", "Oak", "Pine", "Quill", "Rust", "Slate", "Thorn", "Umber", "Vesper", "Wold", "Yarrow", "Briar", "Cobble"];
const RIGHT = ["back", "bill", "claw", "drift", "fang", "grub", "horn", "jaw", "kin", "lurker", "maw", "ox", "pup", "runner", "shell", "tusk", "wing", "mite", "buck", "hare", "newt", "piker", "vole", "wisp", "cairn", "drake"];

const creepNames = new Map<string, string>();

function hash(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Stable graybox name. The mechanical id is never shown. */
export function creepLabel(id: string): string {
  const known = creepNames.get(id);
  if (known) return known;
  let n = hash(id);
  for (let bump = 0; bump < LEFT.length * RIGHT.length; bump++) {
    const name = `${LEFT[n % LEFT.length]} ${RIGHT[(n >>> 8) % RIGHT.length]}`;
    const taken = [...creepNames.values()].includes(name);
    if (!taken) {
      creepNames.set(id, name);
      return name;
    }
    n += 17;
  }
  const fallback = `Wayfarer ${creepNames.size + 1}`;
  creepNames.set(id, fallback);
  return fallback;
}

export function towerLabel(id: string): string {
  return TOWERS[id]?.name ?? "Tower";
}

export function companyLabel(id: string): CompanyTheme {
  return COMPANIES[id] ?? { name: "Company", title: "Road", zone: "Field", blurb: "" };
}

export function levelLabel(level: LevelDef): { zone: string; name: string } {
  const company = companyLabel(level.campaign);
  const gate = GATES[level.number - 1] ?? `Gate ${level.number}`;
  return { zone: company.zone, name: gate };
}

export function abilityName(kind: string | undefined): string {
  if (!kind) return "Ability";
  return ABILITY_NAME[kind] ?? "Ability";
}

/** UI seconds. The rules run at 30 ticks a game second, and 1x plays two game seconds per real second. */
export function clock(ticks: number): string {
  const seconds = Math.max(0, Math.ceil(ticks / 60));
  if (seconds < 60) return `${seconds}s`;
  const min = Math.floor(seconds / 60);
  const sec = seconds % 60;
  return `${min}:${String(sec).padStart(2, "0")}`;
}

export function rankLine(spec: RankSpec): string {
  const bits: string[] = [
    `${spec.dmg} dmg`,
    `${(spec.range / 1000).toFixed(1)} cells`,
    `every ${clock(spec.cd)}`,
    spec.damage,
    spec.air ? "hits flyers" : "ground only",
  ];
  if (spec.multi && spec.multi > 1) bits.push(`${spec.multi} targets`);
  if (spec.splash) bits.push(`splash ${(spec.splash / 1000).toFixed(1)}`);
  if (spec.pulse) bits.push("hits all in range");
  if (spec.chain) bits.push(`jumps ${spec.chain}`);
  if (spec.slow) bits.push(`slow ${spec.slow}% for ${clock(spec.slowTicks ?? 0)}`);
  if (spec.stun) bits.push(`stun ${clock(spec.stun)}`);
  if (spec.dot) bits.push(`${spec.dot.dmg * spec.dot.seconds} poison over ${spec.dot.seconds / 2}s`);
  if (spec.spread) bits.push("poison jumps");
  if (spec.vuln) bits.push(`+${spec.vuln.pct}% damage taken`);
  if (spec.bane) bits.push("corpses explode");
  if (spec.holy) bits.push(`+${spec.holy}% vs undead and demons`);
  if (spec.airBonus) bits.push(`+${spec.airBonus}% vs flyers`);
  if (spec.bonusVsSlowed) bits.push(`+${spec.bonusVsSlowed}% vs slowed`);
  if (spec.crit) bits.push(`${spec.crit.pct}% crit`);
  if (spec.misfire) bits.push(`${spec.misfire}% misfire`);
  if (spec.haste) bits.push(`+${spec.haste}% fire rate aura`);
  if (spec.might) bits.push(`+${spec.might}% damage aura`);
  if (spec.reveal) bits.push("reveals hidden");
  if (spec.regrow) bits.push(`restores up to ${spec.regrow} lives`);
  return bits.join(" · ");
}

export function abilityLine(ability: AbilitySpec): string {
  const name = abilityName(ability.kind);
  if (ability.kind === "bloodlust") return `${name}: towers fire ${ability.pct}% faster for ${clock(ability.ticks ?? 0)}. Ready again in ${clock(ability.cd ?? 0)}.`;
  if (ability.kind === "shield") return `${name}: leaks cost no lives for ${clock(ability.ticks ?? 0)}. Ready again in ${clock(ability.cd ?? 0)}.`;
  if (ability.kind === "starfall") return `${name}: ${ability.dmg} damage near the hero for ${clock(ability.ticks ?? 0)}. Ready again in ${clock(ability.cd ?? 0)}.`;
  if (ability.kind === "wail") return `${name}: ${ability.dmg} damage, a short stop, and no healing for ${clock(ability.silence ?? 0)}. Ready again in ${clock(ability.cd ?? 0)}.`;
  return name;
}

const TAG_LINE: Record<string, string> = {
  flying: "Flyers. Only some towers can reach them.",
  stealthed: "Something is hiding. A tower that reveals can see it.",
  armoured: "Armour shrugs off physical hits.",
  warded: "Wards shrug off magic.",
  heals: "A healer is mending the ones around it. Kill it first.",
  splits: "These split when they die.",
  "stuns towers": "That one stuns nearby towers. Don't stack them.",
  "calls help": "That one calls help.",
  "blinks ahead": "That one blinks further down the road.",
  enrages: "It gets faster when it's hurt.",
  boss: "A boss is on the road.",
  regenerates: "These knit themselves back together.",
  fast: "Fast ones. Catch them on the bends.",
  undead: "Undead. Holy hits harder.",
  demon: "Demons. Holy hits harder.",
};

export function briefing(level: LevelDef, creepOf: (id: string) => CreepDef | undefined): { speaker: string; text: string } {
  const company = companyLabel(level.campaign);
  const place = levelLabel(level);
  const tags = new Set<string>();
  for (const wave of level.waves) {
    for (const group of wave.groups) {
      for (const tag of creepTags(group.creep)) tags.add(tag);
      if (!creepOf(group.creep)) tags.add("unknown");
    }
  }
  const notes = [...tags].map((tag) => TAG_LINE[tag]).filter(Boolean);
  const lead = notes.slice(0, 3).join(" ");
  return {
    speaker: company.name,
    text: `${place.zone}, ${place.name}. ${level.waves.length} waves, ${level.lives} lives, ${level.gold} gold. ${lead}`.trim(),
  };
}

export function barkForTags(tags: string[]): string | null {
  for (const tag of tags) {
    const line = TAG_LINE[tag];
    if (line) return line;
  }
  return null;
}

export function stars(n: number): string {
  return "★★★".slice(0, n) + "☆☆☆".slice(0, 3 - n);
}
