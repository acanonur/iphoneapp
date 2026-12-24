# Mandalina under One Roof

The app's visual system, and where each decision lives in the code.

## The name and the mark

Mandalina is Turkish for "mandarin": one fruit that comes in pieces, so that there
is one for everybody. The app had other names before: Ortak ("shared") at first,
for a short time Ikimiz ("the two of us"), and Hane ("household") until December
2026.

The logo is that fruit. One piece of it is on its way to somebody, and it is in
the yellow that means "you are here" in the app, so it is yours. The stem and the
leaf together are a tick, because the app is also where things get done. The fruit
is orange (`#ff922b`), the piece yellow (`#ffd45c`), the leaf pear green
(`#b3c750`), and the ground is the aubergine of the roof (`#593062`).

It is drawn by a script, [`scripts/make-icons.py`](../scripts/make-icons.py),
not kept as an opaque binary. Run it to regenerate `mobile/assets/`: the icon with
its dark and its tinted version, the Android adaptive foreground and its
monochrome layer, the launch picture, the favicon and `logo.svg`. The web pages
have the same three shapes, in [`server/src/pages.ts`](../server/src/pages.ts).

The mark is three flat shapes with an even gap between them and no gradient, so it
stays recognisable when it is small, tinted or in one colour.

## The system in one paragraph

Every page has the same **roof**: a solid block in aubergine, the colour of the
house, with what the page is about and the one box to type in. What the
household has lives below it, on warm paper, in white cards. Bricolage
Grotesque, a sturdy sans serif, sets titles and big numbers; Figtree sets
everything you read or tap. Radii are 9 for the smallest things, 12 for chips, 16
for boxes and buttons, 20 for cards and 28 for the roof. There is one soft shadow,
under cards in light mode, and none in dark.

Tokens live in [`mobile/src/ui/theme.ts`](../mobile/src/ui/theme.ts); the
components built from them are in
[`mobile/src/ui/components.tsx`](../mobile/src/ui/components.tsx).

## Every colour has one job

This is the rule the rest follows from. A colour that means two things has to be
read; one that means a single thing is only seen.

| Colour | Means | Never |
|---|---|---|
| Aubergine | The house: the roof, and whatever can be tapped. Solid for the one main action of a page, lilac for all the others, and the words of a link | decoration |
| Butter yellow | You are here: the tab, the segment, the filter that is on | a button, a warning |
| A person's ink | Who: an avatar, whose plan it is, who did how much | a status |
| Red | Late, owed, gone wrong, or about to be deleted | a person, an accent |
| Green | Owed to you | "done": a ticked box is aubergine, like every other control |

## Palette

| Token | Light | Dark | Used for |
|---|---|---|---|
| `bg` | `#f7f3ea` | `#151116` | the paper |
| `surface` | `#ffffff` | `#251f27` | cards |
| `text` | `#231f2b` | `#f6f3ee` | text |
| `textMuted` | `#605966` | `#b9afbb` | what is said on the side |
| `roof` | `#593062` | `#43234b` | the roof; `roofDeep` is set into it, `roofRaised` stands out from it |
| `roofButton` | `#e3c8ea` | `#75527d` | every other button, where it is on the roof |
| `accent` | `#60356a` | `#9351a2` | the main button |
| `accentSoft` | `#e3c8ea` | `#5b3862` | every other button |
| `accentText` | `#60356a` | `#e2b7ec` | links, icons, tick boxes |
| `here` | `#ffd45c` | `#f7cb55` | where you are |
| `late` | `#c6203b` | `#cf2743` | the ground of a late label |
| `danger` | `#b9152f` | `#fe839d` | what you owe, what went wrong, and words that delete |
| `success` | `#096338` | `#75da9c` | what you are owed |

Contrast is calculated from the tokens after WCAG 2. Text on paper is 14.6:1 in
the light and 16.9:1 in the dark, muted text at least 5.2:1 on whatever it stands
on, and the words on a main button 9.5:1 and 5.3:1. The weakest pair in the system
is the words on a button on the roof in the dark, 5.1:1. The outline of a box to
type in is at least 3.2:1 with the card or the paper it stands on.

Yellow and white are too close to tell apart on their own (1.4:1), so a filter
that is on also has a dark edge and bolder words.

