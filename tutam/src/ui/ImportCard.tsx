/**
 * "Add from a link or text": the card at the top of a new recipe.
 *
 * It takes a link or a whole text (pasted, typed, or handed over by the share
 * menu), reads it on the phone, and says what came of it: what was found, what
 * is missing, and how to get the rest. The form below gets the recipe through
 * `onFound`. Saving stays a decision of the cook.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, ActivityIndicator, Keyboard, Linking, Platform, Pressable, Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { choose, findRecipe, type Brought, type Found } from '../import/findRecipe';
import { loadPage } from '../import/http';
import { isSameLink } from '../import/links';
import { servicesRead } from '../import/switches';
import { isWhole, type RecipeDraft } from '../logic/recipeDraft';
import { localise } from '../logic/text';
import type { Lang, Recipe } from '../model/types';
import { useLang, useStore, useT } from '../store/useStore';
import { Button, Card, Chip, ChipRow, Field, Label } from './components';
import { CheckIcon, CloseIcon, CopyIcon } from './icons';
import { colors, fonts, spacing, type } from './theme';

type Translate = ReturnType<typeof useT>;

const wordsOf = ({ url, text }: Brought) => url ?? text ?? '';

/** "9 ingredients, 5 steps" */
function countsOf(draft: RecipeDraft, t: Translate): string {
  const count = (what: 'ingredients' | 'steps') => {
    const n = draft[what].length;
    if (n === 0) return '';
    return n === 1 ? t(`import.${what}.one`) : t(`import.${what}.many`, { count: n });
  };
  return [count('ingredients'), count('steps')].filter(Boolean).join(', ');
}

/** What the cook should know, in sentences. */
function explain({ problems, platform, source }: Found, t: Translate): string[] {
  const isPost = platform !== 'web';
  // Where the end of a post is missing, that the method is missing as well says nothing new.
  const told = problems.includes('cut') ? problems.filter((p) => p === 'cut' || p === 'translated') : problems;
  return told.flatMap((problem) => {
    if (problem === 'closed') return isPost ? [t('import.closed.post'), t('import.copy')] : [t('import.closed.page')];
    if (problem === 'cut') return [t('import.cut'), t('import.copy')];
    if (problem !== 'nothing') return [t(`import.${problem}`)];
    return [t(source ? (isPost ? 'import.nothing.post' : 'import.nothing.page') : 'import.nothing.text')];
  });
}

/** One of the cook's own recipes that came from the same post or page. */
function twinOf(recipes: Record<string, Recipe>, { source, via, choices, title }: Found, lang: Lang) {
  const links = [source, via].filter((link) => link != null);
  return Object.values(recipes).find(
    (recipe) =>
      // Of a page with five lemonades, the one in the book may be another.
      (!choices || localise(recipe.title, lang) === title) &&
      links.some(
        (link) =>
          (recipe.source && isSameLink(recipe.source, link)) ||
          (typeof recipe.notes === 'string' && recipe.notes.includes(link)),
      ),
  );
}

