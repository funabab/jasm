# The pieces of the two scenes, for an image model

Give an image model the part "For every piece" together with one entry below, and keep the best of two or three. Save each as `PIECES/shore/NAME.png` or `PIECES/ride/NAME.png`. `person` comes first; give it to the model again as the reference for `rider`.

## For every piece

> 1536 × 1024. Neutral greys only, no colour cast. Clean, confident shapes with crisp edges; a flat graphic illustration with three to six tones and a little texture. Not photographic, not 3D, no blur, no dithering, no pixel blocks, no text, no signature. The light is a low sun behind the scene: things in front are dark, near black to dark grey, with a thin light edge where the sun catches them. Exact side or front view: horizontal lines are horizontal, vertical ones vertical. The piece stands alone on one flat pure magenta (#FF00FF), nothing cut off by the frame unless said, no shadow or glow on the magenta.

`sky` and `sea` fill the picture and have no magenta.

## The shore, first screen

- **person.** A young person with thick curly dark hair that hides the eyes, in a loose plain sweater, trousers and dark shoes, sitting in exact side view and facing right, back bent, forearms on the thighs. One hand holds up a small phone from around 2005. Its screen is almost white and lights the face, which has no other features. No bench: only the figure.
- **shelter.** A bus shelter, large: about 85 % of the picture's width. Seen from the front, a little from the left, at eye level. Slim posts, a slightly slanted roof with an overhang, open back and sides, so that the magenta shows between the posts, a slatted bench inside. To its right, apart, a slim pole with a round blank sign. Dark, thin light edges. Nobody in it.
- **hills.** A low chain of coastal hills across the full width, two ridges one behind the other, the farther one lighter. The lower third; its foot is a straight horizontal line. Broad planes of light and shade.
- **sky.** Only sky, no sun, no land, no sea. The upper half pure black, growing lighter downwards to a bright pale grey at the lower edge. A few long, thin, flat clouds, dark, in the lower half, with lit undersides. Calm.
- **sea.** Only calm water filling the picture, no sky, no land. Dark, with long thin horizontal strokes of light; a broad column of glittering reflections a little right of the middle, widest at the bottom.
- **beach.** A strip of sand across the full width in the lower third, its upper edge gently uneven; ripples and a few footprints; mid grey, darker towards the bottom.
- **grass.** Beach grass and one low bush in the very foreground, near black, along the lower edge, higher at the left and right ends and almost nothing in the middle.
- **palm-tall.** A tall, slender coconut palm leaning to the right, whole tree, with coconuts, near black with light edges on the fronds.
- **palm.** Another coconut palm, whole, leaning to the right, with fewer and thinner hanging fronds, in mid greys.

## The ride, last screen

Night. We are inside an old coastal bus from around 1970 and look straight at its side wall. Outside the coast goes by.

- **wall.** The inner side wall of the bus, seen straight on, from edge to edge (it continues past both). Three large, wide windows with rounded corners, all glass filled with flat magenta, slim pillars between them, a thin sliding-window bar across the upper part of each. Above them a narrow strip of ceiling with one long horizontal hand rail. Below them a plain panelled wall. Nobody, no seats. Very dark greys, thin light edges.
- **rider.** The person of the reference: same hair, same clothes, same age. They sit on an old bus seat with a high back in exact side view, facing left, relaxed, slightly slouched, both hands holding a small keypad phone in front of the chest, and look at it. The screen is almost white and softly lights the face, the hands and the front of the clothes; everything else is dark. Whole figure and whole seat.
- **billboard.** One large roadside billboard, seen straight on: a big portrait panel (3 wide to 4 high), completely blank and pure white, in a sturdy dark frame, on two strong legs with cross struts, two small lamps on arms above it shining down on the panel.
- **town.** A low town along a coast at night, far away, across the full width and past both edges: small houses, a few taller blocks, a water tower, a church tower, a crane; dark shapes with many small lit windows. Its foot is one straight horizontal line. The lower third.
- **lamp.** One old street lamp, whole, a slim tall post with a curved arm and one lit head, almost white.

`palm-tall`, `palm` and `grass` are the shore's.

## The games' pictures

`PIECES/games/0.png`, `1.png` and so on, in the order of `web/src/landing/ending/billboard-games.ts`: one frame of play from each game, at the size of its screen, without scaling. The question `picture` of `tools/library/inspect-games.ts` or a saved moment in the player gives one. Take a frame with one large, bright thing in it; it is seen at 84 × 95 dots.
