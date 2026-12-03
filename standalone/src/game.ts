// Wires the rules, the graybox board, and the screens. The rules stay free of this file.
import mechanics from "./content/mechanics.json";
import { tone } from "./audio.ts";
import { BoardView } from "./render/board.ts";
import { bindContent, campaignById, campaignList, content, creepDef, levelById, towerDef } from "./sim/content.ts";
import {
  PACE,
  STEP,
  advance,
  apply,
  canBuild,
  creepTags,
  heroTower,
  isBlocked,
  isRoad,
  newRun,
  restore,
  snapshot,
  specRank,
  tick,
  sellValue,
  statsAt,
  towerAt,
  upgradeCost,
  waveSummary,
} from "./sim/engine.ts";
import {
  SUPPLIES,
  armoryTier,
  buy,
  campaignStars,
  campaignUnlocked,
  commit,
  difficultyUnlocked,
  freshProfile,
  levelUnlocked,
  loadoutFor,
  lockReason,
  newRunId,
  nextLevel,
  price,
  starsFor,
  totalStars,
  towerUnlocked,
  type Profile,
} from "./sim/meta.ts";
import type { SimEvent, SimState } from "./sim/types.ts";
import {
  COMPANIES,
  GAME,
  ROLES,
  TOWERS,
  abilityLine,
  abilityName,
  barkForTags,
  briefing,
  clock,
  companyLabel,
  creepLabel,
  levelLabel,
  rankLine,
  stars,
  towerLabel,
} from "./theme/pack.ts";

const SAVE_KEY = "roadhold.v1";
const AUTO_TICKS = 5 * 30;

interface Settings {
  speed: 1 | 2;
  sound: boolean;
  autoWaves: boolean;
  story: boolean;
  effects: boolean;
  scale: number;
  diag: boolean;
}

interface SavedRun {
  runId: string;
  level: string;
  difficulty: string;
  snapshot: Record<string, unknown>;
}

type Screen = "menu" | "levels" | "armory" | "battle";
type Hold = "none" | "briefing" | "pause" | "end";

const WHY: Record<string, string> = {
  gold: "Not enough gold.",
  road: "That's the road.",
  blocked: "You can't build there.",
  occupied: "There's already a tower there.",
  locked: "That tower isn't available.",
  max: "Already at the top rank.",
  nowaves: "No more waves.",
  over: "The level is over.",
  bounds: "Off the board.",
  hero: "Your hero is already on the field.",
  nohero: "Place your hero first.",
  cooldown: "Not ready yet.",
  research: "Open that specialization in the Armory first.",
  missing: "That tower is gone.",
  warmarks: "Not enough marks.",
};

let profile: Profile = freshProfile();
let settings: Settings = { speed: 1, sound: true, autoWaves: false, story: true, effects: true, scale: 1, diag: false };
let savedRun: SavedRun | null = null;
let state: SimState | null = null;
let runId = "";
let difficulty = "normal";
let screen: Screen = "menu";
let companyId = "horde";
let hold: Hold = "none";
let pausedByMenu = false;
let placing = "";
let selected = 0;
let seenTags = new Set<string>();
let idle = 0;
let finished = false;
let toastUntil = 0;
let lastPreview = "";
const clockAcc = { acc: 0 };
let board: BoardView | null = null;
let lastFrame = 0;
let saveAt = 0;

function esc(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch] ?? ch);
}

function load(): void {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return;
    const data = JSON.parse(raw) as { profile?: Profile; settings?: Settings; run?: SavedRun | null };
    if (data.profile) profile = { ...freshProfile(), ...data.profile, supplies: { ...freshProfile().supplies, ...data.profile.supplies } };
    if (data.settings) settings = { ...settings, ...data.settings };
    savedRun = data.run ?? null;
  } catch {
    profile = freshProfile();
    savedRun = null;
  }
  document.documentElement.style.setProperty("--scale", String(settings.scale));
}

function persist(): void {
  const run = state && !state.over ? { runId, level: state.level, difficulty, snapshot: snapshot(state) } : null;
  savedRun = run;
  localStorage.setItem(SAVE_KEY, JSON.stringify({ profile, settings, run }));
}

