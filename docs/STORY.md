# Ink Wanderer: Story Bible (draft v1)

> *Some places wait for you. Some don't.*

Theme: **longing for a home that may no longer exist.** Hiraeth-like homesickness, but told
through one specific person, one small friend, and the slow, kind revelation of what was lost.
Tone: quiet, warm, a little funny, never cruel. Comic-book frames, long silences, wind.

---

## Characters (placeholders until final models arrive)

| Character | Role | Placeholder in the slice | Notes for the final model |
|---|---|---|---|
| **Wren** | The traveller. A cartographer in her late 20s who left Sefra at 17 to "map the whole world and bring it home". | Off-white capsule with a red scarf and blue satchel. | Long coat, red scarf (the only saturated red on her), satchel full of rolled maps, goggles pushed up. Walks with her head slightly down; looks up at skies. |
| **Moth** | The companion. A small folded-paper moth, animated by a scrap of old cartographer's ink-magic. Talks too much when nervous. | Small paper diamond with two flapping wings. | Folded paper with visible creases; one wing carries faded handwriting (revealed late: it is folded from Ila's last letter). Hovers at Wren's right shoulder. |
| **Ila** | Wren's younger sister. Stayed in Sefra to keep the family lamp-house. Never on screen in the slice. | (none) | Seen only in carvings, letters and memories. Laughs in her letters. |
| **The Keeper** | Whoever has been keeping the light on in Sefra's spire. Unknown in the slice. | (none) | Revealed in Act III. |

## The arc

### Act I: The Pink Sands (this first slice)
Wren's glider goes down in the Pink Sands, a day's walk from **Sefra**, the walled town she grew up in.
Eleven years of letters from Ila kept her going: until, two years ago, they stopped. Wren tells herself
the post riders stopped coming. Moth doesn't contradict her.

She walks home along the old pilgrims' colonnade. At the ruins she finds the wall where Ila carved her
height every summer. The marks climb year after year, and then the last one is *lower* than the one
before it. It is the first crack in Wren's story.

She reaches Sefra's gate at dusk. No smoke from the kitchens, no bells, sand banked against the doors.
But at the top of the spire, one light is burning. Ila always promised she'd leave a light on.

### Act II: The Hollow Town
Sefra is mostly empty: a sandstorm and a dry well emptied it years ago. Wren pieces together the town's
last seasons from objects: an unsent letter, a lamp-house ledger, a child's map of "the whole world" that
is only the town walls, drawn by Ila. Moth grows quieter. The player learns, without anyone saying it,
that Ila got sick the winter the well failed.

### Act III: The Keeper
The light in the spire is kept by **Teo**, a boy Ila taught to read. Ila asked him to keep the lamp lit
"until my sister comes home, because she always gets lost". Moth unfolds itself on the top of the spire
and Wren finally reads the handwriting on its wing: Ila's last letter, which never left Sefra.

### Ending (bittersweet, hopeful)
Home did not wait. The people did. Wren stays the season, re-maps the town for the families who come
back once the well is dug again, and teaches Teo to draw maps. The last image: the spire lamp, and beside
it a second light Wren lit herself.

---

## First-slice beats (implemented)

| # | Beat | Where | Trigger | Cutscene id |
|---|---|---|---|---|
| 1 | **Opening:** black, then sweeping shots over the dunes and mesas; the distant spire of Sefra; the smoking glider wreck; Wren gets up; Moth crawls out of the satchel; they talk about Ila's letters. Objective appears. | Crash site near spawn | *New Game* | `opening` |
| 2 | **The height wall:** Wren walks to the carved wall behind the colonnade; the child's height marks, and the last one lower. Moth almost says something. | Ruins, behind the colonnade | Trigger volume | `heightWall` |
| 3 | **Dusk at the gate:** silent gate, no smoke, then the camera cranes up to reveal one lit lamp at the top of the spire. End card for the slice; free roam afterwards. | Sefra's gate | Trigger volume | `gate` |

### Combat beats woven into the walk home (see `docs/COMBAT.md`)
| # | Beat | Where | Story purpose |
|---|---|---|---|
| C1 | **First Teeth:** skitterers at the crash site (tutorial) | Crash site | The desert is not empty; Moth is a nervous coach |
| C2 | **The Ruins Have Teeth:** a ruin sentinel wakes | Ruins | Bram's warning comes true; a heart container: Wren is braver than she thinks |
| C3 | **Ambush on the Pilgrim Road:** right after the height wall | Pilgrim road | Grief turns to anger. Dust-casters strike while Wren is shaken |
| C4 | **The Glass Warden:** the toll-keeper of the post road | Toll stones | Wren learns the Charged Slash; the road is guarded for a reason |
| C5 | **The Dune Leviathan** | The Drowned Road | The answer to "the post riders stopped coming": it swallowed them. Freeing their lanterns releases two years of letters to Wren. The last one is in a stranger's hand (Teo's, revealed in Act III) |

Sefra's gate stays banked with sand until the Leviathan falls. After the finisher, the dusk arrival at the gate becomes the slice's ending.

### Key lines
- Opening: *"Eleven years since I last saw that spire." / "Ila's letters?" / "...All of them. Still tied."*
- Height wall: *"She was supposed to keep growing."*
- Gate: *"Ila always said she'd leave a light on." / "Then someone is still keeping it."*
- Leviathan: *"Then that's where my letters went."* / *"The last one isn't in Ila's hand." / "...Then I'll read it at home."*

## Audio direction
Procedural for now (no licensed music): wind bed, a soft minor-key drone that swells in cutscenes,
a bell-like chime on story beats, a low thud for the crash. Hooks are in `src/audio/AudioManager.js`
so recorded music and voice can replace them later.
