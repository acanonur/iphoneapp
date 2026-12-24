/**
 * The Mandalina design system — "One Roof" — as tokens.
 *
 * The app is for what people have in common at home, so every page has the same
 * **roof**: a solid block in the colour of the house, with what the page is about
 * and the one box to type in. Everything the household has lives below it, on
 * warm paper, in white cards.
 *
 * Every colour has one job, so that it can be read without a legend:
 *
 *  - **Aubergine is the house.** The roof, and whatever can be tapped: solid
 *    for the one main action on a page, lilac for all others, and the words of
 *    a link.
 *  - **Butter yellow is where you are.** The tab, the segment, the filter that
 *    is on. Nothing else is yellow.
 *  - **People have inks.** Coral for the first to join and teal for the second,
 *    then blue, pear, rose and violet. A person's colour only ever says *who*:
 *    their avatar, their plans.
 *  - **Red is late, owed, gone wrong or about to be deleted**, and green is
 *    owed to you. They are never decoration.
 *
 * The orange of the icon is not among them. In here it would be taken for the
 * coral of the first person.
 *
 * **Bricolage Grotesque** sets the titles and the big numbers. **Figtree** sets
 * everything you read or tap.
 *
 * Every text here has a contrast of at least 4.5 to 1 with what it is meant to
 * stand on, and every edge that says "this can be used" at least 3 to 1.
 */

import { Appearance } from 'react-native';
import { deviceOffset } from '../../../shared/src/localTime.js';
import { hasHour } from '../../../shared/src/todos.js';

/**
 * The appearance the app launched in.
 *
 * Read once, at module load, on purpose: every screen builds its styles from
 * these tokens as plain values, so they can be imported anywhere without a hook
 * or a provider. The cost is that flipping the phone between light and dark
 * while the app is open takes effect the next time it launches.
 */
export const scheme: 'light' | 'dark' = Appearance.getColorScheme() === 'dark' ? 'dark' : 'light';

/** The colour of every letter on butter and on a person's ink. */
const INK = '#231f2b';

const light = {
  /** The paper a page is made of. */
  bg: '#f7f3ea',
  /** Cards, one step above it. */
  surface: '#ffffff',
  /** A card, or a row of one, with a finger on it. */
  pressed: '#f3eee3',
  text: INK,
  textMuted: '#605966',
  /** Between the rows of a card. */
  line: '#e6e3da',
  /** Around what can be typed in. */
  outline: '#847d8a',

  roof: '#593062',
  /** Set into the roof: the track of a segmented control, the split of the chores. */
  roofDeep: '#45214e',
  /** Standing out from it: the button with the project's name. */
  roofRaised: '#6f4678',
  /** Every other button on it. In the dark it is lighter than elsewhere, or it would be lost there. */
  roofButton: '#e3c8ea',
  onRoof: '#ffffff',
  onRoofMuted: '#e2d3e6',
  roofField: '#ffffff',
  onRoofField: INK,
  roofFieldHint: '#605966',

  /** The one main action. */
  accent: '#60356a',
  onAccent: '#ffffff',
  /** Links, icons and tick boxes, on paper and on cards. */
  accentText: '#60356a',
  /** Every other button. */
  accentSoft: '#e3c8ea',
  onAccentSoft: '#4e2756',

  here: '#ffd45c',
  onHere: INK,
  /** Around a chip that is on. Next to white ones, yellow alone is too faint a difference. */
  hereEdge: INK,

  success: '#096338',
  danger: '#b9152f',
  dangerSoft: '#fde2e2',
  late: '#c6203b',
  onLate: '#ffffff',

  /** What only has to be known about: a plan in another project, a busy hour. */
  elsewhere: '#f3eee3',
} as const;

type Palette = { [K in keyof typeof light]: string };

const dark: Palette = {
  bg: '#151116',
  surface: '#251f27',
  pressed: '#2f2730',
  text: '#f6f3ee',
  textMuted: '#b9afbb',
  line: '#3b343d',
  outline: '#776c79',

  roof: '#43234b',
  roofDeep: '#2f1435',
  roofRaised: '#5b3962',
  roofButton: '#75527d',
  onRoof: '#ffffff',
  onRoofMuted: '#dccae0',
  roofField: '#64456b',
  onRoofField: '#ffffff',
  roofFieldHint: '#e1cfe5',

  accent: '#9351a2',
  onAccent: '#ffffff',
  accentText: '#e2b7ec',
  accentSoft: '#5b3862',
  onAccentSoft: '#f4ddf9',

  here: '#f7cb55',
  onHere: INK,
  hereEdge: '#f7cb55',

  success: '#75da9c',
  danger: '#fe839d',
  dangerSoft: '#522026',
  late: '#cf2743',
  onLate: '#ffffff',

  elsewhere: '#352f36',
};

/** Coral, teal, blue, pear, rose, violet: the same in the light and in the dark. */
const INKS = ['#f0704f', '#4cb7b1', '#75a3f9', '#b3c750', '#ed8fb9', '#b596ec'] as const;

/** The same six as the ground of a plan or an hour, with text on them. */
const TINTS =
  scheme === 'dark'
    ? ['#773828', '#065253', '#2f4378', '#47501c', '#6c354f', '#523e74']
    : ['#ffcbbd', '#abe6e5', '#c2d6fe', '#dae8ab', '#facadd', '#dbcef7'];

export const colors = {
  ...(scheme === 'dark' ? dark : light),
  /** Initials, on any ink. */
  onInk: INK,
  /** For somebody who is not there any more. */
  nobody: '#a9a2ac',
} as const;

