# Gears

This is a silly little thing I've been slowly asking Gemini to build in chat.  I'm committing the work-in-progress now that I'm satisfied with the initial POC.

The plan is to clean it up with Copilot, give it some structure, and iterate past the "vibe-coded" POC.

## Run

```bash
npm install
npm run dev      # local dev server
npm run build    # production build into dist/
npm test         # placement and model tests (vitest)
```

Pages:

- `/`: landing page (React, `src/landing/`) introducing the game and the designer.
- `/play/`: the game (`play/index.html`).
- `/designer/`: the gear designer (`designer/index.html`).

Every page is styled with [`@noahwright/design`](https://github.com/NoahWright87/design): its tokens, Wright Sans headings and light/dark theme. The shared header lives in `src/chrome.tsx`. Its gear logo links back to the landing page; the game and designer have no cross-links. The landing page footer links to https://noahwright.dev. Page styles live in `src/game.css` and `src/designer.css`. The game's logic lives in `src/game/`: `model.ts` (the machine as data, positions, networks), `placement.ts` (the placement helper), `economy.ts` (earnings and upgrade prices), `power.ts` (cranks, batteries, network speed and coasting), `geometry.ts`, `materials.ts` and `main.ts` (camera, input, rendering, the gear popover). The designer's logic is still inline in its HTML.

## Design

[`docs/game-design.md`](docs/game-design.md) describes where the game is headed: infinite canvas, pieces beyond plain gears, power and cash, layers you reach by building, and share links.

## Deploy

Published at https://gears.noahwright.dev from Netlify. `netlify.toml` runs `npm run build` and publishes `dist/`.

## Gear Designer

The designer at `designer/index.html` (served at `/designer/`) lets you design custom gear shapes with live SVG preview:

- Teeth: count, width ratio, addendum (tip), valley depth
- Hub & hole: shape (circle, rounded square, square, hexagon) and sizes
- Cutouts: radial circles/squares, spokes, star; count/size/ring position
- Visuals: hue and stroke color
- Export: copy the gear path or download a minimal SVG

Open `/designer/` or pick it from the landing page.