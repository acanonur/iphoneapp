/**
 * The landing pad for anything shared into Hane from another app — a WhatsApp
 * message someone forwarded, a link, an address.
 *
 * Reached from the share sheet on Android, from an `ortak://save?text=…` link
 * (what the Shortcut recipe for the iPhone uses), or by opening it and pasting.
 * A shared chat export skips this screen and goes straight to the importer.
 */

import { useEffect, useState } from 'react';
import { Alert, Platform, Text, View } from 'react-native';
import { useNavigation, useRouter } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import { TEXT_LIMITS, cutTo } from '../../shared/src/limits.js';
import { addressIn, extractUrl } from '../../shared/src/linkMetadata.js';
import { pendingCount } from '../../shared/src/projects.js';
import { explain } from '../src/projects/words.js';
import { newTodo } from '../src/store/create.js';
import { saveLink } from '../src/store/links.js';
import { projects, useStore } from '../src/store/useStore.js';
import { newId } from '../src/util/id.js';
import { chatExportFile, classifyShare, useSharedPayload } from '../src/share/incoming.js';
import { Button, Card, Tag, Field, Muted, Row, Screen } from '../src/ui/components.js';
import { spacing, typography } from '../src/ui/theme.js';

type Destination = 'note' | 'link' | 'task' | 'shopping' | 'archive';

const DESTINATIONS: { value: Destination; label: string }[] = [
  { value: 'note', label: '📝 Note' },
  { value: 'link', label: '🔗 Link' },
  { value: 'task', label: '✅ To-do' },
  { value: 'shopping', label: '🛒 Shopping' },
  { value: 'archive', label: '💬 Keep message' },
];

/** As much of a text as makes a readable to-do. */
const TODO_TITLE_MAX = 120;
/** How long to wait for word that the others have it. */
const SEND_WAIT_MS = 2_500;

