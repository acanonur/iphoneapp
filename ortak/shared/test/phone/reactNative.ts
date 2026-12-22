/** As much of React Native as the code for the phone's calendar uses. */

import { phone } from './expoCalendar.js';

export const Platform = {
  get OS() {
    return phone.os;
  },
};
export const Alert = { alert: (): void => undefined };
export const Linking = { openSettings: async (): Promise<void> => undefined };
