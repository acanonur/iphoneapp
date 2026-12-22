import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Most of the tests are shared with the Node server and live over there. They
  // are to use this folder's vitest, whether or not that one is installed.
  resolve: { dedupe: ['vitest'] },
});
