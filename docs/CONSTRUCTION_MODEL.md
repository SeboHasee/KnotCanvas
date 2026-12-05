# Construction model

**Status: draft specification.** Only the [project settings](#project-settings) and [orientation mapping](#orientation-mapping) are implemented, together with a counted colour chart built on them ([CHART_AND_PRINT.md](CHART_AND_PRINT.md)). No knots, threads, steps or simulator exist in code.

This document defines how KnotCanvas will describe the physical construction of an alpha pattern. Per the [plan](../Plan.md), no construction-engine code is written until this specification is accepted and independent golden fixtures exist.

## What has and has not been verified

- **Nothing in this document has been physically knotted** by the authors.
- The technique descriptions come from short excerpts of two published tutorials (see [Sources](#sources)). The full tutorials could not be opened from the development environment, so the excerpts were not checked against their surrounding text or pictures.
- **No golden fixtures exist yet.** They must be transcribed by a person from published patterns or tutorials. Until they exist, M3 is blocked.

Each statement below is tagged:

- **[S]** taken directly from a source excerpt.
- **[D]** derived by reasoning from sourced statements. Plausible, unconfirmed.
- **[O]** open question that must be answered before implementation.

## Scope

In scope: rectangular alpha patterns made of rows of knots tied over parallel base strings, for bracelets and grid-based wall pieces.

Out of scope: diagonal ("normal") friendship-bracelet patterns, shaped edges, other macramé knots, and any structure that is not one knot per grid cell.

## Terms

| Term | Meaning |
| --- | --- |
| Design grid | The picture: `width × height` cells, each with one colour. |
| Base string | A string that runs along the direction of construction. Knots are tied onto it. |
| Leading string | The string that travels across the base strings and ties the visible knots of a row. Also called the working string. |
| Knot row | One pass of the leading string across all base strings. |
| Half knot | One hitch of one string around another. Every knot is two half knots. **[S]** |
| Carry | A leading string that is not in use and runs behind the work until it is needed again. |

## The four knots

Each knot is two half knots tied with one string around another. The knot shows the colour of the string doing the tying. **[S]**

| Knot | Tied by | Half knots | Effect on the two strings |
| --- | --- | --- | --- |
| Forward (FK) | Left string onto the right string | forward, forward | They switch places; the tying string moves right. **[S]** |
| Backward (BK) | Right string onto the left string | backward, backward | They switch places; the tying string moves left. **[S]** |
| Forward-backward (FBK) | Left string onto the right string | forward, backward | Both end where they started. **[S]** |
| Backward-forward (BFK) | Right string onto the left string | backward, forward | Both end where they started. **[S]** |

## Techniques

Techniques are separate, pluggable implementations of one interface. One technique is never a special case inside another.

### Multi-colour switching (first technique for 1.0)

- A row travelling right is tied with forward knots by the leading string across the base strings; a row travelling left with backward knots. **[S]**
- To change colour, the current leading string is placed behind the work: under and to the right when making forward knots, under and to the left when making backward knots. The new leading string then ties the next base string. **[S]**
- A colour that has not been used yet is attached behind the work first. A colour that has already been used is picked up again rather than attached anew. **[S]**
- Base strings never tie, so their colour is not visible in the pattern area. **[D]**
- Base strings keep their left-to-right order for the whole piece, because every forward or backward knot swaps the leading string with one base string and nothing else. **[D]**

Preconditions: at least one base string; at least one colour.

Open questions:

- **[O]** How far a carried string may travel behind the work, across columns and across rows, before the result is impractical. This becomes a technique setting and a knottability warning, not a silent limit.
- **[O]** Whether a carried string is left loose behind the work or caught inside the knots of the active string. A source excerpt mentions a second method in which the new string ties "on top of" the current one, and a "flat alpha" technique, without enough detail to specify either.
- **[O]** How a colour change on the first or last knot of a row is handled. A source says this case made its author choose the regular switching method over the flat one.

### Two-colour (second technique, separate implementation)

- The base strings are all the second colour. For a cell of that colour, the base string ties onto the leading string instead, using the opposite knot: a backward knot on a row travelling right, a forward knot on a row travelling left. **[S]**
- The positions after such a knot are the same as after a normal knot of that row: the leading string has moved one place in the direction of travel. **[D]**
- There is one leading string for the whole piece and no carries. **[D]**

Preconditions: exactly two colours are used in the design; every base string is the base colour; the user chooses which of the two colours is the base.

### Straight-edge variant

- The leading string ties a backward-forward knot on every left-most string and a forward-backward knot on every right-most string. **[S]**
- Consequence: the leading string never crosses the two outer base strings, so the outer strings stay outermost and the edge is straight. **[D]**
- Whether this is a setting of each technique or a technique of its own is decided when the interface is frozen in M2. **[O]**
- Behaviour with a single base string, which is both left-most and right-most. **[O]**

## Project settings

Image width is never assumed to equal the number of base strings. Every project stores:

| Setting | Values | Notes |
| --- | --- | --- |
| Base-string axis | `columns` or `rows` | `columns`: base strings run along the design's columns, so there are `width` base strings and `height` knot rows. `rows`: `height` base strings and `width` knot rows. |
| Number of base strings | derived from the axis | Stored so a mismatch after resizing is detected, not guessed. |
| Direction of construction | from the first or the last line along the base-string axis | Which end of the design is knotted first. |
| Row traversal direction | first knot row travels right or left, as the maker sees the work | Later rows alternate. |
| Knot aspect ratio | width ÷ height of one knot | Calibrated from a swatch: `(swatch width ÷ base strings) ÷ (swatch height ÷ knot rows)`. No default is claimed to be physically correct. |
| Technique and its settings | technique ID plus its own options | For example base colour, straight edges, carry limits. |

Typical bracelet: a design 40 cells long and 9 cells wide is 9 base strings and 40 knot rows. For a wall piece the user chooses the orientation independently of the image dimensions.

### Orientation mapping

Implemented in `src/engine/construction.ts` and stored per project (see [PROJECT_FORMAT.md](PROJECT_FORMAT.md)). Knot row `r` and base string `s` are counted from zero as the maker sees the work: first knot row at the top, first base string on the left. `W` and `H` are the design's width and height.

| Base-string axis | Knotted from | Design cell `(x, y)` | The maker sees the design |
| --- | --- | --- | --- |
| columns | top | `(s, r)` | as drawn |
| columns | bottom | `(W−1−s, H−1−r)` | turned 180° |
| rows | left | `(r, H−1−s)` | turned 90° clockwise |
| rows | right | `(W−1−r, s)` | turned 90° anticlockwise |

**[D]** Every case is a rotation, never a mirror image, on the reasoning that the finished piece is simply turned back to view it. This assumes the maker looks at the face that will be displayed while knotting. Whether that holds for the techniques above is **[O]**; if a technique is worked from the back, its mapping is the mirror image and must say so.

Tests cover all eight combinations of axis, starting edge and first-row direction, and check that each mapping visits every cell once and is not mirrored.

## State

The engine is a state machine. Its state is:

- The ordered list of base strings, each with a thread.
- For each leading string, one status:
  - `notIntroduced`
  - `active` at a gap (a position between two base strings, or outside either edge)
  - `parked` at a gap, with the knot row in which it was parked
  - `finished`
- The current knot row and its direction of travel.

## Steps

A construction is an explicit, ordered list of steps. Nothing is implied.

| Step | Meaning |
| --- | --- |
| `start` | Mount the base strings in their order. |
| `introduce` | Attach a leading string that has not been used, behind the work at a gap. |
| `tie` | One knot: knot type, the string that ties, the string it is tied onto. Produces one visible cell. |
| `park` | Put the active leading string behind the work at its current gap. |
| `switch` | Make a parked or just-introduced leading string active at the current gap. Records how far it was carried. |
| `edgeTurn` | End a knot row and reverse the direction of travel. |
| `finish` | Secure a string that is no longer needed, or all strings at the end. |

How `start` and `finish` are physically done (loops, fringes, tying off) is **[O]** and will be described per project type, not guessed.

## Validation

An independent simulator replays the steps against the state above. It shares no code with the technique that generated them.

**A successful grid reconstruction is necessary but not sufficient.** A construction is valid only if every rule holds:

1. The first step is `start`; the last steps finish every string that was introduced.
2. Every `tie` names two strings that exist and are adjacent at that moment.
3. The knot type matches who ties and the direction of travel, per the knot table and the technique's rules.
4. Exactly one leading string is active whenever a `tie` occurs. The tying string is the active leading string or, where the technique allows it, the base string being tied onto the active leading string.
5. Every knot row ties each base string exactly once, in the order of travel, with no skipped or repeated position.
6. After each `tie` the strings are where the knot table says they are.
7. Status changes are legal: `notIntroduced → active` only through `introduce` and `switch`; `active ↔ parked` only through `park` and `switch`; nothing is used after `finish`.
8. No string is introduced and never tied.
9. At each `edgeTurn` the active leading string is at the edge the technique requires.
10. Base strings are in the order the technique requires after every row.
11. Every carry is within the technique's declared limits, and its length is reported.
12. The colour of the tying string of each `tie`, mapped through the project settings, equals the design cell. This is the reconstruction check.

The simulator's tests must include, for each rule, at least one hand-written sequence that breaks only that rule and is rejected.

A technique whose output has not passed this validation against independent fixtures is not offered as a knotting guide. The UI shows visible colour runs instead and says so.

## Technique interface

A sketch of what each technique provides. Names and shapes are frozen in M2.

- An identifier and a display name.
- `checkPreconditions(design, settings)`: a list of unmet preconditions in plain language, empty when the technique applies.
- `generate(design, settings)`: the ordered list of steps.
- The knot rules and edge rule the simulator applies for this technique.
- Its declared limits, such as the maximum carry.

## Golden fixtures

A fixture records one small construction exactly as a published source describes it:

- Source: title, URL, and the date it was read.
- Who transcribed it.
- The design grid and palette.
- The project settings.
- The complete ordered list of steps.
- Whether a person has physically knotted it, and who.

Rules:

- Fixtures are transcribed by hand from the source. They are never generated by the engine and never edited to make a test pass.
- Each technique needs at least one fixture that includes a colour change mid-row, one that includes a colour change at a row edge, and one single-colour pattern.
- A disagreement between a fixture and the engine is resolved by rereading the source, not by changing the fixture to match.

## Sources

Only excerpts of these pages were read. Open them and check this document against the full text and pictures before accepting it.

- BraceletBook, "How To Make Color Switches In An Alpha", `https://www.braceletbook.com/tutorials/106_how-to-make-color-switches-in-an-alpha/`
- mybeadpattern, "Friendship Bracelet Knots: Forward, Backward, FB & BF", `https://www.mybeadpattern.com/friendship-bracelet-knots/`
- mybeadpattern, "How to Read Alpha Patterns: Rows, Strings & Colors", `https://www.mybeadpattern.com/how-to-read-alpha-patterns/`

## Before M3 can start

1. A person who knots alpha patterns reads this document against the sources and corrects it.
2. The open questions are answered or explicitly deferred with a stated consequence.
3. Golden fixtures are transcribed and committed.
4. The project data model from M2 is frozen.
