import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const standIn = (name: string): string => fileURLToPath(new URL(`./test/phone/${name}.ts`, import.meta.url));

export default defineConfig({
  // The app's own code for the phone's calendar is tested in here as well, and
  // these two only work on a phone.
  resolve: { alias: { 'expo-calendar': standIn('expoCalendar'), 'react-native': standIn('reactNative') } },
});
