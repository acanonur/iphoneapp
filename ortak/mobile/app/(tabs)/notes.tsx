/**
 * Notes and the saved-links shelf.
 *
 * The filter row pairs a full-width input with a 44px primary icon button, and
 * nested tags are chips. Notes are rows: a bold title, two lines of preview,
 * then the meta line with the tag path in accent. The chat archive opens from
 * the icon in the header.
 */

import { useMemo, useState } from 'react';
import { Alert, Linking, Pressable, ScrollView, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { TabHeader } from '../../src/projects/ProjectPill.js';
import { saveLink } from '../../src/store/links.js';
import { memberName, useRecords, useStore } from '../../src/store/useStore.js';
import { askToDelete } from '../../src/util/askToDelete.js';
import { newId } from '../../src/util/id.js';
import { TEXT_LIMITS } from '../../../shared/src/limits.js';
import { addressIn } from '../../../shared/src/linkMetadata.js';
import { plainSearchText } from '../../../shared/src/search.js';
import { buildTagTree, expandedTags, plainText } from '../../../shared/src/tags.js';
import type { LinkItem, NoteItem } from '../../../shared/src/types.js';
import {
  Button,
  Field,
  Row,
  Seg,
  Tag,
} from '../../src/ui/components.js';
import { Findable, FindablePage } from '../../src/ui/Findable.js';
import { ArchiveIcon, PinIcon, PlusIcon } from '../../src/ui/icons.js';
import { colors, fonts, relativeDay, rules, spacing, typography } from '../../src/ui/theme.js';

const HALVES = [
  { value: 'notes' as const, label: 'Notes' },
  { value: 'links' as const, label: 'Links' },
];

export default function NotesScreen() {
  // In the address, so that a search result can open on the right one.
  const params = useLocalSearchParams<{ half?: string }>();
  const half = params.half === 'links' ? 'links' : 'notes';
  const router = useRouter();

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={['top', 'left', 'right']}>
      <TabHeader
        title="Notes"
        action={
          <Pressable
            onPress={() => router.push('/archive')}
            accessibilityRole="button"
            accessibilityLabel="Chat archive"
            hitSlop={10}
          >
            <ArchiveIcon size={22} color={colors.textMuted} />
          </Pressable>
        }
      />
      <FindablePage
        contentContainerStyle={{ padding: spacing.lg, paddingBottom: spacing.xxl }}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
      >
        <Seg options={HALVES} value={half} onChange={(value) => router.setParams({ half: value })} />
        {half === 'notes' ? <NoteList /> : <LinkList />}
      </FindablePage>
    </SafeAreaView>
  );
}

function NoteList() {
  const store = useStore();
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [chosenTag, setTagFilter] = useState<string | null>(null);

  const notes = useRecords<NoteItem>('notes');

  /** Every note's tags, expanded so a note under #home/repairs also counts as #home. */
  const tagsByNote = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const note of notes) {
      map.set(note.id, expandedTags(`${note.title}\n${note.body}`));
    }
    return map;
  }, [notes]);

  const tagTree = useMemo(() => buildTagTree([...tagsByNote.values()]), [tagsByNote]);

  /** One chip per top-level tag plus its immediate children — deeper is noise in a row. */
  const chips = tagTree.flatMap((node) => [
    { path: node.path, label: `#${node.name}`, count: node.totalCount },
    ...node.children.map((child) => ({
      path: child.path,
      label: `#${node.name}/${child.name}`,
      count: child.totalCount,
    })),
  ]);
  // The next project may not have the one that was chosen in the last.
  const tagFilter = chips.some(({ path }) => path === chosenTag) ? chosenTag : null;

  const visible = useMemo(() => {
    const needle = plainSearchText(query.trim());
    return notes
      .filter((n) => {
        if (tagFilter && !(tagsByNote.get(n.id) ?? []).includes(tagFilter)) return false;
        return !needle || plainSearchText(`${n.title}\n${n.body}`).includes(needle);
      })
      .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt);
  }, [notes, query, tagFilter, tagsByNote]);

  function create() {
    const id = newId('note');
    store.upsert('notes', {
      id,
      title: '',
      body: '',
      tags: [],
      pinned: false,
      exportedAt: null,
      linkedEventId: null,
    });
    router.push(`/note/${id}`);
  }

  return (
    <View>
      <Row style={{ marginTop: spacing.lg, alignItems: 'stretch' }} gap={spacing.sm}>
        <View style={{ flex: 1 }}>
          <Field
            placeholder="Filter notes"
            value={query}
            onChangeText={setQuery}
            containerStyle={{ marginBottom: 0 }}
          />
        </View>
        <Pressable
          onPress={create}
          accessibilityRole="button"
          accessibilityLabel="New note"
          style={({ pressed }) => [
            {
              width: 48,
              height: 48,
              borderRadius: 24,
              backgroundColor: colors.accent,
              alignItems: 'center',
              justifyContent: 'center',
              opacity: pressed ? 0.85 : 1,
            },
          ]}
        >
          <PlusIcon size={18} color={colors.bg} />
        </Pressable>
      </Row>

      {chips.length > 0 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={{ marginTop: spacing.md }}
          contentContainerStyle={{ gap: 6 }}
        >
          {chips.map((chip) => (
            <Tag
              key={chip.path}
              label={`${chip.label} ${chip.count}`}
              selected={tagFilter === chip.path}
              onPress={() => setTagFilter(tagFilter === chip.path ? null : chip.path)}
            />
          ))}
        </ScrollView>
      ) : null}

      {visible.length === 0 ? (
        <Text style={[typography.small, { marginTop: spacing.xl }]}>
          {tagFilter
            ? `Nothing tagged #${tagFilter}.`
            : query
              ? 'Nothing matches.'
              : `No notes yet. Tap ＋ to write one${
                  store.alone ? '' : ', which all of you can edit'
                }. Use #home/repairs to file it and [[another note]] to link.`}
        </Text>
      ) : (
        <View
          style={{
            marginTop: spacing.md,
            borderTopWidth: rules.section,
            borderTopColor: colors.divider,
          }}
        >
          {visible.map((note) => {
            const tags = tagsByNote.get(note.id) ?? [];
            return (
              <Pressable
                key={note.id}
                onPress={() => router.push(`/note/${note.id}`)}
                accessibilityRole="button"
                style={styles.noteRow}
              >
                <Row gap={spacing.sm}>
                  {note.pinned ? <PinIcon size={14} color={colors.accent} /> : null}
                  <Text style={[styles.noteTitle, { flex: 1 }]} numberOfLines={1}>
                    {note.title || 'Untitled'}
                  </Text>
                  {note.exportedAt ? <Tag label="exported" variant="outline" /> : null}
                </Row>

                {note.body ? (
                  <Text style={[typography.small, { color: colors.neutral800 }]} numberOfLines={2}>
                    {plainText(note.body)}
                  </Text>
                ) : null}

                <Row gap={spacing.sm}>
                  <Text style={typography.tiny}>
                    {[relativeDay(note.updatedAt), !store.alone && memberName(store, note.createdBy)]
                      .filter(Boolean)
                      .join(' · ')}
                  </Text>
                  {tags.length > 0 ? (
                    <Text style={[typography.tiny, { color: colors.accent700 }]} numberOfLines={1}>
                      #{tags[tags.length - 1]}
                    </Text>
                  ) : null}
                </Row>
              </Pressable>
            );
          })}
        </View>
      )}
    </View>
  );
}