function toast(text: string): void {
  const el = document.getElementById("toast");
  if (!el) return;
  el.hidden = false;
  el.textContent = text;
  toastUntil = performance.now() + 1600;
}

function pages(): HTMLElement {
  return document.getElementById("pages")!;
}

function showPages(): void {
  pages().hidden = false;
  const stage = document.getElementById("stage");
  if (stage) stage.hidden = true;
}

function side(): HTMLElement {
  return document.getElementById("side")!;
}

function setHud(on: boolean): void {
  const hud = document.getElementById("hud");
  if (hud) hud.hidden = !on;
}

function optionBox(key: keyof Settings, label: string): string {
  const on = settings[key] === true;
  return `<label><input type="checkbox" data-set="${key}" ${on ? "checked" : ""}/> ${label}</label>`;
}

function renderMenu(): void {
  screen = "menu";
  setHud(false);
  side().hidden = true;
  showPages();
  const starsTotal = totalStars(profile);
  const cards = campaignList().map((camp) => {
    const theme = companyLabel(camp.id);
    const open = campaignUnlocked(profile, camp);
    const tally = campaignStars(profile, camp);
    const accent = `rgb(${Math.round(camp.accent[0] * 255)}, ${Math.round(camp.accent[1] * 255)}, ${Math.round(camp.accent[2] * 255)})`;
    return `<article class="card">
      <h2><i class="swatch" style="background:${accent}"></i>${esc(theme.name)}</h2>
      <p>${esc(theme.title)}. ${esc(theme.blurb)}</p>
      <p class="stars">${esc(stars(0).slice(0, 0))}${tally.normal} / ${tally.max} stars</p>
      <button type="button" data-act="company" data-id="${esc(camp.id)}" ${open ? "" : "disabled"}>${open ? "Levels" : `Opens at ${camp.unlock?.stars ?? 0} stars`}</button>
    </article>`;
  }).join("");
  const resume = savedRun && levelById(savedRun.level)
    ? `<button type="button" class="primary" data-act="resume">Resume ${esc(levelLabel(levelById(savedRun.level)!).name)}</button>`
    : "";
  pages().innerHTML = `<div class="cards">${cards}</div>
    <section class="page">
      <p>${profile.warmarks} ${GAME.currency} · ${starsTotal} stars</p>
      <div class="row">${resume}<button type="button" data-act="armory">Armory</button></div>
      <div class="options">
        ${optionBox("sound", "Sound (synthesized tones)")}
        ${optionBox("story", "Briefings")}
        ${optionBox("effects", "Full effects")}
        ${optionBox("autoWaves", "Auto waves")}
        ${optionBox("diag", "Diagnostics")}
        <label><input type="checkbox" data-set="sandbox" ${profile.sandbox ? "checked" : ""}/> Sandbox: open every company, level, and heroic</label>
        <label>Window scale <input type="range" min="0.6" max="1.6" step="0.1" value="${settings.scale}" data-set="scale"/></label>
      </div>
      <p class="muted">${esc(GAME.stub)}</p>
    </section>`;
}

function renderLevels(): void {
  screen = "levels";
  setHud(false);
  side().hidden = true;
  showPages();
  const camp = campaignById(companyId);
  if (!camp) return renderMenu();
  const theme = companyLabel(camp.id);
  const rows = camp.levels.map((level) => {
    const place = levelLabel(level);
    const open = levelUnlocked(profile, level);
    const row = profile.levels[level.id];
    const heroic = difficultyUnlocked(profile, level.id, "heroic");
    const lock = lockReason(profile, level);
    const why = !open && lock?.levelId ? "Clear the previous road" : !open && lock?.campaignStars ? `${lock.campaignStars} stars` : "";
    return `<div class="level">
      <div><strong>${level.number}. ${esc(place.name)}</strong><br/><span class="muted">${esc(place.zone)} · ${level.waves.length} waves · ${esc(level.length)}</span></div>
      <div class="stars">${esc(stars(row?.stars ?? 0))}</div>
      <button type="button" class="primary" data-act="start" data-id="${esc(level.id)}" data-diff="normal" ${open ? "" : "disabled"}>${open ? "Normal" : esc(why || "Locked")}</button>
      <button type="button" data-act="start" data-id="${esc(level.id)}" data-diff="heroic" ${heroic ? "" : "disabled"}>Heroic</button>
    </div>`;
  }).join("");
  pages().innerHTML = `<section class="page">
    <p class="eyebrow">${esc(theme.name)}</p>
    <h2>${esc(theme.title)}</h2>
    <p>${esc(theme.blurb)}</p>
    <div class="row"><button type="button" data-act="back-menu">Back</button></div>
    <div class="levels">${rows}</div>
  </section>`;
}