/**
 * The ink for the nth member, by the order people joined, wrapping for
 * unusually large households. Friends who exist only on a ledger continue the
 * same sequence.
 */
export function memberInk(index: number): string {
  return INKS[((index % INKS.length) + INKS.length) % INKS.length]!;
}

/** The ground for what belongs to the person with that ink. */
export function memberTint(ink: string | null | undefined): string {
  return TINTS[INKS.findIndex((other) => other === ink)] ?? colors.elsewhere;
}

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  /** From one section of a page to the next. */
  section: 28,
} as const;

export const radius = {
  /** Tick boxes, small labels. */
  sm: 9,
  /** Chips, and the blocks of a day. */
  md: 12,
  /** Fields, buttons and segmented controls. */
  lg: 16,
  /** Cards. */
  card: 20,
  /** The two lower corners of the roof. */
  roof: 28,
} as const;

/** No line of text gets longer than is comfortable on an iPad. */
export const COLUMN = { width: '100%', maxWidth: 680, alignSelf: 'center' } as const;

/** The one shadow in the system: a card lifting a step off the paper. The dark has no use for it. */
export const elevation = {
  card:
    scheme === 'dark'
      ? {}
      : {
          shadowColor: '#3c2d14',
          shadowOpacity: 0.07,
          shadowRadius: 9,
          shadowOffset: { width: 0, height: 4 },
          elevation: 1,
        },
} as const;

export const fonts = {
  /** The name of a page, and the big numbers. */
  display: 'BricolageGrotesque_800ExtraBold',
  /** What a section is called. */
  title: 'BricolageGrotesque_700Bold',
  /** Buttons, the title of a card, amounts. */
  bold: 'Figtree_700Bold',
  semi: 'Figtree_600SemiBold',
  body: 'Figtree_400Regular',
} as const;

export const typography = {
  /** The name of a page. It is always on the roof. */
  title: {
    fontFamily: fonts.display,
    fontSize: 36,
    // An iPhone cuts off what reaches above its line, like the dots of an Ö or an İ.
    lineHeight: 44,
    letterSpacing: -0.8,
    color: colors.onRoof,
  },
  /** What a section is called. */
  heading: {
    fontFamily: fonts.title,
    fontSize: 21,
    lineHeight: 26,
    letterSpacing: -0.3,
    color: colors.text,
  },
  /** The title of a card, a plan or a note. */
  subheading: {
    fontFamily: fonts.bold,
    fontSize: 16.5,
    lineHeight: 22,
    color: colors.text,
  },
  body: {
    fontFamily: fonts.body,
    fontSize: 16.5,
    lineHeight: 22,
    color: colors.text,
  },
  /** An explanation. */
  small: {
    fontFamily: fonts.body,
    fontSize: 14.5,
    lineHeight: 20,
    color: colors.textMuted,
  },
  /** The second line of a row. */
  tiny: {
    fontFamily: fonts.body,
    fontSize: 13.5,
    lineHeight: 18,
    color: colors.textMuted,
  },
  /** Above a field, or a choice. */
  label: {
    fontFamily: fonts.semi,
    fontSize: 14,
    lineHeight: 18,
    color: colors.text,
  },
} as const;

// ---------------------------------------------------------------------------
// Formatting helpers (they shape words, not pixels)
// ---------------------------------------------------------------------------

/** Formats a timestamp the way a person would say it. */
export function relativeDay(ms: number, now = Date.now()): string {
  const day = 24 * 3600_000;
  const startOf = (t: number) => {
    const d = new Date(t);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  };
  const diff = Math.round((startOf(ms) - startOf(now)) / day);

  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  if (diff === -1) return 'Yesterday';
  if (diff > 1 && diff < 7) {
    return new Date(ms).toLocaleDateString(undefined, { weekday: 'long' });
  }
  return new Date(ms).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: new Date(ms).getFullYear() === new Date(now).getFullYear() ? undefined : 'numeric',
  });
}

/** The same in the middle of a sentence: "today", but still "Friday". */
export function relativeDayInText(ms: number, now = Date.now()): string {
  return relativeDay(ms, now).replace(/^(?:Today|Tomorrow|Yesterday)$/, (day) => day.toLowerCase());
}

/** "Tue 8 Sep" — the secondary date shown beside a day heading. */
export function shortDate(ms: number): string {
  return new Date(ms).toLocaleDateString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
}

/** "Friday 18 December 2026", for what may be long ago. */
export function fullDate(ms: number): string {
  return new Date(ms).toLocaleDateString(undefined, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

const digitsAt = (hour: number) =>
  new Date(2026, 0, 1, hour).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }).replace(/\D/g, '');

/** A clock with AM and PM shows the same digits at 1 and at 13. It writes "9:00 AM", without a zero in front. */
const HOUR = digitsAt(1) === digitsAt(13) ? 'numeric' : '2-digit';

export function clockTime(ms: number): string {
  return new Date(ms).toLocaleTimeString(undefined, { hour: HOUR, minute: '2-digit' });
}

/** The hour somebody wants to have it done by, if they said one. */
export function dueHour(dueAt: number): string | null {
  return hasHour(dueAt, deviceOffset) ? clockTime(dueAt) : null;
}

/** "tomorrow", or "tomorrow, 15:00". */
export function dueInText(dueAt: number): string {
  return [relativeDayInText(dueAt), dueHour(dueAt)].filter(Boolean).join(', ');
}

export function shortDateTime(ms: number): string {
  return `${relativeDay(ms)}, ${clockTime(ms)}`;
}

export { initials } from '../../../shared/src/people.js';
