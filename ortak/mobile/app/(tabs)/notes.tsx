/**
 * Notes and the saved-links shelf.
 *
 * The roof has the box that filters the notes, next to the button for a new
 * one, or the box for a link. Nested tags are a row of chips. A note is a row:
 * its title, two lines of what is in it, then when it was changed and its tag.
 * The chat archive opens from the icon in the title bar.
 */

import { useMemo, useState } from 'react';
import { Alert, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { TabScreen } from '../../src/projects/ProjectPill.js';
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
  Body,
  Button,
  Field,
  IconButton,
  Muted,
  Roof,
  Row,
  Rows,
  Seg,
  Tag,
  TextTabs,
  pressedStyle,
  rowStyle,
  useRoomFor,
} from '../../src/ui/components.js';
import { Findable, FindablePage } from '../../src/ui/Findable.js';
import { ArchiveIcon, PinIcon, PlusIcon } from '../../src/ui/icons.js';
import { colors, fonts, radius, relativeDay, spacing, typography } from '../../src/ui/theme.js';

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
    <TabScreen
      title="Notes"
      action={
        <IconButton
          label="Chat archive"
          icon={<ArchiveIcon size={23} color={colors.onRoof} strokeWidth={2.1} />}
          onPress={() => router.push('/archive')}
        />
      }
    >
      <FindablePage>
        <Roof continues>
          <Seg options={HALVES} value={half} onChange={(value) => router.setParams({ half: value })} />
        </Roof>
        {half === 'notes' ? <NoteList /> : <LinkList />}
      </FindablePage>
    </TabScreen>
  );
}

function NoteList() {
  const store = useStore();
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [chosenTag, setTagFilter] = useState<string | null>(null);
  const titleOfNote = useRoomFor(140);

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
    <>
      <Roof>
        <Row gap={10} style={{ alignItems: 'stretch' }}>
          <Field
            placeholder="Filter notes"
            value={query}
            onChangeText={setQuery}
            containerStyle={{ flex: 1 }}
          />
          <IconButton
            label="New note"
            icon={<PlusIcon size={24} color={colors.onAccentSoft} />}
            onPress={create}
            style={styles.newNote}
          />
        </Row>
      </Roof>

      <Body gap={spacing.lg}>
        {chips.length > 0 ? (
          <TextTabs
            tabs={chips.map(({ path, label, count }) => ({ value: path, label, count }))}
            value={tagFilter}
            onChange={(path) => setTagFilter(tagFilter === path ? null : path)}
            still
          />
        ) : null}

        {visible.length === 0 ? (
          <Muted>
            {query
              ? 'Nothing matches.'
              : tagFilter
                ? `Nothing tagged #${tagFilter}.`
                : `No notes yet. Tap ＋ to write one${
                    store.alone ? '' : ', which all of you can edit'
                  }. Use #home/repairs to file it and [[another note]] to link.`}
          </Muted>
        ) : (
          <Rows>
            {visible.map((note) => {
              const tags = tagsByNote.get(note.id) ?? [];
              return (
                <Pressable
                  key={note.id}
                  onPress={() => router.push(`/note/${note.id}`)}
                  accessibilityRole="button"
                  style={({ pressed }) => [styles.note, pressed && pressedStyle]}
                >
                  <Row style={{ flexWrap: 'wrap' }}>
                    <Row style={titleOfNote}>
                      {note.pinned ? <PinIcon size={17} color={colors.accentText} /> : null}
                      <Text style={[typography.subheading, { flexShrink: 1 }]} numberOfLines={2}>
                        {note.title || 'Untitled'}
                      </Text>
                    </Row>
                    {note.exportedAt ? <Tag label="exported" /> : null}
                  </Row>

                  {note.body ? (
                    <Text style={[typography.small, { color: colors.text }]} numberOfLines={2}>
                      {plainText(note.body)}
                    </Text>
                  ) : null}

                  <View style={styles.noteMeta}>
                    <Text style={typography.tiny}>
                      {[relativeDay(note.updatedAt), !store.alone && memberName(store, note.createdBy)]
                        .filter(Boolean)
                        .join(' · ')}
                    </Text>
                    {tags.length > 0 ? (
                      <Text style={[typography.tiny, styles.noteTag]} numberOfLines={1}>
                        #{tags[tags.length - 1]}
                      </Text>
                    ) : null}
                  </View>
                </Pressable>
              );
            })}
          </Rows>
        )}
      </Body>
    </>
  );
}

function LinkList() {
  const projectId = useStore((s) => s.project.id);
  const remove = useStore((s) => s.remove);
  const saved = useRecords<LinkItem>('links');
  const [url, setUrl] = useState('');
  const [looking, setLooking] = useState(false);
  const words = useRoomFor(180);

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
    <>
      <Roof>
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
        />
      </Roof>

      <Body>
        {links.length === 0 ? (
          <Muted>Nothing saved yet. What you save here can be found again with the search on Today.</Muted>
        ) : (
          <Rows>
            {links.map((link) => (
              <View key={link.id} style={styles.link}>
                <Findable id={link.id} />
                <View style={[words, { gap: 4 }]}>
                  <Pressable
                    onPress={() => void Linking.openURL(link.url).catch(() => undefined)}
                    accessibilityRole="link"
                    hitSlop={{ top: 12, bottom: 10 }}
                    style={({ pressed }) => pressed && pressedStyle}
                  >
                    <Text style={[typography.subheading, { color: colors.accentText }]} numberOfLines={3}>
                      {link.title || link.url}
                    </Text>
                  </Pressable>
                  {link.description ? (
                    <Text style={[typography.small, { color: colors.text }]} numberOfLines={3}>
                      {link.description}
                    </Text>
                  ) : null}
                  <Text style={typography.tiny} numberOfLines={1}>
                    {link.siteName || link.url}
                  </Text>
                </View>
                <Button
                  label="Remove"
                  variant="ghost"
                  danger
                  small
                  onPress={() =>
                    askToDelete('Remove this link?', link.title || link.url, () => remove('links', link.id), 'Remove')
                  }
                />
              </View>
            ))}
          </Rows>
        )}
      </Body>
    </>
  );
}

const styles = StyleSheet.create({
  // As high as the field next to it, which grows with its text.
  newNote: {
    width: 54,
    height: 'auto',
    minHeight: 54,
    borderRadius: radius.lg,
    borderCurve: 'continuous',
    backgroundColor: colors.roofButton,
  },
  note: { paddingVertical: 14, gap: 4 },
  noteMeta: { flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.sm },
  noteTag: { fontFamily: fonts.semi, color: colors.accentText, flexShrink: 1 },
  link: { ...rowStyle, flexWrap: 'wrap', paddingVertical: 14, rowGap: 4 },
});