function renderArmory(): void {
  screen = "armory";
  setHud(false);
  side().hidden = true;
  showPages();
  const supplies = (["gold", "lives"] as const).map((key) => {
    const spec = SUPPLIES[key];
    const tier = profile.supplies[key] || 0;
    const quoted = price(profile, "supply", key);
    const name = key === "gold" ? "Field purse" : "Extra hands";
    const cost = "cost" in quoted ? `${quoted.cost} marks` : "Maxed";
    return `<div class="level"><div><strong>${name}</strong><br/><span class="muted">${spec.text} · rank ${tier}/${spec.costs.length}</span></div>
      <button type="button" data-act="buy" data-what="supply" data-id="${key}" ${"cost" in quoted ? "" : "disabled"}>${esc(cost)}</button></div>`;
  }).join("");
  const towers = content().towerOrder.filter((kind) => !towerDef(kind)?.hero).map((kind) => {
    const open = towerUnlocked(profile, kind);
    const tier = armoryTier(profile, kind);
    const quoted = price(profile, "armory", kind);
    const next = "cost" in quoted ? `${quoted.cost} marks` : open ? "Maxed" : "Locked";
    const theme = TOWERS[kind];
    return `<div class="level"><div><strong>${esc(towerLabel(kind))}</strong><br/><span class="muted">${esc(ROLES[towerDef(kind)?.role ?? ""] ?? "")} · research ${tier}/5${theme ? "" : ""}</span></div>
      <button type="button" data-act="buy" data-what="armory" data-id="${esc(kind)}" ${open && "cost" in quoted ? "" : "disabled"}>${esc(next)}</button></div>`;
  }).join("");
  pages().innerHTML = `<section class="page">
    <p class="eyebrow">Armory</p>
    <h2>${profile.warmarks} marks</h2>
    <p class="muted">Research is per tower. The purse and the extra hands apply to every company.</p>
    <div class="row"><button type="button" data-act="back-menu">Back</button></div>
    <div class="levels">${supplies}${towers}</div>
  </section>`;
}

function ensureBoard(): BoardView {
  if (board) return board;
  const stage = document.getElementById("stage");
  if (!stage) throw new Error("stage missing");
  board = new BoardView(stage);
  board.canvas.addEventListener("click", (event) => {
    if (screen !== "battle" || hold !== "none") return;
    const cell = board?.cellAt(event);
    if (cell) clickCell(cell);
  });
  return board;
}

function showBattleChrome(): void {
  screen = "battle";
  setHud(true);
  side().hidden = false;
  pages().hidden = true;
  const stage = document.getElementById("stage");
  if (stage) stage.hidden = false;
  side().innerHTML = `<div id="palette"></div><div id="hero-slot"></div><div id="inspector"></div>
    <h3 id="preview-title">Next wave</h3><ul class="waves" id="preview"></ul>
    <p id="bark" class="muted"></p>
    <div class="options">
      ${optionBox("sound", "Sound")}
      ${optionBox("story", "Briefings")}
      ${optionBox("effects", "Full effects")}
      ${optionBox("diag", "Diagnostics")}
    </div>
    <p id="diag" class="muted"></p>
    <p class="muted">Bounties pay 80%. Click a tower, then a cell beside the road. Right-click cancels. Escape pauses.</p>`;
  renderPalette();
  renderInspector();
  lastPreview = "";
  try {
    const viewBoard = ensureBoard();
    if (state) {
      viewBoard.setLevel(state._level, state._geo);
      viewBoard.sync(state, 0, settings.effects, 0);
    }
  } catch (err) {
    const note = document.createElement("p");
    note.className = "page";
    note.textContent = `The 3D board could not start. ${err instanceof Error ? err.message : String(err)}`;
    stage?.appendChild(note);
  }
}

