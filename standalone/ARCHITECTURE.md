# Architecture

Roadhold is a browser port of the ForeverTD rules. The addon folder is the source of the numbers and is not modified at runtime.

## Stack

- **Vite 7** and **TypeScript** for the app.
- **Three.js r187** (`three@0.187.0`) for the board. The camera is a fixed three-quarter view. Towers, creeps, shots, and rings are simple meshes. There is no asset pipeline and no original art.
- The rules are plain TypeScript with no renderer imports. A content JSON file holds the numbers. A theme module holds names and lines.
- Progress is in `localStorage`. Sound is a few synthesized tones, not sampled audio.

This follows the current Three.js install guidance (Vite plus the `three` package and `three/addons` style imports), the data-driven tower-defense shape (config objects, a fixed 30 Hz step, simulation kept apart from presentation, range and economy and the next wave kept visible), and the Three.js game-director note to get a playable loop running and then verify it. The request asked for graybox art, so the board stays procedural meshes instead of generated models.

## How a theme pack swaps

Systems never branch on a display name. They use ids (`headhunter`, `horde-1`) and ability kinds (`bloodlust`, `stomp`, `shield`).

- `src/content/mechanics.json` is towers, creeps, paths, waves, costs, and cooldowns. Rebuild it with `npm run extract` after editing the addon’s Lua tables. The extractor drops icons, portraits, and prose.
- `src/theme/pack.ts` is the graybox pack: company names, tower names, specialization labels, creep labels, briefing text, and role colors. Point `src/game.ts` at another module with the same exports to restyle the game. The JSON does not need to change.
- Mesh choice is by role (`ranged`, `control`, `area`, `siege`, `signature`, `hero`), not by id. A new tower of an existing role needs no renderer code.

Creep labels are generated from the id and stored only as the graybox words. The mechanical id is not drawn.

## What was ported

From `ForeverTD/Engine.lua` and `Meta.lua`, at the same 30 Hz and the same milli-cell units:

- Place, upgrade (three ranks), two specializations, sell at 70% of gold spent.
- One hero per run, with Rally, Aegis, Skyfall, or Keen Shot (the four ability kinds).
- Manual waves, early-call gold, wave-clear gold, and the 80% income purse.
- Targeting the creep closest to the exit, travel time on shots, splash, pulses, chains, slows, stuns with a steady immunity, damage over time, spreading plague, curses, exploding corpses, crits, misfires, haste and might auras, reveal, and life regrowth.
- Armor, magic resist, flyers, stealth, regeneration, healers, splits, and boss stomp, summon, blink, and enrage.
- Leaks, lives, win and loss, stars, heroic (130% health, 80% gold), campaign gates at 30 and 55 stars, tower unlocks, and the five research tiers plus the two global supplies.
- Pause, 1×/2× (1× already plays two game seconds per real second), auto-call, and a mid-wave snapshot restored from `localStorage`.

`npm test` checks path length, leaks, the seeded generator, a real slow, sell refund, and a same-seed replay. Every one of the 32 roads validates.

## What is stubbed

- **Map paintings, creature portraits, and icons.** The board is colored cells, rocks, and primitives. The menu says so.
- **Original briefings and battle cries.** The briefing and the line under the wave list are built from the wave’s tags (flying, armoured, healer, boss, and the rest). A theme pack can replace `briefing` and `barkForTags`.
- **Sampled sound and music.** The sound toggle plays short oscillator tones. There is no voice.
- **The in-client dev browsers** (icons, creatures, maps, the bench). A diagnostics line shows tick, counts, and seed.
- **Importing a World of Warcraft saved-variables file.** Progress starts fresh in the browser.
- **Sandbox** is the addon’s “open everything” switch, as a checkbox rather than a slash command.

Opening the menu during a fight pauses, because the board is not on screen. Closing the original window did the same kind of pause. Escape pauses too; the addon itself was mouse only.
