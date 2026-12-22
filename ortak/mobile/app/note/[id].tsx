/**
 * A single note, and the ways to get a copy of it into Apple Notes.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { isShared } from '../../../shared/src/projects.js';
import { memberName, projects, usePlans, useRecords, useStore } from '../../src/store/useStore.js';
import { copyNote, noteTextUrl, openNotesApp, shareNote } from '../../src/notes/appleNotes.js';
import { newId } from '../../src/util/id.js';
import { TEXT_LIMITS } from '../../../shared/src/limits.js';
import { parseTags, buildBacklinkIndex } from '../../../shared/src/tags.js';
import type { NoteItem } from '../../../shared/src/types.js';
import { Button, Card, Tag, Field, Muted, Row } from '../../src/ui/components.js';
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
  const navigation = useNavigation();
  const router = useRouter();
  const store = useStore();
  const projectId = store.project.id;

  const note = id ? (store.entities.notes[id] as unknown as NoteItem | undefined) : undefined;

  const [title, setTitle] = useState(note?.title ?? '');
  const [body, setBody] = useState(note?.body ?? '');
  const [exporting, setExporting] = useState(false);
  const [linking, setLinking] = useState(false);

  /**
   * The text the editor and the store last agreed on.
   *
   * The two `useState` calls above only run on the first render, which used to
   * lose data twice over. Opening this screen before the note had synced seeded
   * the editor with empty strings, and the moment the note arrived the debounce
   * effect below saw a difference and pushed those empty strings over it. And
   * while the screen sat open, an edit arriving from another phone was pushed
   * straight back out, reverting it.
   *
   * Holding the agreed text separately tells the two cases apart: an incoming
   * change is adopted when the user has not typed since, and the user's own
   * edits win when they have.
   */
  const agreed = useRef<{ title: string; body: string } | null>(null);

  useEffect(() => {
    if (!note) return;
    const base = agreed.current;

    if (base === null) {
      agreed.current = { title: note.title, body: note.body };
      setTitle(note.title);
      setBody(note.body);
      return;
    }

    if (note.title === base.title && note.body === base.body) return;

    const untouched = title === base.title && body === base.body;
    agreed.current = { title: note.title, body: note.body };
    if (untouched) {
      setTitle(note.title);
      setBody(note.body);
    }
  }, [note, title, body]);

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
      incoming: (index.incoming[id ?? ''] ?? []).map((n) => byId.get(n)).filter(Boolean) as NoteItem[],
      outgoing: (index.outgoing[id ?? ''] ?? []).map((n) => byId.get(n)).filter(Boolean) as NoteItem[],
      unresolved: index.unresolved[id ?? ''] ?? [],
    };
  }, [allNotes, id]);

  const linkedEvent = note?.linkedEventId
    ? events.find((e) => e.id === note.linkedEventId)
    : undefined;

  /** Events worth offering to attach a note to — around now, soonest first. */
  const linkableEvents = useMemo(
    () =>
      events
        .filter((e) => e.endsAt >= Date.now() - 7 * 24 * 3600_000)
        .sort((a, b) => a.startsAt - b.startsAt)
        .slice(0, 12),
    [events],
  );

  useEffect(() => {
    navigation.setOptions({ title: title.trim() || 'Note' });
  }, [navigation, title]);

  /**
   * Save what is typed at the next pause.
   *
   * Every keystroke would redraw all that is behind this screen. Going back
   * does not wait for a pause, though, so leaving saves whatever is left.
   */
  const unsaved = useRef<(() => void) | null>(null);
  const wrote = useRef(false);

  useEffect(() => {
    if (!note || (title === note.title && body === note.body)) {
      unsaved.current = null;
      return undefined;
    }
    const save = () => {
      unsaved.current = null;
      // Deleted from under us, it is not coming back because of a last word.
      if (projects.get(projectId)?.entities.notes[note.id]) {
        projects.edit(projectId, 'notes', [{ id: note.id, title, body }]);
        wrote.current = true;
      }
    };
    unsaved.current = save;
    const timer = setTimeout(save, 500);
    return () => clearTimeout(timer);
  }, [title, body, note, projectId]);

  useEffect(
    () => () => {
      unsaved.current?.();
      // One that is left empty is not worth finding again. Unless it is somebody
      // else's: they may have just opened it, and be about to write.
      const project = projects.get(projectId);
      const left = id ? project?.entities.notes[id] : undefined;
      if (!project || !left || left.title || left.body) return;
      if (wrote.current || left.createdBy === project.user.id) {
        projects.edit(projectId, 'notes', [], [left.id]);
      }
    },
    [id, projectId],
  );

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
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: colors.bg }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        contentContainerStyle={{ padding: spacing.lg, paddingBottom: spacing.xxl * 2 }}
        keyboardShouldPersistTaps="handled"
      >
        <Field
          placeholder="Title"
          value={title}
          onChangeText={setTitle}
          maxLength={TEXT_LIMITS.notes.title}
          style={{ fontSize: 18, fontFamily: fonts.headingSemi }}
        />
        <Field
          placeholder="Write anything. #home/repairs files it, [[another note]] links it."
          value={body}
          onChangeText={setBody}
          maxLength={TEXT_LIMITS.notes.body}
          multiline
          style={{ minHeight: 220 }}
        />

        <Row style={{ marginBottom: spacing.md }}>
          <Tag
            label={note.pinned ? '📌 Pinned' : 'Pin'}
            selected={note.pinned}
            onPress={() => store.upsert('notes', { ...note, id: note.id, pinned: !note.pinned })}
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
                onPress={() => store.upsert('notes', { ...note, id: note.id, linkedEventId: null })}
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
                      store.upsert('notes', { ...note, id: note.id, linkedEventId: event.id });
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
            Alert.alert('Delete this note?', title || 'Untitled', [
              { text: 'Cancel', style: 'cancel' },
              {
                text: 'Delete',
                style: 'destructive',
                onPress: () => {
                  store.remove('notes', note.id);
                  // Unless something has been shared since, and is on top of this.
                  if (navigation.isFocused()) navigation.goBack();
                },
              },
            ])
          }
        />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
