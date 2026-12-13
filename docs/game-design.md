# Gears: Game Design

Status: agreed in discussion. Phases 1–7 (§10) are built; the rest is not yet.

## What Gears is

Gears is half idle game, half art piece. The player builds a machine that keeps growing, and it should be a pleasure to watch: gears meshing, layers stacked like the inside of a watch, chimes ringing and lamps flashing. Later, players can share a link so other people can admire what they built.

It is **not** a factory optimization game. That gives us some rules:

- **No punishments, no mistakes.** The player can't build something broken. The game never shows an error, jams a machine or loses progress.
- **Constraints guide, they don't block.** When something can't go where the player is pointing, the game offers the nearest spot where it can.
- **Realism adds flavor, not difficulty.** Power, friction and torque exist to give the machine character and give the player something to work toward. They are never a puzzle you can fail.
- **Variety comes from pieces, not rules.** The machine stays interesting because there are many kinds of things to build, not because placement is hard.

---

## 1. Canvas and placement

### Infinite canvas

- The world has no edge. The player pans (drag, or two-finger drag on touch) and zooms freely.
- The **Expand** upgrade is removed.
- A **Fit** button recenters and zooms to frame everything that's been built.

### Placing anywhere

- A gear can be placed **on its own** in empty space. It doesn't have to touch anything.
- A gear with no power source in its network **sits still**. That's an unfinished machine, not an error.
- So the player can build several separate machines, and later join them with belts or chains.

### Placement helper

When the player hovers (mouse) or holds (touch) to place a gear, the game searches for a valid spot near the pointer and previews it:

1. Take the few gears nearest the pointer on the current layer.
2. For each, try positions around its edge and a range of sizes (tooth counts) that would mesh with it.
3. Keep only **valid** candidates (see below).
4. Preview the valid candidate closest to the pointer.
5. If the pointer is out in empty space, away from every gear, preview a free-standing gear under the pointer, provided it overlaps nothing.

If nothing valid is nearby, there's no preview. A tap there does nothing, with no error message.

### What makes a spot valid

On the same layer as the new gear, for every existing gear:

- **Overlap:** if the two gears' outer circles overlap and their center distance doesn't equal the sum of their pitch radii (within a small tolerance), the spot is invalid.
- **Mesh:** if the center distance is about the sum of the pitch radii, the two gears mesh.
- **Spin direction:** a mesh is fine as long as everything spins consistently. Meshed spur gears all pass the same number of teeth per second, so speed × tooth count is the same throughout a mesh train. The only thing that can conflict is spin direction. If the new gear would mesh with two gears that need it to spin opposite ways, the spot is invalid and simply isn't offered.
- **Pieces taking up space:** the spot is invalid if it falls inside the footprint of anything that occupies this layer, such as a windmill tower passing through (see §3).

### Teeth line up

When a gear is placed meshing with another, it gets a starting angle so its teeth sit in the gaps of its neighbor's teeth. Gears turning in step then look correct forever.

---

## 2. Interaction

### Tap targets

| Tap on…        | Result                                                               |
| -------------- | -------------------------------------------------------------------- |
| Empty space    | Place whatever is selected in the build menu (using the helper)       |
| A gear         | Open the gear's popover                                               |
| A crank        | Add energy to its battery (see §4)                                    |
| Another piece  | Open that piece's popover (upgrade it, see its stats)                 |

Hold to preview, drag to adjust and lift to place stay the same as now on touch.

### Gear popover

- **Upgrade:** raise the gear's material tier (below). It costs cash and takes effect immediately.
- **Extend axle:** place a gear one layer up on this gear's axle (see §3).
- **Mount:** attach an axle-mounted machine such as a chime or lamp (see §6).
- Shows the gear's tooth count, current speed and earnings.

### Material tiers

Each gear is upgraded on its own. Its tier sets its color, how efficient it is (power it needs) and how much it earns per revolution.

wood → iron → bronze → brass → copper → silver → gold → a final glowing tier

Because you choose which gears to upgrade, color becomes an artistic choice: gild one gear as an accent, or upgrade a whole train to brass.

This replaces the old Quality upgrade, which changed only the *next* gear placed.

### Build menu

The bottom bar becomes a menu of pieces you can build: Gear, Crank, Windmill and so on. Pieces you haven't unlocked show as silhouettes with a hint (see §5). The layer navigation and the cash and power displays stay.

---

## 3. Layers and depth

The aim is the feeling of looking down into a watch. Layers are **places you can view**, not something you buy. You reach a new layer by building upward, never by paying for it.

### Each piece has a height

Every piece takes up a range of layers, `[zMin, zMax]`:

- An ordinary gear takes up one layer.
- A windmill takes up its base layer and two layers above it. Nothing can be built in that column on those layers.
- Mounted machines take up the layer above the gear they sit on.

### Ways to go up

- **Extend axle** (basic, available early): tap a gear and place a gear of any size on layer *z + 1*, on the same axle. It turns at the same speed as the gear below. This is how real watches get depth, and it's the main way to change gear ratios.
- **Sideways gear** (unlocked later): a pair of angled gears with a vertical shaft between them. It carries rotation up several layers, or out to a spot that has nothing beneath it.
- Generators and machines can have their output or input at a layer above their base.

