// Headless checks against the ported rules. Run with `npm test` from standalone/.
import fs from "node:fs";
import { bindContent } from "./content.ts";
import { apply, creepById, isRoad, newRng, newRun, pathXY, random, tick, validateLevel } from "./engine.ts";
import { levelList } from "./content.ts";
import type { LevelDef } from "./types.ts";

const mechanics = JSON.parse(fs.readFileSync(new URL("../content/mechanics.json", import.meta.url), "utf8"));
bindContent(mechanics);

let failed = 0;
function check(name: string, cond: boolean, detail = ""): void {
  if (cond) {
    console.log(`  ok   ${name}`);
    return;
  }
  failed += 1;
  console.error(`  FAIL ${name}${detail ? `: ${detail}` : ""}`);
}

const problems = levelList().flatMap((level) => validateLevel(level));
check("every level validates", problems.length === 0, problems.slice(0, 4).join(" | "));

const bent: LevelDef = {
  id: "test-line",
  campaign: "horde",
  number: 1,
  index: 0,
  length: "short",
  cols: 10,
  rows: 3,
  gold: 1000,
  lives: 5,
  paths: [
    { points: [[0, 1], [3, 1], [3, 3], [11, 3]] },
    { air: true, points: [[0, 1], [11, 1]] },
  ],
  airPath: 2,
  waves: [{ groups: [{ creep: "boar", count: 1, gap: 1, delay: 0, hp: 100 }] }],
};
const bad = structuredClone(bent);
bad.paths = [{ points: [[0, 1], [5, 3]] }];
check("diagonal road is refused", validateLevel(bad).length > 0);

const walk = newRun(bent, undefined, 3);
if (!walk) throw new Error("walk run missing");
const path = walk._geo.paths[0];
check("path length", path.len === 3000 + 2000 + 8000, String(path.len));
const corner = pathXY(path, 3000);
check("corner", corner[0] === 2500 && corner[1] === 500, corner.join(","));
const down = pathXY(path, 4000);
check("down the column", down[0] === 2500 && down[1] === 1500, down.join(","));
check("road cells", isRoad(walk, 3, 2) && isRoad(walk, 1, 1) && !isRoad(walk, 1, 2));
apply(walk, { kind: "wave" });
const steps = Math.ceil(path.len / 33) + 2;
for (let i = 0; i < steps; i++) tick(walk);
check("a leak costs a life", walk.lives === 4, String(walk.lives));
check("the only wave is won", walk.over === "won", String(walk.over));

const rng = newRng(0);
let rngOk = true;
for (let i = 0; i < 10000; i++) {
  const roll = random(rng, 6);
  if (roll < 1 || roll > 6 || roll !== Math.floor(roll)) rngOk = false;
}
check("prng stays in range", rngOk && rng.s > 0 && rng.s < 2147483647, String(rng.s));

function playFrost(): number {
  const level: LevelDef = {
    ...bent,
    id: "test-frost",
    paths: [
      { points: [[0, 2], [11, 2]] },
      { air: true, points: [[0, 1], [11, 1]] },
    ],
    waves: [{ groups: [{ creep: "scorpid", count: 1, gap: 1, delay: 0, hp: 1000 }] }],
  };
  return level.cols;
}

const frostLevel: LevelDef = {
  ...bent,
  id: "test-frost",
  paths: [
    { points: [[0, 2], [11, 2]] },
    { air: true, points: [[0, 1], [11, 1]] },
  ],
  waves: [{ groups: [{ creep: "scorpid", count: 1, gap: 1, delay: 0, hp: 1000 }] }],
};
playFrost();
const plain = newRun(frostLevel, undefined, 1);
const slowed = newRun(structuredClone(frostLevel), undefined, 1);
if (!plain || !slowed) throw new Error("frost runs missing");
apply(slowed, { kind: "place", tower: "frost", c: 2, r: 3 });
apply(plain, { kind: "wave" });
apply(slowed, { kind: "wave" });
for (let i = 0; i < 150; i++) {
  tick(plain);
  tick(slowed);
}
const plainCreep = plain.creeps[0];
const slowCreep = slowed.creeps[0];
check("slowed creep is behind", !!plainCreep && !!slowCreep && slowCreep.d < plainCreep.d, `${slowCreep?.d} vs ${plainCreep?.d}`);
check("slow percent sticks", slowCreep?.slow === 35, String(slowCreep?.slow));

const economy = newRun("horde-1", undefined, 7);
if (!economy) throw new Error("horde-1 missing");
const before = economy.gold;
const placed = apply(economy, { kind: "place", tower: "headhunter", c: 2, r: 2 });
check("place off the road", placed[0]?.kind === "placed", placed[0]?.kind);
check("gold spent", economy.gold === before - 55, String(economy.gold));
const road = apply(economy, { kind: "place", tower: "headhunter", c: 6, r: 8 });
check("road rejected", road[0]?.reason === "road", road[0]?.reason);
const sold = apply(economy, { kind: "sell", id: placed[0].id! });
check("sell refunds 70%", sold[0]?.gold === 38, String(sold[0]?.gold));

function fingerprint(seed: number): string {
  const state = newRun("horde-1", undefined, seed);
  if (!state) return "missing";
  apply(state, { kind: "place", tower: "headhunter", c: 3, r: 5 });
  apply(state, { kind: "place", tower: "witchdoctor", c: 8, r: 7 });
  apply(state, { kind: "wave" });
  for (let i = 0; i < 400; i++) tick(state);
  const creep = state.creeps[0];
  return [state.gold, state.lives, state.tick, state.stats.kills, creep ? creepById(state, creep.id)?.hp : 0, state.rng.s].join(",");
}
check("same seed replays", fingerprint(42) === fingerprint(42), fingerprint(42));

console.log(failed === 0 ? "selftest passed" : `${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
