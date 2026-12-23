/**
 * The building blocks of "One Roof".
 *
 * Every screen is assembled from these, which is what lets the look of the
 * whole app live in two files (this one and `theme.ts`):
 *
 *  - **A page is a `Roof` and a `Body`.** The roof says what the page is about
 *    and has the box to type in; everything else is on the paper below it.
 *  - **Cards carry groups.** `Rows` is a card with one thing per row and a soft
 *    line between them, `Section` puts a heading above whatever belongs
 *    together. Nothing is boxed in by heavy rules.
 *  - **A part knows what it stands on.** The same field, chip or line of text
 *    looks right on the roof, on the paper and in a card without being told.
 *  - **Nothing has a margin of its own.** Whatever holds things together says
 *    how far apart they are.
 *  - **What is on is butter yellow, what can be tapped has the colour of the
 *    house.** One solid button for the main action on a page, lilac ones for
 *    everything else.
 *  - **People are circles in their own ink**, by the order they joined.
 */

import {
  Children,
  createContext,
  isValidElement,
  useContext,
  useEffect,
  useRef,
  type ReactNode,
  type Ref,
} from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
  type GestureResponderEvent,
  type LayoutRectangle,
  type ScrollViewProps,
  type TextInputProps,
  type TextProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CheckIcon } from './icons.js';
import { COLUMN, colors, elevation, fonts, initials, radius, spacing, typography } from './theme.js';

/** What something stands on. */
const On = createContext<'roof' | 'paper' | 'card'>('paper');

// ---------------------------------------------------------------------------
// Pages
// ---------------------------------------------------------------------------

/**
 * What scrolls on a page: a `Roof`, and a `Body` below it. Pulled down, it
 * uncovers more of the roof, and pulled up, more paper.
 */
export function Page({
  children,
  ...props
}: Omit<ScrollViewProps, 'style' | 'contentContainerStyle'> & { ref?: Ref<ScrollView> }) {
  return (
    <View style={styles.page}>
      <View style={styles.behindRoof} />
      <ScrollView
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        {...props}
        contentContainerStyle={styles.pageContent}
      >
        {children}
      </ScrollView>
    </View>
  );
}

/**
 * The coloured top of a page. With nothing in it, it only rounds off the title
 * bar above.
 */
export function Roof({ children, continues = false }: { children?: ReactNode; continues?: boolean }) {
  const isEmpty = Children.toArray(children).length === 0;

  return (
    <On.Provider value="roof">
      <View style={[styles.roof, isEmpty ? styles.roofEmpty : null, continues ? styles.roofContinues : null]}>
        {isEmpty ? null : <View style={styles.roofColumn}>{children}</View>}
      </View>
    </On.Provider>
  );
}

