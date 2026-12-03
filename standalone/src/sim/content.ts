// The active content pack's mechanics. Presentation never reads this for names.
import type { CampaignDef, CreepDef, LevelDef, Mechanics, TowerDef } from "./types.ts";

let pack: Mechanics | null = null;
const levels = new Map<string, LevelDef>();
const campaigns = new Map<string, CampaignDef>();

export function bindContent(next: Mechanics): void {
  pack = next;
  levels.clear();
  campaigns.clear();
  for (const camp of next.campaigns) {
    campaigns.set(camp.id, camp);
    for (const level of camp.levels) levels.set(level.id, level);
  }
}

export function content(): Mechanics {
  if (!pack) throw new Error("content pack is not loaded");
  return pack;
}

export function towerDef(kind: string): TowerDef | undefined {
  return content().towers[kind];
}

export function creepDef(kind: string): CreepDef | undefined {
  return content().creeps[kind];
}

export function levelById(id: string): LevelDef | undefined {
  return levels.get(id);
}

export function campaignById(id: string): CampaignDef | undefined {
  return campaigns.get(id);
}

export function campaignList(): CampaignDef[] {
  return content().campaigns;
}

export function levelList(): LevelDef[] {
  return content().campaigns.flatMap((camp) => camp.levels);
}
