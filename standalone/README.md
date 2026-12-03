# Roadhold

A playable tower defense in the browser. The rules are a port of the ForeverTD addon in this repository (placement, upgrades, specializations, heroes, waves, economy, and the creep tricks). The presentation is a graybox: simple meshes and a theme pack, not the original setting or art.

## Run

From this folder:

```bash
npm install
npm run dev
```

Open the URL Vite prints. It is usually [http://127.0.0.1:5173](http://127.0.0.1:5173).

`npm test` checks the rules without a browser. `npm run build` typechecks and writes `dist/`.

## Play

Red Company and Blue Company are open. Pick a road, place towers on the open cells beside the path, and call the waves. Click a tower to upgrade, specialize, or sell it. Heroes are free, once the road that unlocks them is open, and their ability is on a long cooldown. Marks from wins are spent in the Armory. Sandbox, on the menu, opens every company and heroic.

The original addon folder is untouched.
