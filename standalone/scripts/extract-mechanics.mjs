// Loads the addon’s pure Lua content (ForeverTD/*.lua) with Fengari and writes
// standalone/src/content/mechanics.json. Display strings stay out of this file;
// the theme pack owns names. Re-run with `npm run extract` after a content edit.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const fengari = require("fengari");
const { lua, lauxlib, lualib } = fengari;
const { to_luastring, to_jsstring } = require("fengari/src/fengaricore.js");

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "../..");
const addon = path.join(repo, "ForeverTD");
const outPath = path.join(here, "../src/content/mechanics.json");

const files = [
  "Content.lua",
  "Campaigns/Horde.lua",
  "Campaigns/Alliance.lua",
  "Campaigns/Sentinels.lua",
  "Campaigns/Forsaken.lua",
  "Story.lua",
  "Levels.lua",
];

const L = lauxlib.luaL_newstate();
lualib.luaL_openlibs(L);

function pushString(s) {
  lua.lua_pushlstring(L, to_luastring(s), s.length);
}

lua.lua_newtable(L);
files.forEach((rel, i) => {
  const src = fs.readFileSync(path.join(addon, rel), "utf8");
  pushString(src);
  lua.lua_rawseti(L, -2, i + 1);
});
lua.lua_setglobal(L, to_luastring("SOURCES"));

