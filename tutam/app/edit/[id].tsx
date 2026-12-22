/**
 * The editor for a new or existing recipe.
 *
 * A new one can come from a link, a text, or the share menu: the card at the
 * top reads it, and the form below takes it over for the cook to check. What
 * the fields hold and how they become a recipe is in `logic/recipeForm.ts`.
 */

import { useRef, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Switch, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { sourceOf, type Found } from '../../src/import/findRecipe';
import { BLANK, formOf, recipeFrom, refill, unfilled, type RecipeForm } from '../../src/logic/recipeForm';
import { DRINK_CATEGORIES, FOOD_CATEGORIES } from '../../src/model/types';
import type { Kind } from '../../src/model/types';
import { useInbox } from '../../src/share/inbox';
import { newId, useLang, useStore, useT } from '../../src/store/useStore';
import { ImportCard } from '../../src/ui/ImportCard';
import { Button, Chip, EmptyState, Field, Header, IconButton, Label, Screen, Seg } from '../../src/ui/components';
import { CloseIcon } from '../../src/ui/icons';
import { colors, fonts, spacing, type } from '../../src/ui/theme';

export default function EditScreen() {
  const { id, shared } = useLocalSearchParams<{ id: string; shared?: string }>();
  const [saved, setSaved] = useState('');
  // Another shared recipe is another form.
  return <Editor key={shared ?? id} id={id ?? 'new'} shared={shared} saved={saved} onSaved={setSaved} />;
}

function Editor({
  id,
  shared,
  saved,
  onSaved,
}: {
  id: string;
  /** The recipe from the share menu that this form is for. */
  shared: string | undefined;
  /** The name of the one saved just before it. */
  saved: string;
  onSaved: (title: string) => void;
}) {
  const router = useRouter();
  const t = useT();
  const lang = useLang();
  const isNew = id === 'new';
  const existing = useStore((s) => (isNew ? undefined : s.recipes[id]));
  const saveRecipe = useStore((s) => s.saveRecipe);
  const inbox = useInbox((s) => s.items);
  const keepShared = useInbox((s) => s.keep);
  const removeShared = useInbox((s) => s.remove);
  const waiting = inbox.filter((item) => item.id !== shared);

  // Seeded once: later store changes must not wipe what is being typed.
  const [start] = useState(() => inbox.find((item) => item.id === shared));
  const [form, setForm] = useState<RecipeForm>(() => {
    if (existing) return formOf(existing, lang);
    // The link of a shared recipe is there from the start: reading it can fail, or be stopped.
    return start?.form ?? { ...BLANK, source: (start && sourceOf(start)) ?? '' };
  });
  /** Changed by hand, so that a shared recipe is put off as it is now, and not to be read anew. */
  const isTouched = useRef(start?.form !== undefined);
  const set = (change: Partial<RecipeForm>) => {
    isTouched.current = true;
    setForm((now) => ({ ...now, ...change }));
  };

  const opened = useRef(form);
  const filling = useRef(start?.form ? unfilled(form, BLANK) : unfilled(form));
  // Reading takes seconds, and the cook may go on typing meanwhile.
  const latest = useRef(form);
  latest.current = form;

  if (!isNew && !existing) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
        <View style={{ padding: spacing.lg, flexDirection: 'row' }}>
          <IconButton label={t('common.cancel')} onPress={leave}>
            <CloseIcon />
          </IconButton>
        </View>
        <EmptyState title={t('recipe.notFound')} body="" />
      </SafeAreaView>
    );
  }

  function take(found: Found, isChoice: boolean): Promise<boolean> {
    const postLine = (url: string) => t('import.post', { url });
    const { next, losesTyped } = refill(filling.current, latest.current, found, isChoice, postLine);
    const put = () => {
      if (isChoice) isTouched.current = true;
      filling.current = next;
      setForm(next.after.form);
      return true;
    };
    if (!losesTyped) return Promise.resolve(put());
    return new Promise((resolve) => {
      Alert.alert(t('import.replace.title'), t('import.replace.body'), [
        { text: t('import.replace.no'), style: 'cancel', onPress: () => resolve(false) },
        { text: t('import.replace.yes'), style: 'destructive', onPress: () => resolve(put()) },
      ]);
    });
  }

  function changeKind(kind: Kind) {
    if (kind === form.kind) return;
    // A food category means nothing on a drink, so the category follows the kind.
    set({ kind, category: kind === 'food' ? 'main' : 'cocktail' });
  }

  function leave() {
    if (router.canGoBack()) router.back();
    else router.replace('/');
  }

  function openShared(item: string) {
    router.setParams({ shared: item });
  }

  function save() {
    if (!form.title.trim()) {
      Alert.alert(t('edit.needsName'));
      return;
    }
    const recipe = recipeFrom(form, existing?.id ?? newId('recipe'), existing, lang);
    saveRecipe(recipe);
    if (shared) removeShared(shared);
    const [next] = waiting;
    if (shared && next) {
      onSaved(form.title.trim());
      openShared(next.id);
    } else if (existing) {
      // Back to the page the editor was opened from, not to a second one on top of it.
      router.dismissTo(`/recipe/${recipe.id}`);
    } else {
      router.replace(`/recipe/${recipe.id}`);
    }
  }

  function close() {
    if (shared && start) {
      Alert.alert(t('edit.shared.title'), undefined, [
        { text: t('edit.discard.keep'), style: 'cancel' },
        {
          text: t('edit.shared.later'),
          onPress: () => {
            if (isTouched.current) keepShared(shared, latest.current);
            leave();
          },
        },
        {
          text: t('edit.shared.delete'),
          style: 'destructive',
          onPress: () => {
            removeShared(shared);
            leave();
          },
        },
      ]);
      return;
    }
    if (JSON.stringify(form) === JSON.stringify(opened.current)) {
      leave();
      return;
    }
    Alert.alert(t('edit.discard.title'), undefined, [
      { text: t('edit.discard.keep'), style: 'cancel' },
      { text: t('edit.discard.discard'), style: 'destructive', onPress: leave },
    ]);
  }

  const categories = form.kind === 'food' ? FOOD_CATEGORIES : DRINK_CATEGORIES;
  const saveLabel = t(shared && waiting.length > 0 ? 'edit.saveNext' : 'edit.save');
  const [firstWaiting] = waiting;

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen>
        <Header
          title={t(isNew ? 'edit.new' : 'edit.title')}
          right={
            <IconButton label={t('common.cancel')} onPress={close}>
              <CloseIcon />
            </IconButton>
          }
        />

        {saved ? (
          <Text style={[type.small, { color: colors.success, fontFamily: fonts.semi, marginBottom: spacing.md }]}>
            {t('edit.saved', { title: saved })}
          </Text>
        ) : null}
        {isNew && firstWaiting ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.md }}>
            <Text style={[type.small, { flex: 1 }]}>
              {waiting.length === 1 ? t('edit.waiting.one') : t('edit.waiting.many', { count: waiting.length })}
            </Text>
            {/* Only where opening it cannot take anything away. */}
            {!shared && form === opened.current ? (
              <Button
                label={t('home.shared.open')}
                variant="quiet"
                onPress={() => openShared(firstWaiting.id)}
                style={{ minHeight: 40, paddingHorizontal: spacing.lg }}
              />
            ) : null}
          </View>
        ) : null}

        {isNew ? (
          <ImportCard
            start={start}
            isFilled={start?.form !== undefined}
            onFound={take}
            saveLabel={saveLabel}
            onSave={save}
            onOpen={(recipe) => router.push(`/recipe/${recipe}`)}
          />
        ) : null}

        <Field
          label={t('edit.name')}
          placeholder={t('edit.name.placeholder')}
          value={form.title}
          onChangeText={(title) => set({ title })}
        />
        <Field
          label={t('edit.summary')}
          placeholder={t('edit.summary.placeholder')}
          value={form.summary}
          onChangeText={(summary) => set({ summary })}
        />

        <Label>{t('edit.kind')}</Label>
        <View style={{ marginBottom: spacing.md }}>
          <Seg<Kind>
            stretch
            options={[
              { value: 'food', label: t('home.kind.food') },
              { value: 'drink', label: t('home.kind.drink') },
            ]}
            value={form.kind}
            onChange={changeKind}
          />
        </View>

        <Label>{t('edit.category')}</Label>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginBottom: spacing.md }}>
          {categories.map((category) => (
            <Chip
              key={category}
              label={t(`category.${category}`)}
              selected={category === form.category}
              tone="accent"
              onPress={() => set({ category })}
            />
          ))}
        </View>

        <View style={{ marginBottom: spacing.md }}>
          <View style={{ flexDirection: 'row', gap: spacing.md, alignItems: 'flex-end' }}>
            <Field
              label={t('edit.servings')}
              value={form.servings}
              onChangeText={(servings) => set({ servings, servingsGuessed: false })}
              keyboardType="number-pad"
              containerStyle={{ flex: 1, marginBottom: 0 }}
            />
            <Field
              label={t('edit.prep')}
              value={form.prep}
              onChangeText={(prep) => set({ prep })}
              keyboardType="number-pad"
              containerStyle={{ flex: 1, marginBottom: 0 }}
            />
            <Field
              label={t('edit.cook')}
              value={form.cook}
              onChangeText={(cook) => set({ cook })}
              keyboardType="number-pad"
              containerStyle={{ flex: 1, marginBottom: 0 }}
            />
          </View>
          {form.servingsGuessed ? (
            <Text style={[type.small, { marginTop: 6, color: colors.text, fontFamily: fonts.semi }]}>
              {t('edit.servings.guess')}
            </Text>
          ) : null}
        </View>

        <Label>{t('edit.difficulty')}</Label>
        <View style={{ marginBottom: spacing.md }}>
          <Seg<RecipeForm['difficulty']>
            stretch
            options={[
              { value: '1', label: t('recipe.difficulty.1') },
              { value: '2', label: t('recipe.difficulty.2') },
              { value: '3', label: t('recipe.difficulty.3') },
            ]}
            value={form.difficulty}
            onChange={(difficulty) => set({ difficulty })}
          />
        </View>

        {form.kind === 'drink' ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: spacing.md }}>
            <Text style={[type.body, { flex: 1 }]}>{t('edit.alcoholic')}</Text>
            <Switch
              value={form.alcoholic}
              onValueChange={(alcoholic) => set({ alcoholic, alcoholGuessed: false })}
              trackColor={{ true: colors.accent, false: colors.divider }}
            />
          </View>
        ) : null}

        <Field
          multiline
          label={t('edit.ingredients')}
          placeholder={t('edit.ingredients.placeholder')}
          hint={t('edit.ingredients.hint')}
          value={form.ingredients}
          onChangeText={(ingredients) => set({ ingredients })}
          autoCapitalize="none"
        />
        <Field
          multiline
          label={t('edit.steps')}
          placeholder={t('edit.steps.placeholder')}
          hint={t('edit.steps.hint')}
          value={form.steps}
          onChangeText={(steps) => set({ steps })}
        />
        <Field
          multiline
          label={t('edit.notes')}
          placeholder={t('edit.notes.placeholder')}
          value={form.notes}
          onChangeText={(notes) => set({ notes })}
        />
        <Field
          label={t('edit.source')}
          placeholder={t('edit.source.placeholder')}
          value={form.source}
          onChangeText={(source) => set({ source })}
          autoCapitalize="none"
          autoCorrect={false}
        />

        <Button label={saveLabel} onPress={save} style={{ marginTop: spacing.md }} />
      </Screen>
    </KeyboardAvoidingView>
  );
}
