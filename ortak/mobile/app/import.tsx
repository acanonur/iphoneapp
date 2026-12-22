/**
 * Importing a WhatsApp chat export.
 *
 * WhatsApp offers no API for reading personal chats — the Business API only
 * covers messages sent to a business number, and anything that drives WhatsApp
 * Web breaks their Terms of Service and risks the number being banned. The
 * export built into the app is the supported route, so that is the one this
 * screen walks through.
 *
 * The file is previewed before anything is written, because the one genuinely
 * ambiguous thing in the format is whether dates are day-first or month-first,
 * and getting that wrong would silently mis-date years of messages.
 */

import { useCallback, useEffect, useState } from 'react';
import { Alert, Platform, ScrollView, Text, View } from 'react-native';
import { useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { NotAChatError, type ImportPreview } from '../../shared/src/chatArchive.js';
import { ApiError } from '../../shared/src/client.js';
import { TEXT_LIMITS } from '../../shared/src/limits.js';
import { count, explain } from '../src/projects/words.js';
import { projects, useStore } from '../src/store/useStore.js';
import { Button, Card, Field, Tag, Muted, Row } from '../src/ui/components.js';
import { colors, relativeDay, shortDateTime, spacing, typography } from '../src/ui/theme.js';

export default function ImportScreen() {
  const archive = useStore((s) => projects.archive(s.project.id));
  const projectName = useStore((s) => s.project.name);
  const router = useRouter();
  const navigation = useNavigation();
  // Set when a chat export was shared into Hane rather than picked by hand.
  const { fileUri, fileName } = useLocalSearchParams<{ fileUri?: string; fileName?: string }>();

  const [file, setFile] = useState<{ name: string; content: string } | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [chatName, setChatName] = useState('');
  const [dateOrder, setDateOrder] = useState<'dmy' | 'mdy' | null>(null);
  const [busy, setBusy] = useState(false);

  /** Read a file and show the preview — shared by the picker and the share sheet. */
  const loadFile = useCallback(
    async (uri: string, name: string) => {
      setBusy(true);
      try {
        const content = await new File(uri).text();
        setFile({ name, content });

        const result = await archive.preview({ content, filename: name });
        setPreview(result);
        setChatName(result.chatName);
        setDateOrder(result.dateOrder === 'ymd' ? null : result.dateOrder);
      } catch (error) {
        if (error instanceof NotAChatError) {
          Alert.alert('Not a chat export', error.message);
        } else if (error instanceof ApiError) {
          Alert.alert('Could not check the file', explain(error));
        } else {
          Alert.alert('Could not read that file', 'Make sure it is the .txt from “Export chat”.');
        }
        setFile(null);
        setPreview(null);
      } finally {
        setBusy(false);
      }
    },
    [archive],
  );

  // Opened by sharing an export into Hane: skip straight to the preview.
  useEffect(() => {
    if (!fileUri) return;
    void loadFile(fileUri, fileName || 'WhatsApp Chat.txt');
  }, [fileUri, fileName, loadFile]);

  /** The first messages below then show what that would make of the dates. */
  async function readDatesAs(order: 'dmy' | 'mdy') {
    if (!file) return;
    setDateOrder(order);
    try {
      const { firstAt, lastAt, sample } = await archive.preview({
        content: file.content,
        filename: file.name,
        dateOrder: order,
      });
      setPreview((shown) => shown && { ...shown, firstAt, lastAt, sample });
    } catch (error) {
      Alert.alert('Could not check the file', explain(error));
    }
  }

  async function pickFile() {
    const result = await DocumentPicker.getDocumentAsync({
      type: ['text/plain', 'application/zip', '*/*'],
      copyToCacheDirectory: true,
    });
    if (result.canceled || !result.assets?.[0]) return;

    const asset = result.assets[0];
    if (asset.name.toLowerCase().endsWith('.zip')) {
      Alert.alert(
        'That is a zip',
        Platform.OS === 'ios'
          ? 'In the Files app, tap it once to unpack it. Then pick the _chat.txt that is inside.'
          : 'In WhatsApp choose “Without media” when exporting, which gives a plain .txt file.',
      );
      return;
    }

    await loadFile(asset.uri, asset.name);
  }

  async function confirmImport() {
    if (!file || !preview) return;
    setBusy(true);
    try {
      const result = await archive.import({
        content: file.content,
        filename: file.name,
        chatName: chatName.trim() || preview.chatName,
        dateOrder: dateOrder ?? preview.dateOrder,
      });

      Alert.alert(
        'Imported',
        `${result.addedCount.toLocaleString()} new message${result.addedCount === 1 ? '' : 's'} archived from ${result.chatName}.` +
          (result.duplicateCount > 0
            ? `\n\n${result.duplicateCount.toLocaleString()} ${result.duplicateCount === 1 ? 'was' : 'were'} here already.`
            : ''),
        [
          {
            text: 'Done',
            onPress: () => {
              // Unless something has been shared since, and is on top of this.
              if (navigation.isFocused()) router.back();
            },
          },
        ],
      );
    } catch (error) {
      // Trying again never adds anything twice.
      Alert.alert('Not everything was imported', explain(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{ padding: spacing.lg, paddingBottom: spacing.xxl * 2 }}
      automaticallyAdjustKeyboardInsets
    >
      <Card>
        <Text style={[typography.subheading, { marginBottom: spacing.sm }]}>How to get the file</Text>
        <Text style={typography.small}>
          1. Open the chat in WhatsApp{'\n'}
          2. Tap the contact or group name{'\n'}
          3. Scroll down to <Text style={{ color: colors.text }}>Export chat</Text>{'\n'}
          4. Choose <Text style={{ color: colors.text }}>Without media</Text>{'\n'}
          5.{' '}
          {Platform.OS === 'ios'
            ? 'Choose Save to Files. In Files, tap the zip to unpack it, then pick the _chat.txt inside it below'
            : 'Share it into Hane, or save it and pick it below'}
        </Text>
      </Card>

      <Button
        label={file ? 'Choose a different file' : 'Choose export file'}
        onPress={() => void pickFile()}
        busy={busy && !preview}
        style={{ marginTop: spacing.md }}
      />

      {preview ? (
        <View style={{ marginTop: spacing.lg }}>
          {/* What an iPhone exports is always called “_chat.txt”. */}
          <Field
            label="What this chat is called"
            hint="Importing it again later under the same name adds only what is new."
            value={chatName}
            onChangeText={setChatName}
            maxLength={TEXT_LIMITS.archiveMessages.chatName}
          />

          <Card>
            <Text style={typography.body}>{count(preview.messageCount, 'message')}</Text>
            <Muted>
              {preview.firstAt ? relativeDay(preview.firstAt) : '?'} –{' '}
              {preview.lastAt ? relativeDay(preview.lastAt) : '?'}
            </Muted>
            <Muted>{preview.participants.join(', ')}</Muted>
          </Card>

          {preview.dateOrderAmbiguous ? (
            <Card style={{ borderColor: colors.accent }}>
              <Text style={[typography.body, { marginBottom: spacing.sm }]}>
                Which way round are the dates?
              </Text>
              <Muted>
                Every date in this export works either way, so it can’t be worked out from the file.
                Check the first message below against what you remember.
              </Muted>
              <Row style={{ marginTop: spacing.md, flexWrap: 'wrap' }}>
                <Tag
                  label="Day first (05.08 = 5 Aug)"
                  selected={dateOrder === 'dmy'}
                  onPress={() => void readDatesAs('dmy')}
                />
                <Tag
                  label="Month first (05/08 = 8 May)"
                  selected={dateOrder === 'mdy'}
                  onPress={() => void readDatesAs('mdy')}
                />
              </Row>
            </Card>
          ) : null}

          {preview.warnings.length > 0 ? (
            <Card>
              {preview.warnings.map((warning) => (
                <Muted key={warning}>{warning}</Muted>
              ))}
            </Card>
          ) : null}

          <Text style={[typography.subheading, { marginTop: spacing.md, marginBottom: spacing.sm }]}>
            First few messages
          </Text>
          {preview.sample.map((message, index) => (
            <Card key={index}>
              <Row style={{ justifyContent: 'space-between' }}>
                <Text style={typography.small}>{message.author ?? 'WhatsApp'}</Text>
                <Text style={typography.tiny}>
                  {shortDateTime(message.sentAt)}
                </Text>
              </Row>
              <Text style={typography.body} numberOfLines={3}>
                {message.body}
              </Text>
            </Card>
          ))}

          <Button
            label={`Import ${count(preview.messageCount, 'message')}`}
            onPress={() => void confirmImport()}
            busy={busy}
            style={{ marginTop: spacing.md }}
          />
          <Muted>
            {archive.place === 'phone'
              ? 'It is kept on this phone, where nobody else can read it.'
              : `It is kept on your server, where everyone in ${projectName} can read it.`}
          </Muted>
        </View>
      ) : null}
    </ScrollView>
  );
}
