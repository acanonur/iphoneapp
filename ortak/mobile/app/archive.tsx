/**
 * The chat archive: imported WhatsApp conversations, kept so the useful bits
 * stop scrolling away.
 *
 * Where it is kept (see shared/src/chatArchive.ts) makes no difference here,
 * except that everybody can see from the first line who else can read it.
 */

import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { ArchiveChat } from '../../shared/src/chatArchive.js';
import type { SearchHit } from '../../shared/src/search.js';
import { count, explain, saidIn } from '../src/projects/words.js';
import { projects, useStore } from '../src/store/useStore.js';
import { Button, Card, Field, Muted, Row } from '../src/ui/components.js';
import { colors, fonts, relativeDay, spacing, typography } from '../src/ui/theme.js';

export default function ArchiveScreen() {
  const project = useStore((s) => s.project);
  const archive = useStore((s) => projects.archive(s.project.id));
  const router = useRouter();

  const [chats, setChats] = useState<ArchiveChat[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<SearchHit[] | null>(null);

  useFocusEffect(
    useCallback(() => {
      let current = true;
      archive
        .chats()
        .then((found) => {
          if (!current) return;
          setChats(found);
          setProblem(null);
        })
        .catch((error: unknown) => {
          if (current) setProblem(explain(error));
        });
      return () => {
        current = false;
      };
    }, [archive]),
  );

  // Looks again after `chats` has changed: one of them may just have been deleted.
  useEffect(() => {
    if (!query.trim() || chats?.length === 0) {
      setHits(null);
      return undefined;
    }
    let current = true;
    const timer = setTimeout(() => {
      archive
        .search(query, 60)
        .then((found) => {
          if (current) setHits(found);
        })
        .catch(() => {
          if (current) setHits([]);
        });
    }, 200);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [query, archive, chats]);

  const open = (name: string, at: { found?: string; at?: number } = {}) =>
    router.push({ pathname: '/chat/[name]', params: { name, project: project.id, ...at } });

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={['left', 'right']}>
      <ScrollView
        contentContainerStyle={{ padding: spacing.lg, paddingBottom: spacing.xxl * 2 }}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
      >
        <Muted style={{ marginBottom: spacing.md }}>
          {archive.place === 'phone'
            ? 'Kept on this phone. Nobody else can read it, whichever project you are in.'
            : `Kept on your server, where everyone in ${project.name} can read it.`}
        </Muted>

        {chats?.length === 0 ? null : (
          <Field
            placeholder="Search every archived message"
            value={query}
            onChangeText={setQuery}
            autoCapitalize="none"
            hint="Works without accents too — “tesisatci” finds “tesisatçı”."
          />
        )}

        {query.trim() && chats?.length !== 0 ? (
          hits === null ? (
            <ActivityIndicator color={colors.accent} />
          ) : (
            <View>
              <Text style={[typography.subheading, { marginBottom: spacing.sm }]}>
                {hits.length === 0 ? 'No matches' : count(hits.length, 'match', 'matches')}
              </Text>
              {hits.map((hit) => (
                <Card
                  // The same words can have been sent to two groups at the same time.
                  key={`${hit.title}-${hit.entityId}`}
                  onPress={() => open(hit.title, { found: hit.entityId, at: hit.sortAt })}
                >
                  <Row style={{ justifyContent: 'space-between' }}>
                    <Text style={[typography.small, { flex: 1 }]} numberOfLines={1}>
                      {saidIn(hit)}
                    </Text>
                    <Text style={typography.tiny}>{relativeDay(hit.sortAt)}</Text>
                  </Row>
                  <Text style={[typography.body, { marginTop: spacing.xs }]} numberOfLines={3}>
                    {hit.snippet.replace(/⟦|⟧/g, '')}
                  </Text>
                </Card>
              ))}
            </View>
          )
        ) : (
          <View>
            <Row style={{ justifyContent: 'space-between', marginBottom: spacing.sm }}>
              <Text style={typography.heading}>Chats</Text>
              <Pressable onPress={() => router.push('/import')} hitSlop={8} accessibilityRole="button">
                <Text style={{ color: colors.accent, fontSize: 13, fontFamily: fonts.headingSemi }}>Import</Text>
              </Pressable>
            </Row>

            {problem ? <Muted>{problem}</Muted> : null}

            {chats === null ? (
              problem ? null : <ActivityIndicator color={colors.accent} />
            ) : chats.length === 0 ? (
              <Card>
                <Text style={[typography.body, { marginBottom: spacing.sm }]}>
                  Nothing archived yet.
                </Text>
                <Muted>
                  {Platform.OS === 'ios'
                    ? 'In WhatsApp, open a chat, tap its name, then Export chat → Without media → Save to Files, and pick it here. '
                    : 'In WhatsApp, open a chat → ⋮ → More → Export chat → Without media, then pick Hane. '}
                  Everything in it becomes searchable and stops disappearing up the scrollback.
                </Muted>
                <Button
                  label="Import a chat"
                  onPress={() => router.push('/import')}
                  style={{ marginTop: spacing.md }}
                />
              </Card>
            ) : (
              chats.map((chat) => (
                <Card key={chat.chatName} onPress={() => open(chat.chatName)}>
                  <Row style={{ justifyContent: 'space-between' }}>
                    <Text style={[typography.subheading, { flex: 1 }]} numberOfLines={1}>
                      {chat.chatName}
                    </Text>
                    {chat.starredCount > 0 ? (
                      <Text style={typography.tiny}>★ {chat.starredCount}</Text>
                    ) : null}
                  </Row>
                  <Muted>
                    {`${chat.messageCount.toLocaleString()} ${chat.messageCount === 1 ? 'message' : 'messages'}`} ·{' '}
                    {relativeDay(chat.firstAt)} – {relativeDay(chat.lastAt)}
                  </Muted>
                </Card>
              ))
            )}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