export default function CaptureScreen() {
  const all = useStore((s) => s.projects);
  const router = useRouter();
  const navigation = useNavigation();
  const { payload, clear } = useSharedPayload();

  const [projectId, setProjectId] = useState(() => projects.active.id);
  const [text, setText] = useState('');
  const [title, setTitle] = useState('');
  const [destination, setDestination] = useState<Destination>('note');
  const [busy, setBusy] = useState(false);

  // Prefill from whatever was shared in.
  useEffect(() => {
    if (!payload) return;

    // A shared WhatsApp export is a whole conversation, not a note — hand it
    // straight to the importer, which knows how to preview and parse it.
    const exportFile = chatExportFile(payload);
    if (exportFile) {
      clear();
      router.replace({
        pathname: '/import',
        params: { fileUri: exportFile.path, fileName: exportFile.fileName },
      });
      return;
    }

    const body = [payload.text, payload.url].filter(Boolean).join('\n');
    setText(body);
    const guess = classifyShare(payload);
    setDestination(guess === 'chat-import' ? 'note' : guess);
    clear();
  }, [payload, clear, router]);

  async function paste() {
    const clipboard = await Clipboard.getStringAsync();
    if (clipboard) {
      setText(clipboard);
      setDestination(extractUrl(clipboard) && clipboard.length < 400 ? 'link' : 'note');
    }
  }

  async function put(body: string, name: string): Promise<void> {
    switch (destination) {
      case 'link': {
        const url = addressIn(body);
        if (!url) throw new Error('There is no web address in it. Choose something else to save it as.');
        const note = url.endsWith(body) ? null : cutTo(body, TEXT_LIMITS.links.note);
        // Kept already; only the title is still being looked up.
        void saveLink(projectId, url, { title: name || null, note });
        return;
      }

      case 'note':
        return projects.edit(projectId, 'notes', [
          {
            id: newId('note'),
            title: name || body.split('\n')[0]!.slice(0, 60),
            body,
            tags: ['shared'],
            pinned: false,
            exportedAt: null,
            linkedEventId: null,
          },
        ]);

      case 'task': {
        const line = body.split('\n')[0]!.trimEnd();
        const short = cutTo(line, TODO_TITLE_MAX);
        const todo = newTodo(name || (short === line ? line : `${short.trimEnd()}…`));
        // The title may already say it all.
        return projects.edit(projectId, 'tasks', [{ ...todo, notes: todo.title === body ? null : body }]);
      }

      case 'shopping': {
        const lines = body
          .split('\n')
          .map((line) => line.trim())
          .filter(Boolean);
        return projects.edit(
          projectId,
          'shoppingItems',
          lines.map((line, index) => ({
            id: newId('shop'),
            name: cutTo(line, TEXT_LIMITS.shoppingItems.name),
            quantity: null,
            category: null,
            store: null,
            checked: false,
            checkedBy: null,
            checkedAt: null,
            priceCents: null,
            note: null,
            position: Date.now() + index,
            runId: null,
          })),
        );
      }

      // Next to the imported chats, so that one search covers both.
      case 'archive':
        return projects.archive(projectId).keep({ body, chatName: name || undefined });
    }
  }

  async function save() {
    const body = text.trim();
    if (!body) return;
    setBusy(true);
    try {
      await put(body, title.trim());
    } catch (error) {
      setBusy(false);
      Alert.alert('Could not save it', explain(error));
      return;
    }
    Alert.alert('Saved', await whoSeesIt(), [
      {
        text: 'Done',
        onPress: () => {
          // Unless this was swiped away while it waited.
          if (navigation.isFocused()) router.back();
        },
      },
    ]);
  }

  /** It is with the others once it has been sent, and not before. */
  async function whoSeesIt(): Promise<string> {
    const project = projects.get(projectId);
    const place = destination === 'archive' ? projects.archive(projectId).place : null;
    if (!project || place === 'phone' || project.members.length < 2) return 'It is on this phone.';

    if (place !== 'server') {
      const { refused } = project.share ?? {};
      await Promise.race([
        projects.sync(projectId),
        new Promise((resolve) => setTimeout(resolve, SEND_WAIT_MS)),
      ]);
      const { online, problem, shutOut } = projects.link(projectId);
      if (shutOut) return `It is only on this phone. You are not in ${project.name} any more.`;
      if (!online) {
        return `No connection right now. The others in ${project.name} will see it as soon as there is one.`;
      }
      const now = projects.get(projectId)!;
      if (now.share?.refused !== refused) {
        return `It is only on this phone. Today in ${project.name} says why the others will not see it.`;
      }
      if (problem || pendingCount(now) > 0) {
        return `It is on this phone. The others in ${project.name} will see it once it has been sent.`;
      }
    }
    return `Everyone in ${project.name} can see it now.`;
  }

  return (
    <Screen scroll>
      <Text style={[typography.heading, { marginBottom: spacing.sm }]}>Save this</Text>

      {all.length > 1 ? (
        <Row style={{ flexWrap: 'wrap', marginBottom: spacing.md }} gap={spacing.xs}>
          {all.map(({ id, name }) => (
            <Tag key={id} label={name} selected={projectId === id} onPress={() => setProjectId(id)} />
          ))}
        </Row>
      ) : null}

      <Row style={{ flexWrap: 'wrap', marginBottom: spacing.md }} gap={spacing.xs}>
        {DESTINATIONS.map(({ value, label }) => (
          <Tag key={value} label={label} selected={destination === value} onPress={() => setDestination(value)} />
        ))}
      </Row>

      <Field
        label={destination === 'archive' ? 'Which chat was it from?' : 'Title (optional)'}
        placeholder={destination === 'archive' ? 'Neighbours' : 'Give it a name'}
        value={title}
        onChangeText={setTitle}
        maxLength={destination === 'archive' ? TEXT_LIMITS.archiveMessages.chatName : TEXT_LIMITS.notes.title}
      />

      <Field
        label="Content"
        placeholder="Paste or type anything"
        value={text}
        onChangeText={setText}
        maxLength={TEXT_LIMITS.notes.body}
        multiline
        style={{ minHeight: 160 }}
      />

      <Row>
        <View style={{ flex: 1 }}>
          <Button label="Paste from clipboard" variant="secondary" onPress={() => void paste()} />
        </View>
      </Row>

      <Button
        label="Save"
        onPress={() => void save()}
        busy={busy}
        disabled={!text.trim()}
        style={{ marginTop: spacing.md }}
      />

      {destination === 'shopping' ? (
        <Muted>Each line becomes its own item on the shopping list.</Muted>
      ) : destination === 'archive' ? (
        <Muted>
          Kept with your imported chats and searchable alongside them — handy for the one message
          worth remembering out of a whole group.
        </Muted>
      ) : null}

      {/* The iPhone build has no share extension yet (see app.base.json). */}
      {Platform.OS === 'android' ? (
        <Card style={{ marginTop: spacing.lg }}>
          <Text style={[typography.small, { marginBottom: spacing.xs }]}>Getting here faster</Text>
          <Muted>
            Share into Hane from any app — long-press a WhatsApp message, tap Share, pick Hane. Sharing
            a whole exported chat opens the importer instead.
          </Muted>
        </Card>
      ) : null}
    </Screen>
  );
}