function renderPalette(): void {
  const el = document.getElementById("palette");
  if (!el || !state) return;
  el.innerHTML = state.loadout.towers.map((kind) => {
    const spec = statsAt(state!, kind, 1);
    const theme = TOWERS[kind];
    const armed = placing === kind ? " armed" : "";
    return `<button type="button" class="tower-btn${armed}" data-act="arm" data-id="${esc(kind)}">
      <strong>${esc(towerLabel(kind))}</strong>
      <small>${esc(ROLES[towerDef(kind)?.role ?? ""] ?? "")} · ${spec?.cost ?? 0} gold</small>
      <small>${esc(theme?.blurb ?? "")}</small>
    </button>`;
  }).join("");
  const heroEl = document.getElementById("hero-slot");
  if (!heroEl) return;
  const kind = state.loadout.hero;
  if (!kind) {
    heroEl.innerHTML = "";
    return;
  }
  const hero = heroTower(state);
  const ability = towerDef(kind)?.ability;
  if (!hero) {
    heroEl.innerHTML = `<button type="button" class="tower-btn${placing === kind ? " armed" : ""}" data-act="arm" data-id="${esc(kind)}"><strong>${esc(towerLabel(kind))}</strong><small>Hero · free</small><small>${esc(ability ? abilityLine(ability) : "")}</small></button>`;
    return;
  }
  const ready = state.abilityCd <= 0;
  heroEl.innerHTML = `<button type="button" class="primary" data-act="ability" ${ready ? "" : "disabled"}>${esc(abilityName(ability?.kind))} ${ready ? "ready" : clock(state.abilityCd)}</button>`;
}

function renderInspector(): void {
  const el = document.getElementById("inspector");
  if (!el || !state) return;
  const tower = state.towers.find((item) => item.id === selected);
  if (!tower) {
    el.innerHTML = `<p class="muted">${placing ? `Placing ${esc(towerLabel(placing))}. Click an open cell.` : "Select a tower on the board, or pick one to place."}</p>`;
    return;
  }
  const spec = statsAt(state, tower.kind, tower.rank);
  const cost = upgradeCost(state, tower);
  const parts = [`<h3>${esc(towerLabel(tower.kind))}</h3>`, `<p>${esc(spec ? rankLine(spec) : "")}</p>`];
  if (cost != null) parts.push(`<button type="button" data-act="upgrade" data-id="${tower.id}">Upgrade · ${cost} gold</button>`);
  if (tower.rank === 3) {
    for (const index of [1, 2] as const) {
      const choice = specRank(state, tower.kind, index);
      const name = TOWERS[tower.kind]?.specs[index - 1] ?? `Path ${index}`;
      if (!choice) continue;
      parts.push(`<button type="button" data-act="spec" data-id="${tower.id}" data-spec="${index}" ${choice.open ? "" : "disabled"}>${esc(name)} · ${choice.spec.cost} gold</button>`);
      parts.push(`<p class="muted">${esc(rankLine(choice.spec))}</p>`);
    }
  }
  if (!towerDef(tower.kind)?.hero) parts.push(`<button type="button" class="danger" data-act="sell" data-id="${tower.id}">Sell · ${sellValue(tower)} gold</button>`);
  else {
    const ability = towerDef(tower.kind)?.ability;
    if (ability) parts.push(`<p>${esc(abilityLine(ability))}</p>`);
  }
  el.innerHTML = parts.join("");
}

function floatText(text: string, milliX: number, milliY: number, bad = false): void {
  if (!board) return;
  const host = document.getElementById("floaters");
  const point = board.project(milliX, milliY, 0.8);
  if (!host || !point) return;
  const node = document.createElement("span");
  node.className = bad ? "floater bad" : "floater";
  node.textContent = text;
  node.style.left = `${point.x}px`;
  node.style.top = `${point.y}px`;
  host.appendChild(node);
  while (host.childElementCount > 24) host.firstElementChild?.remove();
  window.setTimeout(() => node.remove(), 800);
}

function showVeil(title: string, body: string, actions: string): void {
  const veil = document.getElementById("veil");
  if (!veil) return;
  veil.hidden = false;
  veil.innerHTML = `<article><h2>${esc(title)}</h2><p>${esc(body)}</p><div class="row">${actions}</div></article>`;
}

function hideVeil(): void {
  const veil = document.getElementById("veil");
  if (veil) veil.hidden = true;
}