/** Something set into the roof, for what there is to know rather than to do. */
export function Inset({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  return <View style={[styles.inset, style]}>{children}</View>;
}

/** Everything below the roof, one thing `gap` away from the next. */
export function Body({ children, gap = spacing.section }: { children: ReactNode; gap?: number }) {
  return <View style={[styles.body, { gap }]}>{children}</View>;
}

/** A page with a title bar of its own. */
export function Screen({
  roof,
  children,
  gap = spacing.lg,
  scroll = false,
  noHeader = false,
}: {
  /** What belongs in the roof, below the title bar. */
  roof?: ReactNode;
  children?: ReactNode;
  gap?: number;
  scroll?: boolean;
  /** There is no title bar above it that has made room for the status bar. */
  noHeader?: boolean;
}) {
  const content = (
    <>
      <Roof>{roof}</Roof>
      <Body gap={gap}>{children}</Body>
    </>
  );
  const page = scroll ? <Page>{content}</Page> : <View style={styles.page}>{content}</View>;

  return noHeader ? (
    <SafeAreaView style={styles.safeRoof} edges={['top', 'left', 'right']}>
      {page}
    </SafeAreaView>
  ) : (
    page
  );
}

/**
 * The title of a tab, which stays where it is while the page below it scrolls,
 * and whatever belongs at the right, or `below` it where there is not room for
 * both in one line.
 */
export function ScreenHeader({
  title,
  size = typography.title.fontSize,
  below = false,
  right,
}: {
  title: string;
  size?: number;
  below?: boolean;
  right: ReactNode;
}) {
  return (
    <On.Provider value="roof">
      <View style={styles.header}>
        <Text
          style={[typography.title, { fontSize: size, lineHeight: Math.round(size * 1.22), flexShrink: 1 }]}
          numberOfLines={1}
          maxFontSizeMultiplier={TITLE_GROWS}
        >
          {title}
        </Text>
        <View style={[styles.headerRight, below && { width: '100%' }]}>{right}</View>
      </View>
    </On.Provider>
  );
}

/** The name of a page is large already, and does not need to grow any further with the text. */
export const TITLE_GROWS = 1.6;

/** What a card or a part of a page is called. */
export function Heading({ children, style }: { children: ReactNode; style?: TextStyle }) {
  return (
    // Any larger, and "Wednesday" would be broken in two on a small phone.
    <Text style={[typography.heading, style]} maxFontSizeMultiplier={2.35}>
      {children}
    </Text>
  );
}

/**
 * What belongs together, under what it is called. `meta` says something about
 * all of it, and `action` leads on from here.
 */
export function Section({
  title,
  meta,
  action,
  gap = 10,
  children,
}: {
  title: string;
  meta?: ReactNode;
  action?: { label: string; onPress: () => void };
  gap?: number;
  children?: ReactNode;
}) {
  return (
    <View style={{ gap }}>
      <View style={styles.sectionHead}>
        <Heading style={{ flexShrink: 1 }}>{title}</Heading>
        {typeof meta === 'string' ? <Text style={typography.tiny}>{meta}</Text> : meta}
        {action ? (
          <Pressable
            onPress={action.onPress}
            hitSlop={8}
            accessibilityRole="button"
            style={({ pressed }) => [styles.sectionAction, pressed && pressedStyle]}
          >
            <Text style={styles.sectionActionLabel}>{action.label}</Text>
          </Pressable>
        ) : null}
      </View>
      {children}
    </View>
  );
}

export function Row({
  children,
  gap = spacing.sm,
  style,
}: {
  children: ReactNode;
  gap?: number;
  style?: ViewStyle;
}) {
  // Not as `gap`, so that a `style` can still say how far apart its lines are.
  return (
    <View style={[{ flexDirection: 'row', alignItems: 'center', columnGap: gap, rowGap: gap }, style]}>
      {children}
    </View>
  );
}

/**
 * For what gets the room that the rest of its row leaves. In a row that wraps,
 * the rest goes below it where that would be less than this much, which is how
 * everything stays readable with large text and on a small phone.
 *
 * It must not get a `flexShrink` as well: Yoga takes the only child of a row
 * that can both grow and shrink for 0 wide, and never wraps that row.
 */
export function useRoomFor(points: number): ViewStyle {
  const { fontScale } = useWindowDimensions();
  return { flexGrow: 1, flexBasis: points * fontScale, maxWidth: '100%' };
}

// ---------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------

/** For whole sentences: an iPhone then leaves no single word for the last line. */
const noLastWord = { lineBreakStrategyIOS: 'push-out' } as const satisfies TextProps;

export function Muted({
  children,
  numberOfLines,
  style,
}: {
  children: ReactNode;
  numberOfLines?: number;
  style?: TextStyle;
}) {
  const onRoof = useContext(On) === 'roof';
  return (
    <Text
      style={[typography.small, onRoof && { color: colors.onRoofMuted }, style]}
      numberOfLines={numberOfLines}
      {...noLastWord}
    >
      {children}
    </Text>
  );
}

/** What is past its date. It looks the same wherever it is said. */
export function Late({ children }: { children: ReactNode }) {
  return (
    <View style={styles.late}>
      <Text style={styles.lateLabel}>{children}</Text>
    </View>
  );
}

export function EmptyState({ title, body, action }: { title: string; body: string; action?: ReactNode }) {
  return (
    <View style={{ gap: spacing.sm }}>
      <Heading>{title}</Heading>
      <Muted>{body}</Muted>
      {action ? <View style={{ marginTop: spacing.md }}>{action}</View> : null}
    </View>
  );
}

// ---------------------------------------------------------------------------
// Cards
// ---------------------------------------------------------------------------

/** A white sheet a step above the paper. */
export function Card({
  children,
  onPress,
  selected,
  tone = 'plain',
  style,
}: {
  children: ReactNode;
  onPress?: () => void;
  /** One of several, and the one that is on. It gets a `HereMark` as well. */
  selected?: boolean;
  /** Something is wrong. */
  tone?: 'plain' | 'danger';
  style?: ViewStyle;
}) {
  const look = [styles.card, tone === 'danger' ? styles.cardDanger : null];

  return (
    <On.Provider value="card">
      {onPress ? (
        <Pressable
          onPress={onPress}
          accessibilityRole="button"
          accessibilityState={{ selected }}
          style={({ pressed }) => [look, pressed && { backgroundColor: colors.pressed }, style]}
        >
          {children}
        </Pressable>
      ) : (
        <View style={[look, style]}>{children}</View>
      )}
    </On.Provider>
  );
}

/** A card that says what it is about in its first line. */
export function NoticeCard({
  kicker,
  tone,
  children,
}: {
  kicker: string;
  tone?: 'plain' | 'danger';
  children: ReactNode;
}) {
  return (
    <Card tone={tone}>
      <Text style={tone === 'danger' ? styles.wrong : typography.subheading}>{kicker}</Text>
      {typeof children === 'string' ? (
        <Text style={typography.body} {...noLastWord}>
          {children}
        </Text>
      ) : (
        children
      )}
    </Card>
  );
}

/** A card with a row for each of its children, and a soft line between them. */
export function Rows({ children }: { children: ReactNode }) {
  const rows = Children.toArray(children);
  if (rows.length === 0) return null;

  return (
    <On.Provider value="card">
      <View style={[styles.card, styles.rows]}>
        {rows.map((row, index) => (
          <View key={isValidElement(row) ? row.key : index} style={index > 0 && styles.rowLine}>
            {row}
          </View>
        ))}
      </View>
    </On.Provider>
  );
}

/** How one of those rows is laid out, for whatever view or button it is. */
export const rowStyle = {
  flexDirection: 'row',
  alignItems: 'center',
  // The lines of a row that wraps stay in the middle of it.
  alignContent: 'center',
  gap: spacing.md,
  minHeight: 54,
  paddingVertical: 10,
} as const satisfies ViewStyle;

/** For what opens such a row: it can be tapped over the whole height of it. */
export const wholeHeight = {
  marginVertical: -rowStyle.paddingVertical,
  paddingVertical: rowStyle.paddingVertical,
} as const satisfies ViewStyle;

// ---------------------------------------------------------------------------
// People
// ---------------------------------------------------------------------------

/** A circle in somebody's ink, with their initials. */
export function Avatar({ name, color, size = 28 }: { name: string; color: string; size?: number }) {
  // Two letters have to be readable in the smallest circle, and stay in it with large text.
  const fontSize = Math.max(11, Math.round(size * 0.36));

  return (
    <View style={[styles.avatar, { width: size, height: size, borderRadius: size / 2, backgroundColor: color }]}>
      <Text
        maxFontSizeMultiplier={1.15}
        style={{
          fontFamily: fonts.bold,
          fontSize,
          lineHeight: Math.round(fontSize * 1.35),
          color: colors.onInk,
        }}
      >
        {initials(name)}
      </Text>
    </View>
  );
}

/**
 * Several people at once, overlapping the way they do in a photo, but never
 * far enough to cover a letter. More than `max` are summed up in a number.
 */
export function Avatars({
  members,
  size = 28,
  max = 4,
  ground,
}: {
  members: readonly { id: string; name: string; color: string }[];
  size?: number;
  max?: number;
  /** The colour behind them, which separates one from the next. */
  ground: string;
}) {
  const onRoof = useContext(On) === 'roof';
  const shown = members.length > max ? members.slice(0, max - 1) : members;
  const hidden = members.length - shown.length;

  return (
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      {shown.map((member, index) => (
        <View
          key={member.id}
          style={{
            // What is left of the one before has room for two letters.
            marginLeft: index === 0 ? 0 : 8 - size / 2,
            borderWidth: 2,
            borderColor: ground,
            borderRadius: size,
          }}
        >
          <Avatar name={member.name} color={member.color} size={size} />
        </View>
      ))}
      {hidden > 0 ? (
        <Text style={[typography.tiny, { marginLeft: 3 }, onRoof && { color: colors.onRoofMuted }]}>
          +{hidden}
        </Text>
      ) : null}
    </View>
  );
}

// ---------------------------------------------------------------------------
// Things to tap
// ---------------------------------------------------------------------------

/** With a finger on it, for whatever has no such colour of its own. */
export const pressedStyle = { opacity: 0.75 } as const satisfies ViewStyle;

export function Button({
  label,
  accessibilityLabel,
  onPress,
  variant = 'primary',
  danger = false,
  disabled = false,
  busy = false,
  icon,
  block = false,
  small = false,
  style,
}: {
  label: string;
  /** For VoiceOver, where the label alone does not say what it is about. */
  accessibilityLabel?: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'ghost';
  /** It deletes something. */
  danger?: boolean;
  disabled?: boolean;
  busy?: boolean;
  /** Sits after the label; at the far edge of a full-width button. */
  icon?: ReactNode;
  block?: boolean;
  /** Belongs to one thing among several, rather than to the page. */
  small?: boolean;
  style?: ViewStyle;
}) {
  const onRoof = useContext(On) === 'roof';
  const look = {
    primary: { bg: colors.accent, fg: colors.onAccent },
    secondary: { bg: onRoof ? colors.roofButton : colors.accentSoft, fg: colors.onAccentSoft },
    ghost: { bg: 'transparent', fg: danger ? colors.danger : colors.accentText },
  }[variant];
  const isGhost = variant === 'ghost';
  // Grey rather than faded, so that it can still be read.
  const fg = disabled ? colors.textMuted : look.fg;
  // The lines of a long label are centred, unless something stands next to them
  // or there is no button to be seen that they could be in the middle of.
  const textAlign = icon || (isGhost && small) ? 'auto' : 'center';

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || busy}
      hitSlop={small ? 4 : undefined}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled: disabled || busy, busy }}
      style={({ pressed }) => [
        styles.button,
        small && styles.buttonSmall,
        {
          backgroundColor: disabled && !isGhost ? colors.line : look.bg,
          justifyContent: block && icon ? 'space-between' : 'center',
          width: block ? '100%' : undefined,
        },
        isGhost && { paddingHorizontal: small ? 0 : spacing.xs },
        pressed && pressedStyle,
        style,
      ]}
    >
      {/*
        The label stays while busy. Swapping it out for a bare spinner threw
        away the one thing that says what is happening — several callers pass a
        label like "Searching…" precisely for this moment — and left the button
        jumping between two widths. The spinner takes the icon's place instead.
      */}
      <Text style={[styles.buttonLabel, small && styles.buttonLabelSmall, { color: fg, textAlign }]}>
        {label}
      </Text>
      {busy ? <ActivityIndicator color={fg} size="small" /> : icon}
    </Pressable>
  );
}