function LinkList() {
  const projectId = useStore((s) => s.project.id);
  const remove = useStore((s) => s.remove);
  const saved = useRecords<LinkItem>('links');
  const [url, setUrl] = useState('');
  const [looking, setLooking] = useState(false);

  const links = saved.filter((l) => !l.archived).sort((a, b) => b.updatedAt - a.updatedAt);

  async function save() {
    if (!url.trim()) return;
    const address = addressIn(url);
    if (!address) return Alert.alert('That is not a web address', 'One looks like example.com/recipe.');
    setUrl('');
    setLooking(true);
    await saveLink(projectId, address);
    setLooking(false);
  }

  return (
    <View>
      <Field
        label="Paste a link"
        placeholder="https://"
        value={url}
        onChangeText={setUrl}
        onSubmitEditing={() => void save()}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        returnKeyType="done"
        maxLength={TEXT_LIMITS.links.url}
        hint={looking ? 'Fetching the title…' : undefined}
        containerStyle={{ marginTop: spacing.lg, marginBottom: 0 }}
      />

      {links.length === 0 ? (
        <Text style={[typography.small, { marginTop: spacing.xl }]}>
          Nothing saved yet. What you save here can be found again with the search on Today.
        </Text>
      ) : (
        <View
          style={{
            marginTop: spacing.lg,
            borderTopWidth: rules.section,
            borderTopColor: colors.divider,
          }}
        >
          {links.map((link) => (
            <View key={link.id} style={styles.noteRow}>
              <Findable id={link.id} />
              <Pressable
                onPress={() => void Linking.openURL(link.url).catch(() => undefined)}
                accessibilityRole="link"
              >
                <Text style={styles.noteTitle} numberOfLines={2}>
                  {link.title || link.url}
                </Text>
              </Pressable>
              {link.description ? (
                <Text style={[typography.small, { color: colors.neutral800 }]} numberOfLines={2}>
                  {link.description}
                </Text>
              ) : null}
              <Row style={{ justifyContent: 'space-between' }}>
                <Text style={[typography.tiny, { flex: 1 }]} numberOfLines={1}>
                  {link.siteName || link.url}
                </Text>
                <Button
                  label="Remove"
                  variant="ghost"
                  onPress={() =>
                    askToDelete('Remove this link?', link.title || link.url, () => remove('links', link.id), 'Remove')
                  }
                  style={{ minHeight: 28 }}
                />
              </Row>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

const styles = {
  noteRow: {
    paddingVertical: spacing.md,
    gap: 4,
    borderBottomWidth: rules.row,
    borderBottomColor: colors.dividerSoft,
  },
  noteTitle: {
    fontFamily: fonts.heading,
    fontSize: 16,
    lineHeight: 20,
    color: colors.text,
  },
};