function begin(levelId: string, diff: string, restored?: SimState, existingRunId?: string): void {
  const level = levelById(levelId);
  if (!level || !difficultyUnlocked(profile, levelId, diff)) {
    toast("That road is locked.");
    return;
  }
  difficulty = diff;
  if (restored) {
    state = restored;
    runId = existingRunId || newRunId(profile);
  } else {
    const loadout = loadoutFor(profile, diff, levelId);
    const seed = (Date.now() % 2147483646) + 1;
    state = newRun(level, loadout, seed);
    runId = newRunId(profile);
  }
  if (!state) return;
  finished = false;
  placing = "";
  selected = 0;
  seenTags = new Set();
  idle = 0;
  clockAcc.acc = 0;
  hold = "none";
  showBattleChrome();
  persist();
  const fresh = !profile.levels[levelId]?.stars;
  if (settings.story && fresh && !restored) {
    hold = "briefing";
    const line = briefing(level, creepDef);
    showVeil(line.speaker, line.text, `<button type="button" class="primary" data-act="dismiss">To battle</button>`);
  }
  tone("wave", settings.sound);
}

function handleEvents(events: SimEvent[]): void {
  if (!state) return;
  for (const event of events) {
    board?.flash(event, settings.effects);
    if (event.kind === "rejected" && event.reason) toast(WHY[event.reason] ?? event.reason);
    if (event.kind === "placed") {
      tone("place", settings.sound);
      selected = event.id ?? selected;
      placing = "";
    }
    if (event.kind === "sold") {
      tone("sell", settings.sound);
      if (selected === event.id) selected = 0;
      toast(`Sold for ${event.gold} gold.`);
    }
    if (event.kind === "upgraded") tone("place", settings.sound);
    if (event.kind === "waveStart") {
      tone("wave", settings.sound);
      if ((event.bonus ?? 0) > 0) toast(`Early call +${event.bonus} gold.`);
      bark(event.wave ?? 0);
    }
    if (event.kind === "waveCleared" && (event.bonus ?? 0) > 0) toast(`Wave clear +${event.bonus} gold.`);
    if (event.kind === "killed" && event.gold) floatText(`+${event.gold}`, event.x ?? 0, event.y ?? 0);
    if (event.kind === "leaked") {
      tone("leak", settings.sound);
      floatText(event.warded ? "blocked" : `-${event.lives ?? 1}`, event.x ?? 0, event.y ?? 0, true);
    }
    if (event.kind === "ability") tone("ability", settings.sound);
    if (event.kind === "regrow") toast("A life grew back.");
    if (event.kind === "over") finish();
  }
  board?.setSelected(selected);
  if (events.some((event) => event.kind === "placed" || event.kind === "sold" || event.kind === "upgraded")) {
    renderPalette();
    renderInspector();
  }
}

function bark(wave: number): void {
  if (!state || !settings.story) return;
  const summary = waveSummary(state._level, wave);
  const fresh: string[] = [];
  for (const row of summary) {
    for (const tag of creepTags(row.creep)) {
      if (!seenTags.has(tag)) {
        seenTags.add(tag);
        fresh.push(tag);
      }
    }
  }
  const line = barkForTags(fresh);
  const el = document.getElementById("bark");
  if (el && line) el.textContent = line;
}

function finish(): void {
  if (!state || finished || !state.over) return;
  finished = true;
  hold = "end";
  const result = commit(profile, {
    runId,
    level: state.level,
    difficulty,
    won: state.over === "won",
    lives: state.lives,
    maxLives: state.maxLives,
    kills: state.stats.kills,
  });
  persist();
  tone(state.over === "won" ? "win" : "lose", settings.sound);
  const level = state._level;
  const earned = "stars" in result ? result.stars : starsFor(state.over === "won", state.lives, state.maxLives);
  const reward = "reward" in result ? result.reward : null;
  const opened = "opened" in result
    ? [
        ...result.opened.towers.map((kind) => towerLabel(kind)),
        ...result.opened.campaigns.map((camp) => companyLabel(camp.id).name),
      ]
    : [];
  const next = nextLevel(level);
  const nextOpen = next && levelUnlocked(profile, next);
  const body = [
    state.over === "won" ? "The road holds." : "The road broke.",
    reward ? `${reward.total} marks (${reward.base} base${reward.firstClear ? `, ${reward.firstClear} first clear` : ""}${reward.starBonus ? `, ${reward.starBonus} stars` : ""}${reward.finale ? `, ${reward.finale} finale` : ""}).` : "",
    opened.length ? `Opened: ${opened.join(", ")}.` : "",
  ].filter(Boolean).join(" ");
  const actions = [
    `<button type="button" data-act="retry">Retry</button>`,
    nextOpen ? `<button type="button" class="primary" data-act="next">Next road</button>` : "",
    `<button type="button" data-act="back-menu">Menu</button>`,
  ].join("");
  showVeil(`${stars(earned)}  ${state.over === "won" ? "Victory" : "Defeat"}`, body, actions);
}