### Viewing layers

- Layer up/down buttons change which layer is in **focus**. They are navigation only.
- **Below the focus:** darker, slightly blurred, and lower layers move less when you pan (parallax).
- **Above the focus:** translucent, so you can see through to what you're working on.
- You can only place pieces on the layer in focus.
- The parallax and blur matter: they are most of what makes it feel deep.

---

## 4. Power and cash

There are two resources.

- **Power** is a flow. Generators produce it. Gears and machines use it.
- **Cash** comes from gear revolutions. You spend it on pieces, upgrades and unlocks.

Generators make power and don't earn cash. Gears earn cash and use power.

### Networks

A **network** is a set of pieces connected by meshes, shared axles and (later) belts or chains. Each network is calculated separately:

- `supply` = total power from the network's generators, including battery draw
- `demand` = total power its gears and machines need at base speed. Each gear's draw depends on its size and its material tier; better tiers need less.
- `speed = supply / demand` (a multiplier on base speed). More power flowing means everything turns faster. Add gears without adding power and everything slows down.
- A network with no power doesn't move.

### How fast gears look versus how fast they earn

Cash is earned at the **true** speed, with no upper limit. **On-screen** rotation follows a curve that keeps rising but flattens out (roughly logarithmic) above a comfortable speed. That stops very fast gears from strobing or appearing to stand still. Pieces that are meant to look fast, such as a dynamo, can add a motion blur or sparks instead.

### Coasting to a stop

When a network's supply drops (a battery runs out, the wind dies), speed eases down over a second or two instead of stopping instantly. It eases back up when power returns.

### The Speed upgrade

Removed. Speed now comes from power.

---

## 5. Progression and unlocks

### Opening

The game starts with **one gear meshed to a small crank box**.

- **Crank box:** tap it to add energy to its built-in battery, up to its capacity. While the battery has energy, it powers its network at whatever rate the network needs. Tapping faster than the network uses energy fills the battery so the machine keeps running for a while.
- More gears means more demand, so a full battery runs out sooner. That's the natural push to upgrade the crank.
- **Crank upgrades:** energy per tap, and battery capacity.
- The first automatic generator is the **windmill**.

### Unlocks: milestones reveal blueprints, cash buys them

- Hitting a milestone **reveals** a blueprint in the build menu.
- The player then **buys** it with cash.
- Before that, locked items show as silhouettes with a hint, such as "Place 10 gears".

Starting milestone table (numbers to tune):

| Milestone                     | Reveals          |
| ----------------------------- | ---------------- |
| 5 gears placed                | Crank upgrades   |
| 300 total revolutions         | Windmill         |
| 10 gears placed, after buying the windmill | Extend axle |
| First gear upgraded to bronze | Chime            |
| Reach layer 3                 | Sideways gear    |
| 3 separate networks           | Belt             |
| First gear upgraded to gold   | Lamp             |

---

## 6. Pieces

Every piece attaches in one of two ways:

- **Built-in gear:** the piece sits on the canvas and has its own small output or input gear. Ordinary gears mesh with it, using the same placement helper. Generators and large machines work this way.
- **Axle mount:** the piece sits on top of an existing gear's axle, one layer up, and turns with it. Stacked gears and small machines work this way.

Generators and machines come in **fixed sizes**. Upgrades make them stronger, not bigger.

### Generators

| Piece         | Attachment                     | Notes                                                                 |
| ------------- | ------------------------------ | --------------------------------------------------------------------- |
| Crank box     | Built-in gear                  | Tap for energy; built-in battery. The starting piece.                 |
| Windmill      | Built-in gear at its base      | Takes up 3 layers. Output varies with wind (§7). First passive source. |
| Spring        | Built-in gear                  | Stores power, winding up from surplus supply and releasing it when supply is short. Good for idle time. |
| Lightning rod | Charges a connected spring     | Random strikes add a burst of power (§7).                              |
| Solar panel   | Built-in gear                  | Works in daytime, weaker when cloudy (§7).                             |

### Transmission

| Piece         | Notes                                                                 |
| ------------- | --------------------------------------------------------------------- |
| Spur gear     | Any size. Upgradable through the material tiers.                       |
| Extend axle   | A stacked gear on the same axle, one layer up.                         |
| Sideways gear | Carries rotation up several layers or across.                          |
| Belt / chain  | Joins two distant axles; animated. A crossed belt reverses direction. Joins separate networks into one. |
| Worm gear     | Large speed reduction in a compact, unusual-looking piece. Decorative variety. |

### Machines (mostly for show)

Machines use power. Each reacts to rotation with a sound, light or motion. A small cash bonus is optional and to be tuned.

