/**
 * The landing pad for anything shared into Hane from another app — a WhatsApp
 * message someone forwarded, a link, an address.
 *
 * Reached from the share sheet on both platforms, from an `ortak://save?text=…`
 * deep link (what the iOS Shortcut recipe uses), or by opening it and pasting.
 * A shared chat export skips this screen and goes straight to the importer.
 */

import { useEffect, useState } from 'react';
import { Alert, Platform, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import { explain } from '../src/projects/words.js';
import { newTodo } from '../src/store/create.js';
import { saveLink } from '../src/store/links.js';
import { projects, useStore } from '../src/store/useStore.js';
import { newId } from '../src/util/id.js';
import { chatExportFile, classifyShare, extractUrl, useSharedPayload } from '../src/share/incoming.js';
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

export default function CaptureScreen() {
  const all = useStore((s) => s.projects);
  const router = useRouter();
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
        const url = extractUrl(body) ?? body;
        // Kept already; only the title is still being looked up.
        void saveLink(projectId, url, { title: name || null, note: body === url ? null : body });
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

      case 'task':
        return projects.edit(projectId, 'tasks', [
          name ? { ...newTodo(name), notes: body } : newTodo(body.slice(0, 120)),
        ]);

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
            name: line.slice(0, 200),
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
    Alert.alert('Saved', whoSeesIt(), [{ text: 'Done', onPress: () => router.back() }]);
  }

  function whoSeesIt(): string {
    const project = projects.get(projectId);
    const onlyHere = destination === 'archive' && projects.archive(projectId).place === 'phone';
    if (!project || onlyHere || project.members.length < 2) return 'It is on this phone.';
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
      />

      <Field
        label="Content"
        placeholder="Paste or type anything"
        value={text}
        onChangeText={setText}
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
