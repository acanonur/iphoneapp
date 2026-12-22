/**
 * Reading back one archived conversation.
 *
 * Paged backwards from the newest message, the way a chat app works, so opening
 * a five-year group chat doesn't try to load five years of it. A search result
 * opens it in the middle instead, at the message that was found.
 */

import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import type { ArchiveMessageRow } from '../../../shared/src/chatArchive.js';
import { explain } from '../../src/projects/words.js';
import { projects, useStore } from '../../src/store/useStore.js';
import { Body, Button, Card, IconButton, Muted, Roof, Row } from '../../src/ui/components.js';
import { Findable, FindablePage } from '../../src/ui/Findable.js';
import { BanIcon, PaperclipIcon, TrashIcon } from '../../src/ui/icons.js';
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
            <IconButton
              label="Delete this chat"
              icon={<TrashIcon size={23} color={colors.onRoof} strokeWidth={2.1} />}
              onPress={remove}
            />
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
    <FindablePage>
      <Roof />
      <Body gap={6}>
        {earlier ? (
          <Button
            label={loading ? 'Loading…' : 'Load earlier messages'}
            variant="secondary"
            busy={loading}
            onPress={() => void load({ before: messages[0]?.sentAt })}
          />
        ) : null}

        {loading && messages.length === 0 ? <ActivityIndicator color={colors.accentText} /> : null}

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
                <Text style={[typography.tiny, styles.system]}>{message.body}</Text>
              </View>
            );
          }

          return (
            <View key={message.id}>
              <Findable id={message.id} />
              {showDay ? <DayDivider label={day} /> : null}
              <Card style={{ ...styles.message, ...(message.id === sought?.id ? styles.sought : null) }}>
                <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <Text style={[typography.tiny, styles.author]}>{message.author ?? 'Unknown'}</Text>
                  <Text style={typography.tiny}>{clockTime(message.sentAt)}</Text>
                </Row>
                {message.kind === 'media' ? (
                  <Row gap={6}>
                    <PaperclipIcon size={15} color={colors.textMuted} />
                    <Text style={[typography.body, { flexShrink: 1 }]}>
                      {message.mediaName ?? 'attachment (not exported)'}
                    </Text>
                  </Row>
                ) : message.kind === 'deleted' ? (
                  <Row gap={6}>
                    <BanIcon size={15} color={colors.textMuted} />
                    <Text style={[typography.body, { flexShrink: 1 }]}>deleted message</Text>
                  </Row>
                ) : (
                  <Text style={typography.body}>{message.body}</Text>
                )}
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
              style={{ marginTop: spacing.sm }}
            />
            {problem ? <Muted>{problem}</Muted> : null}
          </>
        ) : null}
      </Body>
    </FindablePage>
  );
}

function DayDivider({ label }: { label: string }) {
  return <Text style={[typography.tiny, styles.day]}>{label}</Text>;
}

const styles = StyleSheet.create({
  day: { textAlign: 'center', paddingTop: 10, paddingBottom: spacing.sm },
  system: { textAlign: 'center', paddingVertical: spacing.xs },
  message: { paddingVertical: 12, paddingHorizontal: 14, gap: 2 },
  // Its words stay where those of the others are.
  sought: { paddingVertical: 10, paddingHorizontal: 12, borderWidth: 2, borderColor: colors.accentText },
  author: { flexShrink: 1, fontFamily: fonts.semi, color: colors.accentText },
});
