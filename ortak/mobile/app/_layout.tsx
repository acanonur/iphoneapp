import { useEffect } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Stack, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useFonts } from 'expo-font';
import { Fraunces_600SemiBold } from '@expo-google-fonts/fraunces';
import { DMSans_400Regular, DMSans_600SemiBold, DMSans_700Bold } from '@expo-google-fonts/dm-sans';
import { useDeviceCopies } from '../src/calendar/useDeviceCopies.js';
import { useLiveProjects } from '../src/store/live.js';
import { openStore, useStore } from '../src/store/useStore.js';
import { chatExportFile, takeShare, useShareIntake, useWaitingShares } from '../src/share/incoming.js';
import { Button, EmptyState, Screen } from '../src/ui/components.js';
import { colors, fonts, scheme } from '../src/ui/theme.js';
import { followLinks } from './+native-intent.js';

/** A link straight to a screen still has the tabs behind it to go back to. */
export const unstable_settings = { anchor: '(tabs)' };

export default function RootLayout() {
  // Fraunces sets the titles and DM Sans everything else. Holding the first
  // frame until they load avoids a flash of the system font, which is still a
  // better thing to show than nothing if they never do.
  const [fontsLoaded, fontsFailed] = useFonts({
    Fraunces_600SemiBold,
    DMSans_400Regular,
    DMSans_600SemiBold,
    DMSans_700Bold,
  });

  const status = useStore((s) => s.status);
  const open = status === 'ready' && (fontsLoaded || fontsFailed !== null);
  const router = useRouter();
  const segments = useSegments();

  useEffect(() => {
    void openStore();
  }, []);

  useEffect(() => {
    if (!open) return;
    const missed = followLinks();
    if (missed) router.navigate(missed);
  }, [open, router]);

  useLiveProjects();
  useDeviceCopies();

  // Drain incoming shares here, at the one place that is always mounted. The
  // native module holds the payload until something asks for it, and the share
  // extension's callback URL matches no route of its own, so nothing below this
  // layout can be relied on to be listening when a share arrives.
  useShareIntake();
  const waiting = useWaitingShares();

  useEffect(() => {
    if (!waiting.length || !open) return;
    // A WhatsApp export is a whole conversation, not a note, so it goes straight
    // to the importer, which knows how to preview and parse it.
    const exported = waiting.find(chatExportFile);
    if (exported) {
      const { path, fileName } = chatExportFile(exported)!;
      takeShare(exported);
      router.push({ pathname: '/import', params: { fileUri: path, fileName } });
    } else if (segments[0] !== 'capture') {
      // Not `push`: this can run twice before the page is there.
      router.navigate('/capture');
    }
  }, [waiting, open, segments, router]);

  if (status === 'failed') {
    return (
      <SafeAreaProvider>
        <Screen noHeader>
          <EmptyState
            title="Hane could not open"
            body="What is saved on this phone could not be read just now. Nothing has been deleted."
            action={<Button label="Try again" onPress={() => void openStore()} />}
          />
        </Screen>
      </SafeAreaProvider>
    );
  }

  if (!open) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator color={colors.accent} />
      </View>
    );
  }

  return (
    <SafeAreaProvider>
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: colors.bg },
          headerTintColor: colors.text,
          headerTitleStyle: { fontFamily: fonts.heading, fontSize: 17 },
          headerShadowVisible: false,
          // The back button is a chevron, not the name of the route behind it.
          headerBackButtonDisplayMode: 'minimal',
          contentStyle: { backgroundColor: colors.bg },
        }}
      >
        {/* The title is what a long press on the back button of the next page lists. */}
        <Stack.Screen name="(tabs)" options={{ headerShown: false, title: 'Hane' }} />
        <Stack.Screen name="projects" options={{ title: 'Projects' }} />
        <Stack.Screen name="start" options={{ title: 'New project' }} />
        <Stack.Screen name="join" options={{ title: 'Join a project' }} />
        <Stack.Screen name="invite" options={{ title: 'Invite' }} />
        <Stack.Screen name="search" options={{ title: 'Search' }} />
        <Stack.Screen name="settings/index" options={{ title: 'Settings' }} />
        <Stack.Screen name="settings/calendar" options={{ title: 'Your calendar' }} />
        <Stack.Screen name="archive" options={{ title: 'Chat archive' }} />
        <Stack.Screen name="import" options={{ title: 'Import chat' }} />
        <Stack.Screen name="capture" options={{ title: 'Save', presentation: 'modal' }} />
        <Stack.Screen name="note/[id]" options={{ title: 'Note' }} />
        <Stack.Screen name="trip/[id]" options={{ title: 'Ledger' }} />
        <Stack.Screen name="chat/[name]" options={{ title: 'Chat' }} />
      </Stack>
    </SafeAreaProvider>
  );
}
