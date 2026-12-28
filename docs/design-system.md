# Njangi design system

One product, two surfaces: the public site and the signed-in app. Both use the
parts below. Read this before changing a screen.

## The idea

A njangi is people seated in a circle around a pot. Every screen starts from
that picture.

- **The stage.** Each signed-in screen opens on a black band (`Screen`'s
  `stage`). It answers three questions and nothing else: where am I, what is
  happening, what do I do next. It ends in the embroidered hem (`WovenBand`,
  after toghu cloth). That hem is the only ornament, once per screen.
- **The paper.** Everything below the stage is warm paper with black ink.
  Sections are separated by a heading, space and a hairline. No card inside a
  card, no grid of small tiles for facts: use `Facts`.
- **Gold is the pot.** Gold marks money that is in the pot and the single next
  step. At most one gold button on a screen. If everything is gold, nothing is.
- **The ring.** `RotationRing` is the picture of a circle: seats around the
  pot, a stitched thread that turns gold as turns pass, a seat that fills when
  that member has paid, a segment of the pot per paid share. Use it wherever a
  circle or a round is shown, at any size. Never draw a second progress bar for
  the same fact.

## Parts (`src/components/njangi`)

| Part | Use |
|---|---|
| `Screen`, `StageHeader` | Page frame: black stage, paper body |
| `Section`, `Facts`, `More` | Body structure; `More` hides what few people need |
| `Button`, `ButtonLink` | `gold` next step, `ink` main action of a lesser area, `quiet`, `danger`, `text` |
| `Notice`, `Status` | One message, one tone: info (indigo), done (green), attention (gold), danger (camwood red) |
| `Sheet` | Every dialog: bottom sheet on a phone, centred panel on desktop |
| `EmptyState`, `Skeleton` | Empty and loading states |
| `RotationRing`, `RingAmount` | The circle |

## Tokens (`tailwind.config.ts`)

- Type: `font-display` (Ojuju) for page titles and money amounts only, at
  weight 600 or more and 24px or more. Everything else is the text face
  (Hanken Grotesk), the default.
- Sizes: body 16 to 17px. Nothing a person must read is under 14px. No
  letter-spaced capitals for labels: write labels in sentence case.
- Colour: `paper`, `soot` (ink), `night`/`mist` (the stage), `gold`, `leaf`,
  `camwood`, `ndop`. Tailwind's own names are mapped to these (`slate`, `gray`
  and `stone` are the warm neutral; `emerald`, `green` are leaf; `red`, `rose`
  are camwood; `blue`, `sky`, `indigo` are ndop; `amber`, `yellow` are gold),
  so older markup stays on palette. In new markup use the brand names.
- Shape: buttons are pills. Panels that need a surface are `rounded-2xl`
  without a shadow. Shadows only on things that float (sheets, menus).

## Rules

1. One screen, one main action, in the stage, reachable by a thumb.
2. Say amounts in the circle's own coin, the way the page already formats them.
   Name each kind of money the same way everywhere: "share" (what you pay each
   round), "security deposit", "payout" (the pot you collect).
3. Words: organizer (not admin), round (one payout), lap (everyone has
   collected once), shared goal, circle. Never "wallet address", "on-chain",
   "transaction hash" in a main flow; technical detail goes in `More`.
4. Before anything that moves money or cannot be undone: a `Sheet` that says
   what will happen, how much, and what cannot be reversed. After: say what
   happened and what comes next.
5. Loading keeps its space (`Skeleton`). A read that failed says so and offers
   a retry; it is never shown as "nothing".
6. Touch targets are at least 44px. Focus is always visible (gold ring).
7. Layout uses logical sides (`ms-`, `me-`, `ps-`, `pe-`, `start-`, `end-`,
   `text-start`) so Arabic and Farsi mirror. Icons that point a direction get
   `rtl:rotate-180`.
8. Motion explains a change (a share landing in the pot, a sheet arriving) and
   lasts under 400ms. Everything respects `prefers-reduced-motion`.
