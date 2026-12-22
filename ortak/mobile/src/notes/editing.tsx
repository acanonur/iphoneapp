/**
 * Writing in a note that somebody else may have open as well.
 *
 * What happens to the text is in ../../../shared/src/sharedField.ts. Here is
 * when it is saved, and where the cursor goes.
 */

import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState, type ComponentProps } from 'react';
import type { TextInput } from 'react-native';
import { followPlace, mergeText, mergeValue } from '../../../shared/src/mergeText.js';
import { SharedField, endOfTyping } from '../../../shared/src/sharedField.js';
import type { NoteItem } from '../../../shared/src/types.js';
import { projects } from '../store/useStore.js';
import { Field } from '../ui/components.js';

/** Every keystroke would redraw all that is behind this screen. */
const PAUSE_MS = 500;

export interface NoteEditor {
  title: SharedField;
  body: SharedField;
  /** Something was typed into one of them. */
  onTyped: () => void;
}

/** The title and the text of a note while it is open, saved at every pause. */
export function useNoteEditor(projectId: string, note: NoteItem | undefined): NoteEditor {
  const [, redraw] = useReducer((times: number) => times + 1, 0);
  const [{ title, body }] = useState(() => ({
    title: new SharedField(note?.title ?? '', mergeValue<string>),
    body: new SharedField(note?.body ?? '', (base, ours, theirs) =>
      mergeText(base, ours, theirs, (line) => projects.hasWritten(note?.id ?? '', line)),
    ),
  }));
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const hasWritten = useRef(false);
  const id = note?.id;

  const save = useCallback(() => {
    clearTimeout(timer.current);
    const saved = id && (projects.get(projectId)?.entities.notes[id] as unknown as NoteItem | undefined);
    if (!saved) return;
    // Also when they have taken back what they typed: others may have written meanwhile.
    const next = { title: title.settle(saved.title), body: body.settle(saved.body) };
    if (next.title !== saved.title || next.body !== saved.body) {
      hasWritten.current = true;
      projects.edit(projectId, 'notes', [{ id, ...next }]);
    }
    redraw();
  }, [body, id, projectId, title]);

  const onTyped = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = setTimeout(save, PAUSE_MS);
    redraw();
  }, [save]);

  useLayoutEffect(() => {
    if (!note) return;
    const before = [title.shown, body.shown];
    title.arrived(note.title);
    body.arrived(note.body);
    if (title.shown !== before[0] || body.shown !== before[1]) redraw();
  }, [body, note, title]);

  // Going back does not wait for a pause.
  useEffect(
    () => () => {
      save();
      // One that is left empty is not worth finding again. Unless it is somebody
      // else's: they may have just opened it, and be about to write.
      const project = projects.get(projectId);
      const left = id ? project?.entities.notes[id] : undefined;
      if (!project || !left || left.title || left.body) return;
      if (hasWritten.current || left.createdBy === project.user.id) projects.edit(projectId, 'notes', [], [left.id]);
    },
    [id, projectId, save],
  );

  // Nor does somebody else who deletes it meanwhile, or whoever puts the app away.
  useEffect(() => {
    if (!id) return undefined;
    const open = { id, save };
    projects.openNotes.add(open);
    return () => void projects.openNotes.delete(open);
  }, [id, save]);

  return { title, body, onTyped };
}

/** The input for a `SharedField`. The cursor stays in its line when somebody else's words come in. */
export function SharedInput({
  field,
  onTyped,
  ...props
}: { field: SharedField; onTyped: () => void } & Omit<ComponentProps<typeof Field>, 'value' | 'onChangeText'>) {
  const input = useRef<TextInput>(null);
  /** What is in the field by now, and where the cursor is in it. It begins at the end. */
  const inside = useRef({ text: field.shown, start: field.shown.length, end: field.shown.length });

  // The input itself has taken over the text by the time this runs, and has put
  // the cursor as far from the end as it was before.
  useLayoutEffect(() => {
    const { text, start, end } = inside.current;
    const { shown } = field;
    if (text === shown) return;
    const isWriting = input.current?.isFocused() ?? false;
    const follow = (place: number): number =>
      isWriting ? followPlace(text, shown, place) : Math.max(0, shown.length - (text.length - place));
    inside.current = { text: shown, start: follow(start), end: follow(end) };
    if (isWriting) input.current?.setSelection?.(inside.current.start, inside.current.end);
  });

  return (
    <Field
      {...props}
      ref={input}
      value={field.shown}
      onChangeText={(text) => {
        // The field only says where the cursor is after saying what was typed.
        const place = endOfTyping(inside.current.text, text);
        inside.current = { text, start: place, end: place };
        field.typed(text);
        onTyped();
      }}
      onSelectionChange={({ nativeEvent: { selection } }) => {
        inside.current = { ...inside.current, start: selection.start, end: selection.end };
      }}
    />
  );
}
