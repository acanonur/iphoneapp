import { Platform, Pressable, Text, View } from 'react-native';
import { Tabs } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import {
  CalendarIcon,
  FileTextIcon,
  ListChecksIcon,
  SunIcon,
  WalletIcon,
  type IconProps,
} from '../../src/ui/icons.js';
import { COLUMN, colors, elevation, fonts } from '../../src/ui/theme.js';

const TABS: { name: string; label: string; Icon: (p: IconProps) => React.ReactElement }[] = [
  { name: 'index', label: 'Today', Icon: SunIcon },
  { name: 'calendar', label: 'Calendar', Icon: CalendarIcon },
  { name: 'lists', label: 'Lists', Icon: ListChecksIcon },
  { name: 'notes', label: 'Notes', Icon: FileTextIcon },
  { name: 'money', label: 'Money', Icon: WalletIcon },
];

/**
 * The tab bar: a white card a little above the bottom edge, with butter yellow
 * behind the tab you are on.
 *
 * Five destinations, not six — the chat archive is reached from Notes and from
 * Search, because "too many options" is the standing complaint about apps in
 * this category and a tab is the most expensive place to put a rarely-used one.
 */
function HaneTabBar({ state, navigation }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  // The line at the bottom of an iPhone leaves more room than there has to be.
  // That of an iPad does not, and Android's buttons need all of theirs.
  const below = Platform.OS !== 'android' && insets.bottom > 30 ? insets.bottom - 10 : insets.bottom;

  return (
    <View
      style={{
        backgroundColor: colors.bg,
        paddingHorizontal: 12,
        paddingTop: 6,
        paddingBottom: Math.max(below, 14),
      }}
    >
      <FadeOut />
      <View
        style={[
          COLUMN,
          {
            flexDirection: 'row',
            backgroundColor: colors.surface,
            borderRadius: 26,
            borderCurve: 'continuous',
            padding: 6,
          },
          elevation.card,
        ]}
      >
        {TABS.map((tab) => {
          const routeIndex = state.routes.findIndex((r) => r.name === tab.name);
          const focused = state.index === routeIndex;
          const tint = focused ? colors.onHere : colors.textMuted;

          return (
            <Pressable
              key={tab.name}
              accessibilityRole="tab"
              accessibilityLabel={tab.label}
              accessibilityState={focused ? { selected: true } : {}}
              onPress={() => {
                const route = state.routes[routeIndex];
                if (!route) return;
                const event = navigation.emit({
                  type: 'tabPress',
                  target: route.key,
                  canPreventDefault: true,
                });
                if (focused || event.defaultPrevented) return;
                // Without its parameters a tab opens on its first part again. The
                // Calendar's are a free hour somebody tapped, which is over with.
                navigation.navigate(route.name, route.name === 'calendar' ? undefined : route.params);
              }}
              style={{
                flex: 1,
                alignItems: 'center',
                justifyContent: 'center',
                gap: 3,
                minHeight: 54,
                borderRadius: 20,
                borderCurve: 'continuous',
                backgroundColor: focused ? colors.here : 'transparent',
              }}
            >
              <tab.Icon size={23} color={tint} strokeWidth={focused ? 2.3 : 1.9} />
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                maxFontSizeMultiplier={1.2}
                style={{
                  fontFamily: focused ? fonts.bold : fonts.semi,
                  fontSize: 11.5,
                  lineHeight: 14,
                  color: tint,
                }}
              >
                {tab.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const FADE = 16;

/** What scrolls fades into the paper just above the bar, instead of ending at a line. */
function FadeOut() {
  return (
    <View pointerEvents="none" style={{ position: 'absolute', top: -FADE, left: 0, right: 0, height: FADE }}>
      <Svg width="100%" height={FADE}>
        <Defs>
          <LinearGradient id="fade" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={colors.bg} stopOpacity={0} />
            <Stop offset="1" stopColor={colors.bg} stopOpacity={1} />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height={FADE} fill="url(#fade)" />
      </Svg>
    </View>
  );
}

export default function TabsLayout() {
  return (
    <Tabs screenOptions={{ headerShown: false }} tabBar={(props) => <HaneTabBar {...props} />}>
      {TABS.map((tab) => (
        <Tabs.Screen key={tab.name} name={tab.name} options={{ title: tab.label }} />
      ))}
    </Tabs>
  );
}
