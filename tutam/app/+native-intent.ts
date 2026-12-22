/**
 * The share extension opens `tutam://import` only to bring the app to the
 * front; what was shared waits in a folder, and `ShareListener` picks it up.
 * There is no screen of that name, so the router must not look for one.
 */
export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }): string | null {
  if (!/^tutam:\/{2,3}import\b/.test(path)) return path;
  // The app starts on its home screen; when it runs already, it stays where it is.
  return initial ? '/' : null;
}