| Machine      | Attachment    | Behavior                                                                 |
| ------------ | ------------- | ------------------------------------------------------------------------ |
| Chime        | Axle mount    | Strikes once per revolution. **Pitch is set by the gear's size**, snapped to a pentatonic scale, so a big machine becomes a slowly evolving music box. |
| Lamp         | Axle mount    | Flashes once per revolution. Color follows the gear's material. Shines more at night. |
| Pendulum     | Built-in gear | Swings and ticks in time with its input speed.                            |
| Piston       | Built-in gear | Moves up and down via a crank arm.                                        |
| Dynamo       | Built-in gear | Throws sparks when fast. Could turn surplus speed into stored power.      |

A global **mute** and **volume** control is required once anything makes sound.

---

## 7. Atmosphere (long-term)

Mostly visual, with gentle effects on power. Every effect must be **visible**, and no effect drops output to zero.

- **Day/night cycle:** lamps and chimes take center stage at night. Solar panels rest.
- **Weather:** calm, breezy, windy or stormy, shown with clouds and swaying elements. Windmill output follows the wind.
- **Shading and blocking wind:** tall pieces can reduce a nearby windmill's or solar panel's output. This is shown as an overlay while placing, so it's an informed choice. It reduces output but never stops it.
- **Lightning:** during storms, strikes hit lightning rods and add a burst of power to a connected spring. A flash and a crack of sound.

---

## 8. Saving and sharing

The data model should be relative and compact from day one, so share links fit in a URL or a short code.

- A piece is stored as `{ type, parent, attach, angle, size, z, tier }`.
  - `parent`: the piece it attaches to, or none for free-standing.
  - `attach`: mesh, axle or belt.
  - `angle`: position around the parent (for a mesh).
  - `size`: tooth count, or the size class for fixed-size pieces.
- Free-standing pieces store an absolute `x, y`.
- Positions are recalculated from this data on load, so the saved layout is deterministic.
- Save automatically to local storage.
- **Time away counts.** On return, the machine is run forward for the time you were gone (up to a week) and you get what it earned, as if the page had stayed open. A **Share** button produces a compressed, URL-safe encoding of the whole machine.
- Viewing a shared link opens it **read-only**, with an option to start your own from a copy.

---

## 9. Removed or replaced

| Current                        | Becomes                                                     |
| ------------------------------ | ----------------------------------------------------------- |
| Speed upgrade                  | Removed; speed comes from power                             |
| Quality upgrade (next gear)    | Upgrading individual gears through material tiers           |
| Expand upgrade, circular world | Infinite canvas                                             |
| Buying layers                  | Reaching layers by building up (extend axle, sideways gear) |
| First gear always spinning     | The starting gear is driven by a crank box                  |
| Stacking only on an existing gear's axle, with an exact tooth fit | Extend axle at any size, plus the same placement helper on every layer |

---

## 10. Build order

Each phase leaves the game playable.

1. **Foundation** (done)
   - The data model in §8, with layers and attachments.
   - The placement helper and the valid-spot rules (§1), with teeth lining up.
   - Infinite canvas: pan, zoom, Fit.
   - Free-standing placement.
2. **Interaction** (done; the popover's *Mount* arrives with phase 6)
   - Tap a gear to open its popover; material tiers.
   - The build menu; remove the Speed, Quality and Expand buttons.
3. **Power** (done; with only cranks, a charged network runs at 1×. Supply ÷ demand above 1× arrives with the windmill)
   - The crank box with its battery, networks, speed from supply ÷ demand.
   - The separate on-screen speed curve; coasting to a stop.
4. **Depth** (done; the crank is the first tall piece: its handle blocks the layer above)
   - Extend axle; layer focus with blur and parallax.
   - Pieces with a height range, blocking layers they occupy.
5. **Progression** (done; blueprints so far: crank upgrades, windmill, extend axle (revealed only once the windmill is bought), chime, lamp. Windmills upgrade with bigger sails, 1.6× output a level. The rest of the §5 table joins with its pieces. A windmill's surplus isn't stored yet; that's the spring's job)
   - Milestones reveal blueprints, cash buys them.
   - Windmill (constant output at first).
6. **Machines** (done; a chime's pitch runs over three octaves of C major pentatonic, C4 for a 40-tooth gear up to A6 for a 6-tooth one. Mounts are drawn with their gear's layer so they read clearly, and they don't open the layer above)
   - Chime (with the pentatonic pitch mapping), lamp; mute and volume.
7. **Saving and sharing** (done; the game saves every few seconds and when the page is hidden. A share link carries only the machine, deflated into the URL hash. The viewer keeps cranks charged so the machine always runs, earns nothing and can't be built on. *Build from a copy* gives you the machine with the blueprints its pieces need, and starting cash)
   - Save locally; share links; read-only viewer.
8. **Atmosphere**
   - Day/night, weather, wind-dependent windmill, solar, lightning.
   - Belts and chains, sideways gear, spring, and the other pieces in §6 fit in alongside phases 5–8 as they're needed.

## Open questions

- Exact tuning: power per gear by size and tier, crank energy per tap, milestone thresholds, cost curves.
- Does a machine with too little power play quieter or dimmer, or just slower?
- What happens to existing saves? The current game doesn't save, so probably nothing.
- Undo, or demolish and refund? It probably helps for an art piece, but it isn't designed yet.
