/**
 * A single note, and the ways to get a copy of it into Apple Notes.
 */

import { useEffect, useMemo, useState } from 'react';
import { Alert, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { isShared } from '../../../shared/src/projects.js';
import { memberName, projects, usePlans, useRecords, useStore } from '../../src/store/useStore.js';
import { copyNote, noteTextUrl, openNotesApp, shareNote } from '../../src/notes/appleNotes.js';
import { SharedInput, useNoteEditor } from '../../src/notes/editing.js';
import { askToDelete } from '../../src/util/askToDelete.js';
import { newId } from '../../src/util/id.js';
import { TEXT_LIMITS } from '../../../shared/src/limits.js';
import { parseTags, buildBacklinkIndex } from '../../../shared/src/tags.js';
import type { NoteItem } from '../../../shared/src/types.js';
import { Button, Card, Tag, Muted, Row } from '../../src/ui/components.js';
import {
  clockTime,
  colors,
  fonts,
  relativeDay,
  relativeDayInText,
  spacing,
  typography,
} from '../../src/ui/theme.js';

export default function NoteScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <OpenNote key={id} id={id} />;
}

function OpenNote({ id }: { id: string }) {
  const navigation = useNavigation();
  const router = useRouter();
  const store = useStore();
  const projectId = store.project.id;

  const note = store.entities.notes[id] as unknown as NoteItem | undefined;

  const editor = useNoteEditor(projectId, note);
  const title = editor.title.shown;
  const body = editor.body.shown;
  const [exporting, setExporting] = useState(false);
  const [linking, setLinking] = useState(false);

  const allNotes = useRecords<NoteItem>('notes');
  const events = usePlans();

  /** Tags written in the text itself, Bear-style. */
  const tags = useMemo(() => parseTags(`${title}\n${body}`), [title, body]);

  /**
   * Craft-style backlinks. Computed over every note rather than stored, so a
   * link starts working the moment the note it points at is created — and
   * stops if that note is renamed, which is the honest behaviour.
   */
  const links = useMemo(() => {
    const index = buildBacklinkIndex(
      allNotes.map((n) => ({ id: n.id, title: n.title, body: n.body })),
    );
    const byId = new Map(allNotes.map((n) => [n.id, n]));
    return {
      incoming: (index.incoming[id] ?? []).map((n) => byId.get(n)).filter(Boolean) as NoteItem[],
      outgoing: (index.outgoing[id] ?? []).map((n) => byId.get(n)).filter(Boolean) as NoteItem[],
      unresolved: index.unresolved[id] ?? [],
    };
  }, [allNotes, id]);

  const linkedEvent = note?.linkedEventId
    ? events.find((e) => e.id === note.linkedEventId)
    : undefined;

  /** Events worth offering to attach a note to: what comes next, then what was on in the last week. */
  const linkableEvents = useMemo(() => {
    const now = Date.now();
    const ahead = events.filter((e) => e.endsAt >= now).sort((a, b) => a.startsAt - b.startsAt);
    const over = events
      .filter((e) => e.endsAt < now && e.endsAt >= now - 7 * 24 * 3600_000)
      .sort((a, b) => b.startsAt - a.startsAt);
    return [...ahead, ...over].slice(0, 12);
  }, [events]);

  useEffect(() => {
    navigation.setOptions({ title: title.trim() || 'Note' });
  }, [navigation, title]);

  if (!note || note.deleted) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, padding: spacing.lg }}>
        <Muted>This note has been deleted.</Muted>
      </View>
    );
  }

  async function exportToNotes() {
    setExporting(true);
    const outcome = await shareNote({ id: note!.id, title, body });
    setExporting(false);

    if (outcome === 'shared') {
      // Nothing but this: the note may have changed, or gone, in the meantime.
      if (projects.get(projectId)?.entities.notes[note!.id]) {
        projects.edit(projectId, 'notes', [{ id: note!.id, exportedAt: Date.now() }]);
      }
    } else if (outcome === 'failed') {
      Alert.alert('Could not open the share sheet', 'Try copying the note instead.');
    }
  }

  async function copy() {
    if (await copyNote({ id: note!.id, title, body })) {
      const opened = await openNotesApp();
      Alert.alert(
        'Copied',
        opened
          ? 'The note is on your clipboard — paste it into Notes.'
          : 'The note is on your clipboard.',
      );
    }
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView
        contentContainerStyle={{ padding: spacing.lg, paddingBottom: spacing.xxl * 2 }}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
      >
        <SharedInput
          field={editor.title}
          onTyped={editor.onTyped}
          placeholder="Title"
          maxLength={TEXT_LIMITS.notes.title}
          style={{ fontSize: 18, fontFamily: fonts.headingSemi }}
        />
        <SharedInput
          field={editor.body}
          onTyped={editor.onTyped}
          placeholder="Write anything. #home/repairs files it, [[another note]] links it."
          maxLength={TEXT_LIMITS.notes.body}
          multiline
          style={{ minHeight: 220 }}
        />

        <Row style={{ marginBottom: spacing.md }}>
          <Tag
            label={note.pinned ? '📌 Pinned' : 'Pin'}
            selected={note.pinned}
            onPress={() => store.upsert('notes', { id: note.id, pinned: !note.pinned })}
          />
        </Row>

        {tags.length > 0 ? (
          <Row style={{ flexWrap: 'wrap', marginBottom: spacing.md }} gap={spacing.xs}>
            {tags.map((tag) => (
              <Tag key={tag.path} label={`#${tag.path}`} selected />
            ))}
          </Row>
        ) : null}

        <Muted>
          Last edited {relativeDayInText(note.updatedAt)}, {clockTime(note.updatedAt)}
          {store.alone ? '' : ` · started by ${memberName(store, note.createdBy) || 'someone who left'}`}
        </Muted>

        {/* ---- Linked calendar entry (Agenda's idea) ---- */}
        <Card style={{ marginTop: spacing.lg }}>
          <Text style={[typography.subheading, { marginBottom: spacing.sm }]}>Attached to</Text>

          {linkedEvent ? (
            <Row style={{ justifyContent: 'space-between' }}>
              <View style={{ flex: 1 }}>
                <Text style={typography.body}>{linkedEvent.title}</Text>
                <Muted>
                  {relativeDay(linkedEvent.startsAt)}
                  {linkedEvent.allDay ? '' : ` · ${clockTime(linkedEvent.startsAt)}`}
                </Muted>
              </View>
              <Pressable
                onPress={() => store.upsert('notes', { id: note.id, linkedEventId: null })}
                hitSlop={8}
                accessibilityRole="button"
              >
                <Text style={{ color: colors.textFaint, fontSize: 12 }}>Detach</Text>
              </Pressable>
            </Row>
          ) : linking ? (
            <View style={{ gap: spacing.xs }}>
              {linkableEvents.length === 0 ? (
                <Muted>Nothing in the calendar to attach this to yet.</Muted>
              ) : (
                linkableEvents.map((event) => (
                  <Pressable
                    key={event.id}
                    onPress={() => {
                      store.upsert('notes', { id: note.id, linkedEventId: event.id });
                      setLinking(false);
                    }}
                    accessibilityRole="button"
                    style={{
                      padding: spacing.md,
                      borderRadius: 12,
                      borderWidth: 1,
                      borderColor: colors.divider,
                    }}
                  >
                    <Text style={typography.body}>{event.title}</Text>
                    <Text style={typography.tiny}>{relativeDay(event.startsAt)}</Text>
                  </Pressable>
                ))
              )}
              <Button label="Cancel" variant="ghost" onPress={() => setLinking(false)} />
            </View>
          ) : (
            <>
              <Muted>
                Attach this note to a plan and you will find it there in the calendar: what to
                prepare before, and what was decided after.
              </Muted>
              <Button
                label="Attach to a plan"
                variant="secondary"
                onPress={() => setLinking(true)}
                style={{ marginTop: spacing.sm }}
              />
            </>
          )}
        </Card>

        {/* ---- Backlinks ---- */}
        {links.incoming.length > 0 || links.outgoing.length > 0 || links.unresolved.length > 0 ? (
          <Card>
            <Text style={[typography.subheading, { marginBottom: spacing.sm }]}>Links</Text>

            {links.outgoing.length > 0 ? (
              <View style={{ marginBottom: spacing.sm }}>
                <Text style={typography.tiny}>Points at</Text>
                {links.outgoing.map((target) => (
                  <Pressable
                    key={target.id}
                    onPress={() => router.push(`/note/${target.id}`)}
                    hitSlop={4}
                    accessibilityRole="link"
                  >
                    <Text style={{ color: colors.accent, fontSize: 14, paddingVertical: 2 }}>
                      → {target.title || 'Untitled'}
                    </Text>
                  </Pressable>
                ))}
              </View>
            ) : null}

            {links.incoming.length > 0 ? (
              <View style={{ marginBottom: spacing.sm }}>
                <Text style={typography.tiny}>Linked from</Text>
                {links.incoming.map((source) => (
                  <Pressable
                    key={source.id}
                    onPress={() => router.push(`/note/${source.id}`)}
                    hitSlop={4}
                    accessibilityRole="link"
                  >
                    <Text style={{ color: colors.accent, fontSize: 14, paddingVertical: 2 }}>
                      ← {source.title || 'Untitled'}
                    </Text>
                  </Pressable>
                ))}
              </View>
            ) : null}

            {links.unresolved.length > 0 ? (
              <View>
                <Text style={typography.tiny}>Not written yet</Text>
                {links.unresolved.map((target) => (
                  <Pressable
                    key={target}
                    hitSlop={4}
                    accessibilityRole="button"
                    onPress={() => {
                      // Create the missing note with that exact title, so the
                      // link resolves the moment you come back.
                      const newNoteId = newId('note');
                      store.upsert('notes', {
                        id: newNoteId,
                        title: target,
                        body: '',
                        tags: [],
                        pinned: false,
                        exportedAt: null,
                        linkedEventId: null,
                      });
                      router.push(`/note/${newNoteId}`);
                    }}
                  >
                    <Text style={{ color: colors.accent, fontSize: 14, paddingVertical: 2 }}>
                      + {target}
                    </Text>
                  </Pressable>
                ))}
              </View>
            ) : null}
          </Card>
        ) : null}

        <Card style={{ marginTop: spacing.lg }}>
          <Text style={[typography.subheading, { marginBottom: spacing.sm }]}>
            {Platform.OS === 'ios' ? 'Send to Apple Notes' : 'Send a copy'}
          </Text>
          <Muted>
            {Platform.OS === 'ios'
              ? 'iOS doesn’t let any app write into Apple Notes directly — that’s an Apple restriction, not something Hane can work around. These get a copy across in a couple of taps.'
              : 'To another notes app, or to somebody who is not in Hane.'}
          </Muted>

          <Button
            label="Export…"
            onPress={() => void exportToNotes()}
            busy={exporting}
            style={{ marginTop: spacing.md }}
          />
          <Button label="Copy to clipboard" variant="secondary" onPress={() => void copy()} style={{ marginTop: spacing.sm }} />

          {/* Only a server of one's own hands out notes as plain text. */}
          {isShared(store.project) && projects.archive(projectId).place === 'server' ? (
            <View style={{ marginTop: spacing.md }}>
              <Text style={typography.tiny} selectable>
                For a Shortcut or the Mac script: {noteTextUrl(store.project.share.serverUrl, note.id)}
              </Text>
            </View>
          ) : null}
        </Card>

        <Button
          label="Delete note"
          variant="ghost"
          style={{ marginTop: spacing.lg }}
          onPress={() =>
            askToDelete('Delete this note?', title || 'Untitled', () => {
              store.remove('notes', note.id);
              // Unless something has been shared since, and is on top of this.
              if (navigation.isFocused()) navigation.goBack();
            })
          }
        />
      </ScrollView>
    </View>
  );
}