function act(action: Parameters<typeof apply>[1]): void {
  if (!state) return;
  handleEvents(apply(state, action));
  persist();
}

function clickCell(cell: { c: number; r: number }): void {
  if (!state || hold !== "none") return;
  const occupied = towerAt(state, cell.c, cell.r);
  if (placing) {
    act({ kind: "place", tower: placing, c: cell.c, r: cell.r });
    return;
  }
  if (occupied) {
    selected = occupied.id;
    board?.setSelected(selected);
    renderInspector();
    return;
  }
  selected = 0;
  board?.setSelected(0);
  renderInspector();
}

function hover(cell: { c: number; r: number } | null): void {
  if (!board || !state) return;
  if (!cell) {
    board.setHover(null, null);
    if (!selected) board.setRange(null, null, true);
    return;
  }
  if (placing) {
    const check = canBuild(state, placing, cell.c, cell.r);
    board.setHover(cell, check.ok);
    const range = statsAt(state, placing, 1)?.range ?? null;
    board.setRange(cell, range, check.ok);
    return;
  }
  const tower = towerAt(state, cell.c, cell.r);
  const open = !isRoad(state, cell.c, cell.r) && !isBlocked(state, cell.c, cell.r) && !tower;
  board.setHover(cell, open);
  const selectedTower = state.towers.find((item) => item.id === selected);
  if (selectedTower) {
    const range = statsAt(state, selectedTower.kind, selectedTower.rank)?.range ?? null;
    board.setRange({ c: selectedTower.c, r: selectedTower.r }, range, true);
  } else board.setRange(null, null, true);
}

function refreshHud(): void {
  if (!state || screen !== "battle") return;
  const gold = document.getElementById("gold");
  const lives = document.getElementById("lives");
  const wave = document.getElementById("wave");
  const waveBtn = document.getElementById("wave-btn");
  const autoBtn = document.getElementById("auto-btn");
  const pauseBtn = document.getElementById("pause-btn");
  if (gold) gold.textContent = `${state.gold} gold`;
  if (lives) lives.textContent = `${state.lives} lives`;
  if (wave) wave.textContent = `Wave ${state.wave}/${state._level.waves.length}`;
  if (waveBtn) {
    const early = state.active.length > 0;
    const pay = Math.floor(((state._level.earlyBonus ?? 0) * 80) / 100);
    waveBtn.textContent = state.over ? "Done" : early && pay ? `Call early (+${pay})` : state.wave === 0 ? "Start wave" : "Call wave";
    const autoIn = settings.autoWaves && !state.over && state.wave > 0 && state.wave < state._level.waves.length && state.active.length === 0;
    if (autoIn) waveBtn.textContent = `Auto ${Math.max(1, Math.ceil((AUTO_TICKS - idle) / (30 * PACE)))}s`;
  }
  if (autoBtn) autoBtn.textContent = settings.autoWaves ? "Auto on" : "Auto off";
  const speedBtn = document.querySelector<HTMLButtonElement>('[data-act="speed"]');
  if (speedBtn) speedBtn.textContent = `${settings.speed}×`;
  if (pauseBtn) pauseBtn.textContent = hold === "pause" ? "Resume" : "Pause";
  const heroBtn = document.querySelector<HTMLButtonElement>("#hero-slot button[data-act='ability']");
  if (heroBtn && state.loadout.hero) {
    const ability = towerDef(state.loadout.hero)?.ability;
    const ready = state.abilityCd <= 0;
    heroBtn.disabled = !ready;
    heroBtn.textContent = `${abilityName(ability?.kind)} ${ready ? "ready" : clock(state.abilityCd)}`;
  }
  const previewKey = `${state.wave}:${state.active.length}:${state._level.id}`;
  if (previewKey !== lastPreview) {
    lastPreview = previewKey;
    const upcoming = state.active.length > 0 || state.wave === 0 ? Math.max(1, state.wave || 1) : Math.min(state._level.waves.length, state.wave + 1);
    const showingCurrent = state.active.length > 0;
    const title = document.getElementById("preview-title");
    if (title) title.textContent = showingCurrent ? `Wave ${state.wave}` : `Next · wave ${upcoming}`;
    const list = document.getElementById("preview");
    if (list) {
      list.innerHTML = waveSummary(state._level, upcoming).map((row) => {
        const tags = creepTags(row.creep).join(", ");
        return `<li><strong>${esc(creepLabel(row.creep))}</strong> × ${row.count}<br/><small>${esc(tags)}</small></li>`;
      }).join("");
    }
  }
  const diag = document.getElementById("diag");
  if (diag) {
    diag.textContent = settings.diag
      ? `tick ${state.tick} · creeps ${state.creeps.length} · towers ${state.towers.length} · shots ${state.shots.length} · seed ${state.seed}`
      : "";
  }
}

