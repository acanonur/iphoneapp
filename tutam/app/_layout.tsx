import { useEffect } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useFonts } from 'expo-font';
import { BricolageGrotesque_600SemiBold, BricolageGrotesque_700Bold } from '@expo-google-fonts/bricolage-grotesque';
import { Inter_400Regular, Inter_600SemiBold, Inter_700Bold } from '@expo-google-fonts/inter';
import { ShareListener } from '../src/share/ShareListener';
import { useStore } from '../src/store/useStore';
import { colors, scheme } from '../src/ui/theme';

// Development only: lets scripts/store-screenshots.mjs choose the screen (see
// src/dev). `__DEV__` is false in release builds, so this and the module it
// loads are left out of them.
const ScreenshotDriver: (() => null) | null = __DEV__ ? require('../src/dev/ScreenshotDriver').default : null;

export default function RootLayout() {
  const [fontsLoaded] = useFonts({
    BricolageGrotesque_600SemiBold,
    BricolageGrotesque_700Bold,
    Inter_400Regular,
    Inter_600SemiBold,
    Inter_700Bold,
  });
  const hydrated = useStore((s) => s.hydrated);
  const hydrate = useStore((s) => s.hydrate);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  // Hold the first frame until the fonts and the saved recipes are both in:
  // a flash of the system font, or of an empty recipe box, reads as a glitch.
  if (!fontsLoaded || !hydrated) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator color={colors.accent} />
      </View>
    );
  }

  return (
    <SafeAreaProvider>
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg } }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="recipe/[id]" />
        {/* A swipe would throw the form away without asking; its close button asks. */}
        <Stack.Screen name="edit/[id]" options={{ presentation: 'modal', gestureEnabled: false }} />
        <Stack.Screen name="cook/[id]" options={{ presentation: 'fullScreenModal', animation: 'fade' }} />
      </Stack>
      <ShareListener />
      {ScreenshotDriver ? <ScreenshotDriver /> : null}
    </SafeAreaProvider>
  );
}
