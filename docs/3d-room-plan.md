# The Glass Room: layout plan

A walkable 3D recreation of **Ding Liren v Gukesh D, World Championship 2024, game 14** (Singapore,
12 December 2024, 0-1 in 58 moves). It was played inside a soundproof glass box: a real fishbowl.

It has to do three things well:

1. **Go anywhere.** From the back of the hall, through the glass, to the table, down to standing on e4 between the pieces.
2. **Tell the story.** The room, the two players and the camera change at the key moments.
3. **Be a chess game.** Step through every move, or take over from any position and play on against Stockfish.

## 1. Coordinates

Real metres. three.js axes, origin on the playing-room floor under the board centre.

- `+x` right as the spectators see it, `+y` up, `-z` towards the back wall, `+z` towards the glass and spectators.
- White (Ding) sits at `-x` facing `+x`; Black (Gukesh) sits at `+x`. Spectators see both in profile.
- Rank n centre: `x = (n - 4.5) * 0.05`. File a..h centre: `z = (file - 3.5) * 0.05`, file a = 0, so the a-file is
  nearest the back wall and the h-file nearest the glass. h1 is a light square and is at White's right hand.

## 2. Floor plan

```
                       back wall z = -3.3
      +-----------------------------------------------+
      |  flag  flag     [ title backdrop ]  flag  flag |
      |                                               |
      | [arbiter]                          [arbiter]  |
      |                                               |
x=-3.66      (Ding) [==== table ====] (Gukesh)      door  x=+3.66
      |              x: -0.43 .. +0.43                |
      |                                               |
      +====== glass, four panes, z = +2.2 ============+   dais edge, 0.30 m drop
   [screen]                                       [screen]
              o o o o o o   armchairs   o o o o o o        z = 5 .. 7
              . . . . . .   dining chairs . . . . .        z = 8 .. 19
                          hall, dark
```

| Item | Position (x, z) | Size |
|---|---|---|
| Table | 0, 0 | 0.86 across the board x 1.20 along the glass, top at y = 0.75; mahogany, lighter wood accents |
| Board | 0, 0 | 0.50 square overall with 0.40 playing area + 0.05 border; squares 0.05; top about y = 0.77 |
| Chairs | -0.66, 0 and +0.66, 0 | seat y = 0.48; high-backed ergonomic; hips at x = ±0.665, y = 0.565 |
| Clock | 0, -0.47 | on the back-wall side, faces the glass |
| Table flags | -0.355 / +0.355, 0.535 | China by Ding, India by Gukesh |
| Captured pieces | two rows from z = ±0.303 | at the right hand of the player who took them |
| Water, scoresheet, pen, spare queen | water at each player's left, sheet and queen at the right | clear of the board and the captured pieces |
| Arbiter desks | -2.9, -1.4 and +2.9, -1.4 | 1.0 x 0.6, one seated arbiter each |
| Glass | x -3.66..3.66, z = 2.2 | four panes 1.83 wide x 2.74 high, thin joints; a mirror inside, clear from the hall |
| Rug | 0, 0.05 | 3.7 x 2.9, dark blue with a woven border |
| Room walls, ceiling | x = ±3.66, z = -3.3, y = 2.9 | cloth panels over walnut, cove light, six hanging light panels |
| Hall | x = ±9, z = 2.2 .. 21, floor y = -0.30, ceiling y = 5 | ~400 seats, dim |
| Screens | -5.05 / +5.05, 2.62 | live board and evaluation, 2.2 wide |

Set: king 95 mm, queen 88, bishop 76, knight 72, rook 60, pawn 50. Base diameters must fit a 50 mm square
(king about 38 mm). Weighted Staunton shapes; the knight is a proper sculpted head, not a lathe.

The table was first planned 1.20 m across the board. At that width nobody can reach the far rank: a seated arm
is about 14 cm short. Turning it so that the players sit across the narrow side fixed that, and puts them closer together.

## 3. Ways to look

| Mode | What it is |
|---|---|
| Room | Orbit and zoom around the table, limited so it never leaves the hall |
| Hall | A spectator's seat on the centre aisle (z = 13.9), looking in through the glass |
| Ding / Gukesh | Each player's eyes |
| Overhead | Straight down, for following the moves |
| **On the board** | Shrink to 30 mm tall. Walk with WASD / arrows / touch stick, drag to look. Pieces are solid. Players tower overhead |
| **Ride a piece** | Pick a piece and see from its head, travelling with it when it moves |

Landing on the board picks an open square near the middle with nothing in your face and Black's men ahead. A piece that
comes down where you stand pushes you gently aside. On the board the arrows walk, and `,` and `.` step through the moves;
everywhere else left and right step, up and down go to the next key moment.

Every change of mode is one continuous camera flight, never a cut (a short fade if the visitor prefers reduced
motion). The shrink from Room to On the board is the signature shot.

## 4. Key moments

Each has a ply, a camera, a pose for each player, a light level and a caption. "Play the story" runs through them.

