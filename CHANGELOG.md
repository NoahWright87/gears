# Change Log

## WIP

- Game: tap (or click) a gear to open its popover: material, teeth, speed and cash per turn, plus an Upgrade button that moves that one gear up a material tier right away. Tap elsewhere, press Esc or ×, to close it. On phones the popover sits beside, below or above the gear so it never covers it.
- Game: the bottom bar is now a build menu (just Gear for now) instead of upgrade buttons. Speed and Material upgrades are gone; new gears start as Wood and speed is fixed until power arrives.
- Game: each material tier earns 1.6× the one below; upgrade prices grow with the gear's size, layer and tier (`src/game/economy.ts`).
- Game: gears can no longer be placed on top of each other. The game searches near the pointer for a spot where the new gear fits and previews a ghost of it there; if nothing fits, there's no preview.
- Game: meshing teeth line up, and a gear that touches several others is only offered where they all agree on its speed, direction and tooth position.
- Game: the canvas is infinite. Drag (mouse) or two-finger drag (touch) to pan, scroll or pinch to zoom, and use the new Fit button to frame the whole machine. The Expand upgrade is gone.
- Game: gears can stand on their own away from the machine. They sit still until something drives them.
- Game: on upper layers, a gear can stack on any free axle below at any size (pointer distance from the axle sets the size). The old exact-fit rule is gone.
- Game: the Quality upgrade is now Material, stepping through eight named tiers (Wood → Aether). For now each tier is a placeholder color on the old rainbow; `src/game/materials.ts` takes a texture per tier.
- Game logic moved out of `play/index.html` into TypeScript under `src/game/`, with tests (`npm test`).
- Added `docs/game-design.md`, the design for where the game is headed.
- New landing page at `/` with an orange Wright Sans title, Play and Design buttons, and an animated Build → Earn → Improve → Expand loop that explains the game.
- Moved the game to `/play/`. Its header now has only the Gears logo (back to the landing page) and the theme toggle, with no designer link.
- Restyled the game and designer with design tokens, so they now support dark mode. Removed the Tailwind CDN from both pages.
- Upgraded `@noahwright/design` to 1.6.0.
- Game: the HUD is now an HTML bar pinned to the bottom of the screen. It shows costs on the buttons and wraps to two rows on phones.
- Game: the board scales to fit any screen shape, and refits when you expand the space.
- Game: touch placement now matches the mouse. Hold to preview where a gear will go (the preview sits just above your finger), drag to adjust, and lift to place.
- Game: fixed a crash when buying the first Expand upgrade.
- Vite + React build; shared header from `@noahwright/design` with a link home to noahwright.dev and a theme toggle.
- Renamed `gears.html` → `index.html` and `gear-designer.html` → `designer/index.html`.
- Added `netlify.toml` for gears.noahwright.dev.
- Pinned `@noahwright/design` to exactly 1.3.0.


## v1.0

- Initial version, started from "vibe-coding" in a Gemini Pro chat.