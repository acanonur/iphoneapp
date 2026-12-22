import { useRef, useState } from 'react';

/**
 * Keeps something from being started twice. A button is greyed out while it
 * works, but the key on the keyboard that does the same is not, and two quick
 * taps can both come before the grey.
 */
export function useBusy() {
  const [busy, setBusy] = useState(false);
  const underWay = useRef(false);

  return {
    busy,
    /** False if it is under way already, and is not to be started again. */
    begin(): boolean {
      if (underWay.current) return false;
      underWay.current = true;
      setBusy(true);
      return true;
    },
    end(): void {
      underWay.current = false;
      setBusy(false);
    },
  };
}