/** A picture of what it does, for where there is no room for the word. */
export function IconButton({
  label,
  icon,
  onPress,
  style,
}: {
  /** The word, for VoiceOver. */
  label: string;
  icon: ReactNode;
  onPress: () => void;
  style?: ViewStyle;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.iconButton, pressed && pressedStyle, style]}
    >
      {icon}
    </Pressable>
  );
}

/**
 * A chip that can be on, or, with nothing to tap, a small label. On the paper
 * chips are white, and lilac where it is white around them.
 */
export function Tag({
  label,
  selected = false,
  onPress,
  icon,
}: {
  label: string;
  selected?: boolean;
  onPress?: (event: GestureResponderEvent) => void;
  /** In front of the label. */
  icon?: ReactNode;
}) {
  const onPaper = useContext(On) === 'paper';

  if (!onPress && !selected) {
    return (
      <View style={[styles.tag, onPaper && { backgroundColor: colors.surface }]}>
        {icon}
        <Text style={styles.tagLabel}>{label}</Text>
      </View>
    );
  }

  const look = [styles.chip, onPaper ? styles.chipOnPaper : null, selected ? styles.chipOn : null];
  const body = (
    <>
      {icon}
      <Text style={[styles.chipLabel, { color: chipInk(onPaper, selected) }, selected && styles.chipLabelOn]}>
        {label}
      </Text>
    </>
  );
  if (!onPress) return <View style={look}>{body}</View>;

  return (
    <Pressable
      onPress={onPress}
      hitSlop={3}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      style={({ pressed }) => [look, pressed && pressedStyle]}
    >
      {body}
    </Pressable>
  );
}