function frame(now: number): void {
  const dt = Math.min(0.05, lastFrame ? (now - lastFrame) / 1000 : 0);
  lastFrame = now;
  if (toastUntil && now > toastUntil) {
    const el = document.getElementById("toast");
    if (el) el.hidden = true;
    toastUntil = 0;
  }
  if (screen === "battle" && state && board) {
    if (hold === "none" && !state.over) {
      const events: SimEvent[] = [];
      const steps = advance(state, clockAcc, dt, settings.speed * PACE, events);
      if (steps > 0 && settings.autoWaves && !state.over && state.wave > 0 && state.wave < state._level.waves.length && state.active.length === 0) {
        idle += steps;
        if (idle >= AUTO_TICKS) {
          idle = 0;
          events.push(...apply(state, { kind: "wave" }));
        }
      } else if (steps > 0) idle = 0;
      if (events.length) handleEvents(events);
      if (now > saveAt) {
        saveAt = now + 2000;
        persist();
      }
    }
    const alpha = hold === "none" ? clockAcc.acc / STEP : 0;
    board.sync(state, alpha, settings.effects, dt);
    refreshHud();
  }
  requestAnimationFrame(frame);
}

function onAct(event: Event): void {
  const target = (event.target as HTMLElement | null)?.closest<HTMLElement>("[data-act]");
  if (!target) return;
  const action = target.dataset.act;
  const id = target.dataset.id ?? "";
  if (action === "company") {
    companyId = id;
    renderLevels();
  } else if (action === "back-menu") {
    if (screen === "battle" && state && !state.over && hold === "none") {
      hold = "pause";
      pausedByMenu = true;
    }
    renderMenu();
  } else if (action === "armory") renderArmory();
  else if (action === "start") begin(id, target.dataset.diff || "normal");
  else if (action === "resume" && savedRun) {
    const restored = restore(savedRun.snapshot);
    if ("error" in restored) {
      toast("That save could not be restored.");
      savedRun = null;
      persist();
    } else begin(savedRun.level, savedRun.difficulty, restored.state, savedRun.runId);
  } else if (action === "menu") {
    if (state && !state.over && hold === "none") {
      hold = "pause";
      pausedByMenu = true;
    }
    renderMenu();
  } else if (action === "dismiss") {
    if (hold === "briefing") hold = "none";
    hideVeil();
    if (state) profile.seen[state.level] = true;
    persist();
  } else if (action === "pause") {
    if (!state || state.over) return;
    if (hold === "pause") {
      hold = "none";
      hideVeil();
    } else if (hold === "none") {
      hold = "pause";
      showVeil("Paused", "The road waits, mid-wave included.", `<button type="button" class="primary" data-act="pause">Resume</button>`);
    }
    pausedByMenu = false;
  } else if (action === "speed") settings.speed = settings.speed === 2 ? 1 : 2;
  else if (action === "auto") settings.autoWaves = !settings.autoWaves;
  else if (action === "wave") act({ kind: "wave" });
  else if (action === "arm") {
    placing = placing === id ? "" : id;
    selected = 0;
    renderPalette();
    renderInspector();
  } else if (action === "upgrade") act({ kind: "upgrade", id: Number(id) });
  else if (action === "spec") act({ kind: "upgrade", id: Number(id), spec: Number(target.dataset.spec) });
  else if (action === "sell") act({ kind: "sell", id: Number(id) });
  else if (action === "ability") act({ kind: "ability" });
  else if (action === "buy") {
    const bought = buy(profile, (target.dataset.what as "armory" | "supply") || "armory", id);
    if ("error" in bought) toast(WHY[bought.error] ?? bought.error);
    else {
      tone("buy", settings.sound);
      persist();
      renderArmory();
    }
  } else if (action === "retry" && state) begin(state.level, difficulty);
  else if (action === "next" && state) {
    const next = nextLevel(state._level);
    if (next) begin(next.id, "normal");
  }
  if (action === "speed" || action === "auto") {
    persist();
    refreshHud();
  }
}