| Ply | Moment | Players | Camera |
|---|---|---|---|
| 0 | Before the first move | both seated, still | hall, drifting in through the glass |
| 12 | 6...Nge7, the surprise | Ding chin on hand | on the board, facing the knight and Gukesh |
| 26 | 13...Bb6, a wobble | Gukesh eyes closed | Ding's side, on the bishop |
| 36 | 18...b5, striking back | Gukesh leans in | on the board by the b-file, looking up at him |
| 57 | 29.b4, giving up a pawn | Ding leans in | three-quarter table view |
| 63 | 32.Bxa8, the long endgame | both weary | walking height, empty board |
| 109 | **55.Rf2, the blunder** | Ding's hand leaving the rook, neither has noticed | on the board, rook landing on f2 |
| 110 | He sees it, 55...Rxf2 | Gukesh wide awake, water in hand; Ding lowers his head | past Ding to Gukesh |
| 112 | 56...Bd5, no escape | Gukesh back at the board, Ding head in hand | beside the trapped bishop on a8, looking at Ding |
| 116 | Resignation | handshake across the board | side on, through the glass |
| 116+ | Aftermath | Gukesh head in hands, then resets the pieces, then stands with both arms raised | slow orbit |

The three scenes of the aftermath are stops of their own at the end of the timeline, after ply 116. `src/room/game.ts`
holds the exact cameras.

Order at the end follows press reports. Ding is shown quietly and with dignity.

## 5. Honesty rules

- Figures are clearly **stylised**, not photoreal. No copied logos; plain text for the event title.
- Reported: glass box, dais, seating, mahogany table, blue blazer, the sequence at the end. Everything else (wall
  colours, seating sides, furniture positions, exact poses) is a reconstruction, and an "About this room" panel says so and links the sources.
- Evaluations are ours, computed with Stockfish 19 at depth 24, and are labelled that way.
- No clock readings are invented. The clock model shows time only where a report gives one, otherwise dashes.
- Quotes only if checked against the source page.

## 6. How it is built

- Plain `three`, no other runtime dependency. Models, textures and the baked light are files in `public/room/` (11.7 MB in
  all, 7.3 of it people), served by the app itself, so it still works offline on the home server. They are made by `scripts/room-assets/`; see its README.
  (The first version made everything in the browser. That kept wood, cloth, light and people too simple, so it was changed.)
- Loaded only when the visitor opens it, so the rest of the app stays as light as it is.
- Data: `layout.ts` (every number in section 2), `game.ts` (moves, evaluations, moments, sources), `positions.ts`
  (follows each physical piece, so any ply can be shown at once).
- Time: `show.ts` (timeline, story, playing on against Stockfish), `playback.ts` (carrying and sliding pieces).
- Things: `pieces.ts`, `chessset.ts`, `table.ts`, `things.ts` (furniture and small objects), `chamber.ts`, `hall.ts`, `glass.ts`, `screen.ts`.
- Surfaces: `wood.ts` (chessmen and board), `surfaces.ts` (walls, carpet), `shading.ts` (what they share), `flesh.ts` (skin, eyes, hair, clothes), `materials.ts` (hall).
  Pieces are cut in the shader out of a block of wood, so the grain runs through them; every square is its own piece of veneer.
- Light: the room's own light is baked (`room.py`). Everything that moves is lit by a probe of the room plus one lamp with soft shadows
  (`lights.ts`). `contact.ts` darkens the board under the pieces and `reflection.ts` gives it its satin reflection. Change the lamp in
  `lights.ts` and `room.py` together.
- Picture: `develop.ts` draws in high range with four samples a pixel, then adds a little glow, shallow focus when you are very small,
  and an AgX film curve. There is no logarithmic depth buffer, because it stops edges being smoothed; the near plane moves instead.
- People: made by `scripts/room-assets/people/` from the MakeHuman base body (see `room-credits.md`), with clothes draped in Blender.
  `figure.ts` moves the joints, `players.ts` tells them what to do, `people.ts` holds the colours. Every contact (fingers on each kind of
  piece, hand to face, folded hands, handshake) is solved when they are built, against the real shapes, and stored with the body. The
  page only chooses the path there: over the pieces, round the edge of the table, never through the other hand.
  A hand keeps one heading for a whole move, picked to miss the neighbours of both squares.
  `people/check.py` measures all 116 moves and every change of pose. Allowed: 2 to 3 mm into hard things, 8 to 14 where soft things press together.
- Visitor: `cameras.ts`, `walker.ts`, `input.ts`. `stage.ts` runs it all; `RoomView.tsx`, `Dock.tsx` and `Panels.tsx` are the controls.
- Pieces have three levels of detail. The players have a detailed mesh (about 80,000 triangles each), a lighter one for the two
  lowest settings, and a simple one that casts shadows and shows in the mirror.
- Target 60 fps on a normal laptop and 30 on a phone; not yet measured on real hardware. A frame is about 150 to 195 draw calls and
  0.75 to 1.55 million triangles at the best setting, 100 to 155 and 0.6 to 0.85 million at the lightest, shadows, board reflection
  and mirror included. Instanced seats and audience, one shadow light, capped pixel
  ratio, and four quality levels that step down by themselves. The hall is skipped from inside, where the glass is a mirror.
  Drawing stops while the tab is hidden, and everything is disposed when the visitor leaves.

## 7. Two versions

Josh asked to keep both. The switch at the top of the room picks one; the move and the view carry over.

- **Blender** (default, `src/room/`): the version modelled and lit in Blender.
- **OpenGL** (`src/room/classic/`, or `&version=code`): the first version, drawn entirely in code. It is kept as it was.

They share the timeline, cameras, walking and controls, so changes to `layout.ts` must suit both.