const chipInk = (onPaper: boolean, selected: boolean): string =>
  selected ? colors.onHere : onPaper ? colors.accentText : colors.onAccentSoft;

/** At the end of the one row, or card, that is on. */
export function HereMark() {
  return (
    <View style={styles.hereMark}>
      <CheckIcon size={16} color={colors.onHere} strokeWidth={3} />
    </View>
  );
}

export interface SegOption<T extends string> {
  value: T;
  label: string;
}

/** Two to four modes that exclude each other, over the whole width. */
export function Seg<T extends string>({
  options,
  value,
  onChange,
}: {
  options: readonly SegOption<T>[];
  value: T;
  onChange: (value: T) => void;
}) {
  const ground = useContext(On);

  return (
    <View
      style={[
        styles.seg,
        { backgroundColor: { roof: colors.roofDeep, paper: colors.surface, card: colors.bg }[ground] },
      ]}
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <Pressable
            key={option.value}
            onPress={() => onChange(option.value)}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            style={({ pressed }) => [
              styles.segOption,
              active && { backgroundColor: colors.here },
              !active && pressed && pressedStyle,
            ]}
          >
            <Text
              maxFontSizeMultiplier={1.2}
              style={{
                textAlign: 'center',
                fontFamily: active ? fonts.bold : fonts.semi,
                fontSize: 15.5,
                lineHeight: 20,
                color: active ? colors.onHere : ground === 'roof' ? colors.onRoof : colors.text,
              }}
            >
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export interface TextTab<T extends string> {
  value: T;
  label: string;
  /** Shown small after the label. */
  count?: number;
}

/**
 * Many options as a row of chips, of which one is on. Reaches from one edge of
 * the page to the other, scrolls when the labels outgrow that, and to the
 * active one.
 */
export function TextTabs<T extends string>({
  tabs,
  value,
  onChange,
  still = false,
}: {
  tabs: readonly TextTab<T>[];
  value: T | null;
  onChange: (value: T) => void;
  /** Stays where it is, for where another tap in the same place turns the active one off again. */
  still?: boolean;
}) {
  const track = useRef<ScrollView>(null);
  const width = useRef(0);
  const places = useRef(new Map<T, LayoutRectangle>()).current;

  useEffect(() => {
    // Chosen from another screen, it takes a moment until this one is there.
    const timer = setTimeout(() => {
      const place = still || value === null ? undefined : places.get(value);
      if (place) track.current?.scrollTo({ x: place.x + (place.width - width.current) / 2 });
    }, 100);
    return () => clearTimeout(timer);
  }, [value]);

  return (
    <ScrollView
      ref={track}
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      onLayout={({ nativeEvent }) => {
        width.current = nativeEvent.layout.width;
      }}
      style={styles.chipTrack}
      contentContainerStyle={styles.chipTrackContent}
    >
      {tabs.map((tab) => {
        const active = tab.value === value;
        const color = chipInk(true, active);
        return (
          <Pressable
            key={tab.value}
            onPress={() => onChange(tab.value)}
            onLayout={({ nativeEvent }) => places.set(tab.value, nativeEvent.layout)}
            hitSlop={3}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            style={({ pressed }) => [
              styles.chip,
              styles.chipOnPaper,
              active && styles.chipOn,
              pressed && pressedStyle,
            ]}
          >
            <Text style={[styles.chipLabel, { color }, active && styles.chipLabelOn]}>{tab.label}</Text>
            {tab.count ? <Text style={[styles.chipCount, { color }]}>{tab.count}</Text> : null}
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

/** When and where the last of these taps counted. */
let lastTap = { at: 0, x: 0, y: 0 };

/**
 * For whatever goes away when it is tapped: the next thing slides under the
 * finger, where the second half of a double tap would do the same to that one,
 * and nothing would point it out.
 */
export function onceHere(act: () => void): (event: GestureResponderEvent) => void {
  return ({ nativeEvent: { pageX, pageY } }) => {
    const at = Date.now();
    const again = Math.abs(at - lastTap.at) < 400 && Math.hypot(pageX - lastTap.x, pageY - lastTap.y) < 30;
    if (again) return;
    lastTap = { at, x: pageX, y: pageY };
    act();
  };
}

const TICK = 26;
/** The least a thumb needs. */
const THUMB = 44;

/** A box that fills with the colour of the house when it is ticked. */
export function TickBox({
  checked,
  onPress,
  label,
}: {
  checked: boolean;
  onPress: () => void;
  /** What it ticks, for VoiceOver. */
  label: string;
}) {
  return (
    <Pressable
      onPress={onceHere(onPress)}
      accessibilityRole="checkbox"
      accessibilityLabel={label}
      accessibilityState={{ checked }}
      // It takes up no more room than the box, and reaches out beyond it.
      style={{
        width: THUMB,
        height: THUMB,
        margin: (TICK - THUMB) / 2,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <View style={[styles.tick, checked && { backgroundColor: colors.accent, borderColor: colors.accent }]}>
        {checked ? <CheckIcon size={16} color={colors.onAccent} strokeWidth={3.4} /> : null}
      </View>
    </Pressable>
  );
}

// ---------------------------------------------------------------------------
// Typing
// ---------------------------------------------------------------------------

/** Android would paint the marked words over with it, so there it is only the cursor. */
const caret = (color: string): TextInputProps =>
  Platform.OS === 'android' ? { cursorColor: color } : { selectionColor: color };

export function Field({
  label,
  hint,
  hintIcon,
  containerStyle,
  ...props
}: TextInputProps & {
  ref?: Ref<TextInput>;
  label?: string;
  hint?: string;
  /** In front of the hint. */
  hintIcon?: ReactNode;
  containerStyle?: ViewStyle;
}) {
  const onRoof = useContext(On) === 'roof';

  // `style` belongs to the input itself; layout that positions the field as a
  // whole, like flex inside a row, has to reach the wrapper, which is why
  // `containerStyle` exists.
  return (
    <View style={[{ gap: 7 }, containerStyle]}>
      {label ? <Text style={[styles.fieldLabel, onRoof && { color: colors.onRoof }]}>{label}</Text> : null}
      <TextInput
        placeholderTextColor={onRoof ? colors.roofFieldHint : colors.textMuted}
        accessibilityLabel={label}
        {...caret(onRoof ? colors.onRoofField : colors.accentText)}
        {...props}
        style={[
          styles.input,
          onRoof && styles.inputOnRoof,
          props.multiline && { minHeight: 96, textAlignVertical: 'top' },
          props.style,
        ]}
      />
      {hint ? (
        <View style={styles.hintRow}>
          {hintIcon}
          <Text
            style={[styles.hint, onRoof && { color: colors.onRoofMuted }]}
            numberOfLines={4}
            {...noLastWord}
          >
            {hint}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.bg },
  // As far as a finger can pull a page down, and not so far that it would show above the keyboard.
  behindRoof: { position: 'absolute', top: 0, left: 0, right: 0, height: '40%', backgroundColor: colors.roof },
  pageContent: { flexGrow: 1, backgroundColor: colors.bg },
  safeRoof: { flex: 1, backgroundColor: colors.roof },
  roof: {
    backgroundColor: colors.roof,
    paddingTop: 6,
    paddingBottom: 20,
    borderBottomLeftRadius: radius.roof,
    borderBottomRightRadius: radius.roof,
  },
  roofContinues: { paddingBottom: 8, borderBottomLeftRadius: 0, borderBottomRightRadius: 0 },
  // As high as its corners are round. Any less, and there is a step where they meet the title bar.
  roofEmpty: { height: radius.roof, paddingTop: 0, paddingBottom: 0 },
  roofColumn: { ...COLUMN, paddingHorizontal: spacing.lg, gap: 14 },
  inset: {
    backgroundColor: colors.roofDeep,
    borderRadius: radius.lg,
    borderCurve: 'continuous',
    padding: 14,
    gap: 10,
  },
  body: { ...COLUMN, paddingHorizontal: spacing.lg, paddingTop: spacing.xl, paddingBottom: 48 },
  header: {
    ...COLUMN,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: spacing.md,
    rowGap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingTop: 6,
    paddingBottom: 8,
  },
  headerRight: { flexGrow: 1, maxWidth: '100%', flexDirection: 'row', justifyContent: 'flex-end' },
  // As high as the button in it, also where there is none.
  sectionHead: {
    minHeight: 30,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    alignContent: 'center',
    columnGap: spacing.md,
    rowGap: spacing.xs,
  },
  sectionAction: {
    backgroundColor: colors.accentSoft,
    borderRadius: radius.md,
    paddingVertical: 5,
    paddingHorizontal: 13,
  },
  sectionActionLabel: { fontFamily: fonts.bold, fontSize: 14, lineHeight: 20, color: colors.onAccentSoft },

  late: {
    alignSelf: 'flex-start',
    backgroundColor: colors.late,
    borderRadius: 8,
    paddingVertical: 2,
    paddingHorizontal: 8,
  },
  lateLabel: { fontFamily: fonts.bold, fontSize: 13, lineHeight: 18, color: colors.onLate },
  wrong: { ...typography.subheading, color: colors.danger },

  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    borderCurve: 'continuous',
    padding: spacing.lg,
    gap: 6,
    ...elevation.card,
  },
  cardDanger: { backgroundColor: colors.dangerSoft, shadowOpacity: 0, elevation: 0 },
  rows: { paddingVertical: spacing.xs, gap: 0 },
  rowLine: { borderTopWidth: 1, borderTopColor: colors.line },

  avatar: { alignItems: 'center', justifyContent: 'center' },

  button: {
    minHeight: 54,
    paddingVertical: 12,
    paddingHorizontal: 20,
    borderRadius: radius.lg,
    borderCurve: 'continuous',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  buttonSmall: { minHeight: 38, paddingVertical: 8, paddingHorizontal: 15, borderRadius: radius.md, gap: 7 },
  buttonLabel: { fontFamily: fonts.bold, fontSize: 16.5, lineHeight: 21, flexShrink: 1 },
  buttonLabelSmall: { fontSize: 14.5, lineHeight: 19 },

  iconButton: { width: THUMB, height: THUMB, alignItems: 'center', justifyContent: 'center' },

  tag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    maxWidth: '100%',
    backgroundColor: colors.pressed,
    borderRadius: radius.sm,
    paddingVertical: 4,
    paddingHorizontal: 10,
  },
  tagLabel: { fontFamily: fonts.semi, fontSize: 13.5, lineHeight: 18, color: colors.textMuted, flexShrink: 1 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    maxWidth: '100%',
    minHeight: 38,
    paddingVertical: 7,
    paddingHorizontal: 13.5,
    borderWidth: 1.5,
    borderColor: 'transparent',
    borderRadius: radius.md,
    borderCurve: 'continuous',
    backgroundColor: colors.accentSoft,
  },
  chipOnPaper: { backgroundColor: colors.surface, ...elevation.card },
  chipOn: { backgroundColor: colors.here, borderColor: colors.hereEdge },
  chipLabel: { fontFamily: fonts.semi, fontSize: 14.5, lineHeight: 20, flexShrink: 1 },
  chipLabelOn: { fontFamily: fonts.bold },
  hereMark: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.here,
  },
  chipCount: { fontFamily: fonts.bold, fontSize: 13, lineHeight: 20 },
  // Out to the edges of the page, and with room for the shadows of the chips.
  chipTrack: { flexGrow: 0, marginHorizontal: -spacing.lg, marginVertical: -10 },
  chipTrackContent: { gap: spacing.sm, paddingHorizontal: spacing.lg, paddingVertical: 10 },

  seg: { flexDirection: 'row', borderRadius: radius.lg, borderCurve: 'continuous', padding: 4 },
  segOption: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 0,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 42,
    paddingVertical: 8,
    paddingHorizontal: 2,
    borderRadius: radius.md,
  },

  tick: {
    width: TICK,
    height: TICK,
    borderRadius: radius.sm,
    borderWidth: 2,
    borderColor: colors.accentText,
    alignItems: 'center',
    justifyContent: 'center',
  },

  fieldLabel: { ...typography.label, paddingHorizontal: 2 },
  input: {
    minHeight: 54,
    paddingVertical: 14,
    paddingHorizontal: 15,
    borderWidth: 1.5,
    borderColor: colors.outline,
    borderRadius: radius.lg,
    borderCurve: 'continuous',
    backgroundColor: colors.surface,
    color: colors.text,
    fontFamily: fonts.body,
    fontSize: 16,
  },
  inputOnRoof: {
    borderColor: 'transparent',
    backgroundColor: colors.roofField,
    color: colors.onRoofField,
  },
  hintRow: { flexDirection: 'row', gap: 6, paddingHorizontal: 2 },
  hint: { fontFamily: fonts.body, fontSize: 13, lineHeight: 18, color: colors.textMuted, flexShrink: 1 },
});