function onChange(event: Event): void {
  const input = event.target as HTMLInputElement | null;
  const key = input?.dataset.set;
  if (!input || !key) return;
  if (key === "scale") {
    settings.scale = Math.max(0.6, Math.min(1.6, Math.round(Number(input.value) * 10) / 10));
    document.documentElement.style.setProperty("--scale", String(settings.scale));
  } else if (key === "sandbox") {
    profile.sandbox = input.checked;
    renderMenu();
  } else if (key in settings) {
    (settings as unknown as Record<string, boolean>)[key] = input.checked;
  }
  persist();
}

function pointerBoard(event: MouseEvent): void {
  if (screen !== "battle" || !board) return;
  hover(board.cellAt(event));
}

export function boot(): void {
  bindContent(mechanics as unknown as Parameters<typeof bindContent>[0]);
  for (const id of Object.keys(content().creeps)) creepLabel(id);
  for (const id of Object.keys(content().towers)) {
    if (!TOWERS[id]) throw new Error(`theme missing tower ${id}`);
  }
  for (const id of Object.keys(COMPANIES)) {
    if (!campaignById(id)) throw new Error(`theme company ${id} is not in the pack`);
  }
  load();
  document.getElementById("app")?.addEventListener("click", onAct);
  document.getElementById("app")?.addEventListener("change", onChange);
  document.getElementById("stage")?.addEventListener("mousemove", pointerBoard);
  document.getElementById("stage")?.addEventListener("contextmenu", (event) => {
    if (screen !== "battle") return;
    event.preventDefault();
    placing = "";
    renderPalette();
    renderInspector();
  });
  window.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && screen === "battle") {
      event.preventDefault();
      document.querySelector<HTMLButtonElement>('[data-act="pause"]')?.click();
    }
  });
  window.addEventListener("beforeunload", () => persist());
  window.addEventListener("resize", () => board?.resize());
  renderMenu();
  const status = document.getElementById("boot-status");
  if (status) status.textContent = "ready";
  if (new URLSearchParams(location.search).get("smoke") === "1" && status) {
    try {
      begin("horde-1", "normal");
      if (hold === "briefing") {
        hold = "none";
        hideVeil();
      }
      act({ kind: "place", tower: "headhunter", c: 1, r: 1 });
      act({ kind: "wave" });
      if (state) {
        for (let n = 0; n < 50; n++) tick(state);
        board?.sync(state, 0, true, 0);
      }
      status.textContent = state
        ? `smoke gold=${state.gold} towers=${state.towers.length} wave=${state.wave} creeps=${state.creeps.length}`
        : "smoke-error no state";
    } catch (err) {
      status.textContent = `smoke-error ${err instanceof Error ? err.message : String(err)}`;
    }
  }
  window.__roadhold = {
    ready: true,
    start: (levelId = "horde-1", diff = "normal") => begin(levelId, diff),
    screen: () => screen,
    snapshot: () => state && ({
      gold: state.gold,
      lives: state.lives,
      wave: state.wave,
      towers: state.towers.length,
      creeps: state.creeps.length,
      over: state.over,
    }),
  };
  requestAnimationFrame(frame);
}
