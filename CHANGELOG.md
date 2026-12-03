# Change Log

## WIP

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