const program = `
local ns = {}
for i = 1, #SOURCES do
  local fn, err = load(SOURCES[i], "mod" .. i, "t")
  if not fn then error(err) end
  fn(nil, ns)
end

local SKIP = { npc = true, icon = true, alt = true, name = true, blurb = true, note = true, short = true,
  map = true, art = true, crest = true, crestAlt = true, faction = true, title = true, zone = true }
local function copy_value(v)
  local tv = type(v)
  if tv == "number" or tv == "boolean" then return v end
  if tv ~= "table" then return nil end
  local o = {}
  for k, x in pairs(v) do
    if type(k) == "string" and SKIP[k] then
      -- presentation, left for the theme pack
    elseif type(k) == "number" or type(k) == "string" then
      local cx = copy_value(x)
      if cx ~= nil or type(x) == "boolean" then o[k] = cx end
      if type(x) == "string" and (k == "damage" or k == "kind" or k == "creep" or k == "role" or k == "id") then
        o[k] = x
      end
    end
  end
  return o
end

local function group(g)
  local o = { creep = g.creep, count = g.count, gap = g.gap, delay = g.delay or 0, hp = g.hp or 100 }
  if g.path then o.path = g.path end
  return o
end

local function path_of(p)
  local points = {}
  for i, pt in ipairs(p) do points[i] = { pt[1], pt[2] } end
  local o = { points = points }
  if p.air then o.air = true end
  return o
end

local function ability(a)
  if not a then return nil end
  local o = copy_value(a)
  o.kind = a.kind
  if a.creep then o.creep = a.creep end
  return o
end

local towers = {}
for id, t in pairs(ns.Content.towers) do
  local ranks = {}
  for i, r in ipairs(t.ranks) do
    local row = copy_value(r)
    row.damage = r.damage
    if r.spec then row.spec = r.spec end
    ranks[i] = row
  end
  local o = { role = t.role, ranks = ranks }
  if t.hero then o.hero = true end
  if t.campaign then o.campaign = t.campaign end
  if t.ability then o.ability = ability(t.ability) end
  towers[id] = o
end

local creeps = {}
for id, c in pairs(ns.Content.creeps) do
  local o = copy_value(c)
  if c.split then o.split = { creep = c.split.creep, count = c.split.count } end
  if c.heal then o.heal = copy_value(c.heal) end
  if c.ability then o.ability = ability(c.ability) end
  if c.enrage then o.enrage = copy_value(c.enrage) end
  creeps[id] = o
end

local function level_of(level)
  local waves = {}
  for i, w in ipairs(level.waves) do
    local groups = {}
    for gi, g in ipairs(w) do groups[gi] = group(g) end
    local wave = { groups = groups }
    if w.hp then wave.hp = w.hp end
    waves[i] = wave
  end
  local paths = {}
  for i, p in ipairs(level.paths) do paths[i] = path_of(p) end
  local o = {
    id = level.id, campaign = level.campaign, number = level.number, index = level.index,
    length = level.length, cols = level.cols, rows = level.rows,
    gold = level.gold, lives = level.lives, paths = paths, waves = waves,
  }
  if level.waves.hp then o.hp = level.waves.hp end
  if level.airPath then o.airPath = level.airPath end
  if level.earlyBonus then o.earlyBonus = level.earlyBonus end
  if level.waveBonus then o.waveBonus = { base = level.waveBonus.base, step = level.waveBonus.step } end
  if level.blocked then
    local blocked = {}
    for i, cell in ipairs(level.blocked) do blocked[i] = { cell[1], cell[2] } end
    o.blocked = blocked
  end
  if level.unlock and level.unlock.stars then o.unlock = { stars = level.unlock.stars } end
  return o
end

local campaigns = {}
for i, camp in ipairs(ns.Content.campaigns) do
  local roster = {}
  for ri, entry in ipairs(camp.roster) do roster[ri] = { entry[1], entry[2] } end
  local levels = {}
  for li, level in ipairs(camp.levels) do levels[li] = level_of(level) end
  local o = {
    id = camp.id, index = camp.index, roster = roster, levels = levels,
    accent = { camp.color[1], camp.color[2], camp.color[3] },
  }
  if camp.unlock and camp.unlock.stars then o.unlock = { stars = camp.unlock.stars } end
  if camp.hero then o.hero = { kind = camp.hero.kind, at = camp.hero.at } end
  campaigns[i] = o
end

local order = {}
for i, kind in ipairs(ns.Content.towerOrder) do order[i] = kind end

local payload = {
  source = "ForeverTD content tables, mechanics only",
  schema = 1,
  towers = towers,
  creeps = creeps,
  campaigns = campaigns,
  towerOrder = order,
}

local function json_escape(s)
  return '"' .. s:gsub('\\\\', '\\\\\\\\'):gsub('"', '\\\\"'):gsub('\\n', '\\\\n'):gsub('\\r', '\\\\r') .. '"'
end

local function is_array(t)
  local n = 0
  for k in pairs(t) do
    if type(k) ~= "number" then return false end
    n = n + 1
  end
  return n == #t
end

local function encode(v)
  local tv = type(v)
  if tv == "nil" then return "null" end
  if tv == "boolean" then return v and "true" or "false" end
  if tv == "number" then
    if v ~= v or v == math.huge or v == -math.huge then error("bad number") end
    return string.format("%.16g", v)
  end
  if tv == "string" then return json_escape(v) end
  if tv ~= "table" then error("bad type " .. tv) end
  if is_array(v) then
    local parts = {}
    for i = 1, #v do parts[i] = encode(v[i]) end
    return "[" .. table.concat(parts, ",") .. "]"
  end
  local keys = {}
  for k in pairs(v) do keys[#keys + 1] = k end
  table.sort(keys, function(a, b) return tostring(a) < tostring(b) end)
  local parts = {}
  for _, k in ipairs(keys) do
    parts[#parts + 1] = json_escape(tostring(k)) .. ":" .. encode(v[k])
  end
  return "{" .. table.concat(parts, ",") .. "}"
end

RESULT = encode(payload)
`;

if (lauxlib.luaL_loadstring(L, to_luastring(program)) !== lua.LUA_OK) {
  throw new Error(to_jsstring(lua.lua_tostring(L, -1)));
}
if (lua.lua_pcall(L, 0, 0, 0) !== lua.LUA_OK) {
  throw new Error(to_jsstring(lua.lua_tostring(L, -1)));
}
lua.lua_getglobal(L, to_luastring("RESULT"));
const json = to_jsstring(lua.lua_tostring(L, -1));
const parsed = JSON.parse(json);
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, JSON.stringify(parsed, null, 2) + "\n");
const levels = parsed.campaigns.reduce((n, c) => n + c.levels.length, 0);
console.log(
  `wrote ${outPath}: ${Object.keys(parsed.towers).length} towers, ${Object.keys(parsed.creeps).length} creeps, ${parsed.campaigns.length} campaigns, ${levels} levels`,
);