export function ImportCard({
  start,
  isFilled,
  onFound,
  saveLabel,
  onSave,
  onOpen,
}: {
  /** What the share menu handed over; it is read at once. */
  start?: Brought;
  /** Unless the form was filled from it earlier. */
  isFilled: boolean;
  /** Fills the form; `isChoice` for another recipe of the same page. False when the cook kept their own text. */
  onFound: (found: Found, isChoice: boolean) => Promise<boolean>;
  saveLabel: string;
  onSave: () => void;
  /** Goes to a recipe that is in the book already. */
  onOpen: (id: string) => void;
}) {
  const t = useT();
  const lang = useLang();
  const recipes = useStore((s) => s.recipes);
  const [brought, setBrought] = useState<Brought | undefined>(start);
  const [typed, setTyped] = useState(start ? wordsOf(start) : '');
  const [isBusy, setBusy] = useState(false);
  const [found, setFound] = useState<Found | null>(null);
  const [hasNothing, setHasNothing] = useState(false);
  const [showsText, setShowsText] = useState(false);
  /** The number of the latest reading. An older one that is still on its way no longer counts. */
  const run = useRef(0);
  const twin = useMemo(() => found && twinOf(recipes, found, lang), [recipes, found, lang]);

  useEffect(() => {
    if (start && !isFilled) void read(start);
    return () => {
      run.current += 1;
    };
    // Only once, for what the form was opened with.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function read(next: Brought) {
    const mine = ++run.current;
    const goOn = () => {
      if (run.current !== mine) throw new Error('Stopped');
    };
    Keyboard.dismiss();
    setBrought(next);
    setTyped(wordsOf(next));
    setHasNothing(false);
    setFound(null);
    setBusy(true);
    // Reading keeps the phone busy for a moment. The spinner should be there first.
    await new Promise((resolve) => setTimeout(resolve, 50));
    const result = await findRecipe(next, async (address, language, isThere) => {
      goOn();
      const page = await loadPage(address, language ?? lang, isThere);
      goOn();
      return page;
    });
    if (run.current !== mine) return;
    setBusy(false);

    const isTaken = await onFound(result, false);
    if (run.current !== mine) return;
    // What could not be reached stays for another try. Everything else makes room for the next paste.
    if (!result.problems.includes('offline')) setTyped('');
    if (!isTaken) return;
    setFound(result);
    setShowsText(!isDone(result));
    if (isDone(result)) void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    const counts = result.draft ? [result.draft.title, countsOf(result.draft, t)] : [];
    AccessibilityInfo.announceForAccessibility([...counts, ...explain(result, t)].join('. '));
  }

  function stop() {
    run.current += 1;
    setBusy(false);
  }

  async function paste() {
    const text = await Clipboard.getStringAsync().catch(() => '');
    if (text.trim()) void read({ text });
    else setHasNothing(true);
  }

  async function pick(draft: RecipeDraft) {
    if (!found || draft === found.draft) return;
    const next = choose(found, draft);
    if (await onFound(next, true)) setFound(next);
  }

  function another() {
    setFound(null);
    setTyped('');
  }

  const isRead = found !== null && isDone(found);
  const services = servicesRead();
  const sites = services ? t('import.hint.sites', { services }) : t('import.hint.sites.only');

  return (
    <Card style={{ marginBottom: spacing.lg, backgroundColor: colors.accentSoft }}>
      <Label>{t('import.label')}</Label>

      {isBusy ? (
        <View style={{ gap: spacing.sm }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
            <ActivityIndicator color={colors.accent} />
            <Text style={[type.subheading, { flex: 1 }]}>{t('import.busy')}</Text>
            <Button label={t('import.stop')} variant="ghost" onPress={stop} style={{ paddingHorizontal: spacing.md }} />
          </View>
          <Text style={type.small} numberOfLines={1}>
            {typed.trim()}
          </Text>
        </View>
      ) : null}

      {found ? (
        <Outcome
          found={found}
          twin={twin ?? undefined}
          // What is still in the field needs no second place.
          text={typed ? '' : found.text}
          showsText={showsText}
          onToggleText={() => setShowsText((shown) => !shown)}
          onPick={(draft) => void pick(draft)}
          onOpen={onOpen}
        />
      ) : null}

      {isRead ? (
        <View style={{ gap: spacing.xs, marginTop: spacing.md }}>
          <Button label={saveLabel} onPress={onSave} />
          <Button label={t('import.another')} variant="ghost" onPress={another} />
        </View>
      ) : null}

      {!isBusy && !isRead ? (
        <View style={{ marginTop: found ? spacing.md : 0 }}>
          <Field
            multiline
            placeholder={t('import.placeholder')}
            accessibilityLabel={t('import.label')}
            value={typed}
            onChangeText={(text) => {
              setTyped(text);
              setHasNothing(false);
            }}
            // The return key starts reading. The line breaks of a pasted text stay.
            submitBehavior="blurAndSubmit"
            returnKeyType="go"
            onSubmitEditing={() => typed.trim() && readTyped()}
            autoCapitalize="none"
            autoCorrect={false}
            style={{ minHeight: 50, maxHeight: 132 }}
            containerStyle={{ marginBottom: spacing.sm }}
            right={
              typed ? (
                <Pressable
                  onPress={() => setTyped('')}
                  accessibilityRole="button"
                  accessibilityLabel={t('import.clear')}
                  hitSlop={12}
                  style={{ marginTop: 16 }}
                >
                  <CloseIcon size={18} color={colors.textMuted} />
                </Pressable>
              ) : null
            }
          />
          {typed.trim() ? (
            <Button label={t('import.read')} onPress={readTyped} />
          ) : Clipboard.isPasteButtonAvailable ? (
            // The system's own button: it needs no permission, and says "Paste" in the language of the phone.
            <Clipboard.ClipboardPasteButton
              acceptedContentTypes={['plain-text', 'url']}
              backgroundColor={colors.accent}
              foregroundColor={colors.onAccent}
              cornerStyle="capsule"
              displayMode="iconAndLabel"
              onPress={(data) => {
                if (data.type === 'text' && data.text?.trim()) void read({ text: data.text });
                else setHasNothing(true);
              }}
              style={{ width: '100%', height: 50 }}
            />
          ) : (
            <Button
              label={t('import.paste')}
              icon={<CopyIcon size={18} color={colors.onAccent} />}
              onPress={() => void paste()}
            />
          )}
          {hasNothing ? (
            <Text style={[type.small, { marginTop: spacing.sm, color: colors.danger, fontFamily: fonts.semi }]}>
              {t('import.paste.empty')}
            </Text>
          ) : null}
          {found ? null : (
            <View style={{ gap: spacing.sm, marginTop: spacing.md }}>
              <Text style={type.small}>{t('import.hint', { sites })}</Text>
              {Platform.OS === 'ios' ? <Text style={type.small}>{t('import.hint.share')}</Text> : null}
            </View>
          )}
        </View>
      ) : null}
    </Card>
  );

  function readTyped() {
    // The same thing again, after a failure, still has the title or the page that came along.
    void read(brought && wordsOf(brought) === typed ? brought : { text: typed });
  }
}

/** Read in full: nothing left to add, only to look over. */
const isDone = ({ draft, problems }: Found) => draft !== null && isWhole(draft) && !problems.includes('cut');

/** What was found, what is missing, and where to look for it. */
function Outcome({
  found,
  twin,
  text,
  showsText,
  onToggleText,
  onPick,
  onOpen,
}: {
  found: Found;
  twin: Recipe | undefined;
  text: string;
  showsText: boolean;
  onToggleText: () => void;
  onPick: (draft: RecipeDraft) => void;
  onOpen: (id: string) => void;
}) {
  const t = useT();
  const lang = useLang();
  const { draft, choices, source } = found;

  return (
    <View style={{ gap: spacing.md }}>
      {draft ? (
        <View style={{ flexDirection: 'row', gap: spacing.sm }}>
          <CheckIcon size={22} color={colors.success} strokeWidth={2.6} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={type.subheading}>{draft.title}</Text>
            <Text style={[type.small, { color: colors.text }]}>{countsOf(draft, t)}</Text>
          </View>
        </View>
      ) : null}

      {explain(found, t).map((sentence) => (
        <Text key={sentence} style={[type.small, { color: colors.text }]}>
          {sentence}
        </Text>
      ))}
      {isDone(found) ? <Text style={[type.small, { color: colors.text }]}>{t('import.done')}</Text> : null}

      {choices ? (
        <View style={{ gap: spacing.sm }}>
          <Text style={[type.small, { color: colors.text }]}>{t('import.choose', { count: choices.length })}</Text>
          <ChipRow>
            {choices.map((choice, index) => (
              <Chip
                key={index}
                label={choice.title}
                tone="accent"
                selected={choice === draft}
                onPress={() => onPick(choice)}
              />
            ))}
          </ChipRow>
        </View>
      ) : null}

      {twin ? (
        <View style={{ gap: spacing.sm }}>
          <Text style={[type.small, { color: colors.text, fontFamily: fonts.semi }]}>
            {t('import.have', { title: localise(twin.title, lang) })}
          </Text>
          <Button label={t('import.have.open')} variant="quiet" onPress={() => onOpen(twin.id)} />
        </View>
      ) : null}

      {source && !isDone(found) ? (
        <Button
          label={t(found.platform === 'web' ? 'import.open.page' : 'import.open.post')}
          variant="quiet"
          onPress={() => void Linking.openURL(source).catch(() => undefined)}
        />
      ) : null}

      {text ? (
        <View>
          <Pressable onPress={onToggleText} accessibilityRole="button" accessibilityState={{ expanded: showsText }}>
            <Text style={[type.label, { color: colors.accentText, paddingVertical: spacing.xs }]}>
              {`${showsText ? '−' : '+'}  ${t('import.original')}`}
            </Text>
          </Pressable>
          {showsText ? (
            // A field that cannot be changed: unlike plain text, it scrolls and lets people copy a part of it.
            <Field
              multiline
              editable={false}
              value={text}
              accessibilityLabel={t('import.original')}
              style={{ minHeight: 0, maxHeight: 220, fontSize: 14, lineHeight: 20 }}
              containerStyle={{ marginTop: spacing.xs, marginBottom: 0 }}
            />
          ) : null}
        </View>
      ) : null}
    </View>
  );
}
