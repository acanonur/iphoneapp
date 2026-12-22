/**
 * Reading back one archived conversation.
 *
 * Paged backwards from the newest message, the way a chat app works, so opening
 * a five-year group chat doesn't try to load five years of it. A search result
 * opens it in the middle instead, at the message that was found.
 */

import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, Text, View } from 'react-native';
import { useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import type { ArchiveMessageRow } from '../../../shared/src/chatArchive.js';
import { explain } from '../../src/projects/words.js';
import { projects, useStore } from '../../src/store/useStore.js';
import { Button, Card, Muted, Row } from '../../src/ui/components.js';
import { Findable, FindablePage } from '../../src/ui/Findable.js';
import { TrashIcon } from '../../src/ui/icons.js';
import { clockTime, colors, fonts, relativeDay, spacing, typography } from '../../src/ui/theme.js';

const PAGE_SIZE = 80;

export default function ChatScreen() {
  // expo-router has already percent-decoded the segment. Decoding it a second
  // time throws URIError on any name containing a literal '%' — and mangles a
  // name that legitimately contains something like '%20'.
  const { name, project, found, at } = useLocalSearchParams<{
    name: string;
    project?: string;
    found?: string;
    at?: string;
  }>();
  const chatName = typeof name === 'string' ? name : '';
  const [sought] = useState(() => (found ? { id: found, at: Number(at) } : null));
  const navigation = useNavigation();
  const router = useRouter();
  const archive = useStore((s) => projects.archive(project ?? s.project.id));

  const [messages, setMessages] = useState<ArchiveMessageRow[]>([]);
  const [earlier, setEarlier] = useState(false);
  const [later, setLater] = useState(false);
  const [loading, setLoading] = useState(true);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    const remove = () =>
      Alert.alert(`Delete ${chatName}?`, 'It goes from this phone for good. WhatsApp keeps its own copy.', [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            await archive.remove?.(chatName);
            // Unless something has been shared since, and is on top of this.
            if (navigation.isFocused()) router.back();
          },
        },
      ]);

    navigation.setOptions({
      title: chatName || 'Chat',
      headerRight: archive.remove
        ? () => (
            <Pressable
              onPress={remove}
              hitSlop={12}
              accessibilityRole="button"
              accessibilityLabel="Delete this chat"
            >
              <TrashIcon size={20} color={colors.textMuted} />
            </Pressable>
          )
        : undefined,
    });
  }, [navigation, router, archive, chatName]);

  const load = useCallback(
    async (where: { before?: number; after?: number } = {}) => {
      if (!chatName) return;
      const page = (window: typeof where) => archive.messages({ chat: chatName, limit: PAGE_SIZE, ...window });
      setLoading(true);
      try {
        if (where.after !== undefined) {
          const next = await page(where);
          setMessages((current) => [...current, ...next.messages]);
          setLater(next.hasMore);
        } else if (where.before !== undefined) {
          const previous = await page(where);
          setMessages((current) => [...previous.messages, ...current]);
          setEarlier(previous.hasMore);
        } else {
          const first = await page(sought ? { before: sought.at + 1 } : {});
          const next = sought ? await page({ after: sought.at }) : { messages: [], hasMore: false };
          setMessages([...first.messages, ...next.messages]);
          setEarlier(first.hasMore);
          setLater(next.hasMore);
        }
        setProblem(null);
      } catch (error) {
        // Whatever is already on screen stays there.
        setProblem(explain(error));
      } finally {
        setLoading(false);
      }
    },
    [chatName, archive, sought],
  );

  useEffect(() => {
    void load();
  }, [load]);

  let lastDay = '';

  return (
    <FindablePage
      style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{ padding: spacing.lg, paddingBottom: spacing.xxl }}
    >
      {earlier ? (
        <Button
          label={loading ? 'Loading…' : 'Load earlier messages'}
          variant="secondary"
          busy={loading}
          onPress={() => void load({ before: messages[0]?.sentAt })}
          style={{ marginBottom: spacing.md }}
        />
      ) : null}

      {loading && messages.length === 0 ? <ActivityIndicator color={colors.accent} /> : null}

      {problem ? <Muted>{problem}</Muted> : null}
      {!loading && !problem && messages.length === 0 ? <Muted>Nothing here.</Muted> : null}

      {messages.map((message) => {
        const day = relativeDay(message.sentAt);
        const showDay = day !== lastDay;
        lastDay = day;

        if (message.kind === 'system') {
          return (
            <View key={message.id}>
              <Findable id={message.id} />
              {showDay ? <DayDivider label={day} /> : null}
              <Text style={[typography.tiny, { textAlign: 'center', marginVertical: spacing.xs }]}>
                {message.body}
              </Text>
            </View>
          );
        }

        return (
          <View key={message.id}>
            <Findable id={message.id} />
            {showDay ? <DayDivider label={day} /> : null}
            <Card
              style={{
                marginBottom: spacing.xs,
                ...(message.id === sought?.id ? { borderColor: colors.accent } : null),
              }}
            >
              <Row style={{ justifyContent: 'space-between' }}>
                <Text style={[typography.tiny, { color: colors.accent, fontFamily: fonts.headingSemi }]}>
                  {message.author ?? 'Unknown'}
                </Text>
                <Text style={typography.tiny}>{clockTime(message.sentAt)}</Text>
              </Row>
              <Text style={typography.body}>
                {message.kind === 'media'
                  ? `📎 ${message.mediaName ?? 'attachment (not exported)'}`
                  : message.kind === 'deleted'
                    ? '🚫 deleted message'
                    : message.body}
              </Text>
            </Card>
          </View>
        );
      })}

      {later ? (
        <>
          <Button
            label={loading ? 'Loading…' : 'Load later messages'}
            variant="secondary"
            busy={loading}
            onPress={() => void load({ after: messages[messages.length - 1]?.sentAt })}
            style={{ marginTop: spacing.md }}
          />
          {problem ? <Muted style={{ marginTop: spacing.sm }}>{problem}</Muted> : null}
        </>
      ) : null}
    </FindablePage>
  );
}

function DayDivider({ label }: { label: string }) {
  return (
    <Text
      style={[
        typography.tiny,
        { textAlign: 'center', marginTop: spacing.md, marginBottom: spacing.sm, color: colors.textMuted },
      ]}
    >
      {label}
    </Text>
  );
}