## Building a screen

A tab is a `TabScreen` with a `Page` in it, and in that a `Roof` and a `Body`:

```tsx
<TabScreen title="Lists">
  <Page>
    <Roof>
      <Seg … />
      <Field label="Add a to-do" … />
    </Roof>
    <Body>
      <Section title="To do">
        <Rows>…</Rows>
      </Section>
    </Body>
  </Page>
</TabScreen>
```

A page that opens on top of a tab has the phone's own title bar in the colour of
the roof, and is a `Screen`, with what belongs in the roof as its `roof`.

The title of a tab gives way to the project next to it, because the name says
whose list this is. It gets smaller, from 36 points down to 26 and on every tab by
the same amount, before a name is cut short. Where even that leaves too little, on
a very small phone or with large text, the project goes below the title.

A list of things to tick off is set in the regular weight. Where an hour or an
amount stands next to a name, the name is semi-bold, so that it holds its own. The
title of a card is bold and black, and red only where something is wrong. An empty
list is a few words on the paper, not a card.

Fields, muted text, filters and avatars know what they stand on and take the
colours for it, so a `Field` is the same line of code in the roof and on a card.

Everything that can be tapped has a target of at least 44 points, also where it
looks smaller. Text follows the size set on the phone; what cannot grow without
end, such as the words under the tabs, has a limit of its own. On an iPad the
content stays in a column of at most 680 points.

Where the parts of a row no longer fit next to each other, with large text or on a
small phone, the row breaks, rather than cutting a word or squeezing it into a
column of letters. What gets the room the others leave takes its width from
`useRoomFor`, which says how little of it is still enough.

## Light and dark

The palette follows the phone's appearance setting. It is read once at launch
(`scheme` in `theme.ts`), because every screen imports tokens as plain values
with no provider or hook. The consequence, stated honestly: switching the phone
between light and dark while the app is open takes effect the next time the app
is launched.

The six inks are the same in both, so a person keeps their colour. Only the
tints behind their plans change.

## Navigation

The app opens on Today, on the first launch as on every other: no welcome, no
form. Whoever is new has one person's calendar and to-do list, called Personal.

Five tabs: Today, Calendar, Lists, Notes, Money. The tab bar is a white card
above the bottom edge, with the active tab on yellow, and what scrolls fades into
the paper just above it. Lists has three segments: To do, Chores, Shopping. The
chat archive opens from the archive icon in the Notes header, and its messages
still turn up in Search.

Every tab shows one project at a time. The button in the roof says which, and is
the way to all the others, to starting one and to joining one. Today also has a
line for each of the other projects, so that nothing due in them is missed.
Offers to do more, such as starting a project with somebody, only turn up once
there is something in the app, and stay away once they are closed.

## Member colours

Colours are assigned by join order on the phone (`memberInk` in `theme.ts`,
applied in the store), not taken from the server, so all phones and both themes
agree: first to join is coral, second is teal, then blue, pear, rose and violet.
From the seventh person on they repeat. Friends who exist only on a ledger
continue the same sequence.

## What changed from Two Inks, and why

| Before | Now | Reason |
|---|---|---|
| Coral for the first person and for the main button, teal for the second and for highlights | A colour for the house, and people's inks only for people | When Ada was coral, every button looked like Ada's |
| The active tab and filter in coral or near-black, depending on the screen | Butter yellow, everywhere | One glance says where you are |
| Titles on the same oat ground as everything else | The roof | The box to type in is the most used thing in the app, and now the first thing on each page |
| Fraunces and DM Sans | Bricolage Grotesque and Figtree | A soft serif looked like a notebook; this is a tool used in a hurry, in a kitchen or a supermarket |
| Amber for due soon | Words | It was one more colour to learn, for something the date already says |
| Emoji as icons | Drawn icons | They looked different on every phone, and never matched the rest |

## Not done

- Live theme switching without a relaunch.
- A layered icon file for Apple's Icon Composer. The flat icon is accepted by
  the App Store and has a dark and a tinted version, but with layers the phone can
  put light and depth between the parts; `mobile/assets/logo.svg` has the mark as
  one shape per colour to start from.
- Widgets, which need native targets.
