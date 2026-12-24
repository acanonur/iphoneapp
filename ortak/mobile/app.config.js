/**
 * App config, as JavaScript so it can read the environment.
 *
 * `ORTAK_SERVER_URL` is where shared projects are kept. It is settled here, when
 * the app is built, because nobody who uses Mandalina should ever be asked for it.
 * Put it in `ortak/mobile/.env`, where every way of building the app finds it:
 *
 *   ORTAK_SERVER_URL=https://mandalina.example.com
 *
 * Without it the app is complete for one person, and says so when somebody
 * tries to invite others.
 *
 * `ORTAK_SIGNUP_SECRET` is only for a server that has been given one, so that
 * no other app can start projects on it.
 */

const config = require('./app.base.json').expo;

module.exports = () => {
  const defaultServerUrl = (process.env.ORTAK_SERVER_URL ?? '').trim();
  const signupSecret = (process.env.ORTAK_SIGNUP_SECRET ?? '').trim();

  return {
    ...config,
    extra: {
      ...config.extra,
      // Set only when there is one. Expo's config normalisation rewrites a null
      // here into an empty object, which is truthy and would read back as a
      // configured server that is not there.
      ...(defaultServerUrl ? { defaultServerUrl } : {}),
      ...(signupSecret ? { signupSecret } : {}),
    },
  };
};
