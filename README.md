# Gears

This is a silly little thing I've been slowly asking Gemini to build in chat.  I'm committing the work-in-progress now that I'm satisfied with the initial POC.

The plan is to clean it up with Copilot, give it some structure, and iterate past the "vibe-coded" POC.

## Run

```bash
npm install
npm run dev      # local dev server
npm run build    # production build into dist/
```

Pages:

- `/`: landing page (React, `src/landing/`) introducing the game and the designer.
- `/play/`: the game (`play/index.html`).
- `/designer/`: the gear designer (`designer/index.html`).

Every page is styled with [`@noahwright/design`](https://github.com/NoahWright87/design): its tokens, Wright Sans headings and light/dark theme. The shared header lives in `src/chrome.tsx`. Its gear logo always links back to the landing page. Only the landing page links out to https://noahwright.dev, so the game and designer have no cross-links. Page styles live in `src/game.css` and `src/designer.css`. The game and designer logic is still inline in each page's HTML.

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