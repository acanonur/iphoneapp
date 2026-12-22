import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const standIn = (name: string): string => fileURLToPath(new URL(`./test/phone/${name}.ts`, import.meta.url));

// The app's own code for the phone's calendar is tested in here as well, and
// that without the app's packages.
export default defineConfig({
  resolve: { alias: { 'expo-calendar': standIn('expoCalendar'), 'react-native': standIn('reactNative') } },
  // Its tsconfig.json builds on one of them. Vite passes this on, but its types do not say so.
  oxc: { tsconfig: false } as object,
});
