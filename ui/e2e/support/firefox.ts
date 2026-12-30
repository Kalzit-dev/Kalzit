/**
 * Firefox classifies the test server's address as a bounce tracker when a test navigates without
 * a user gesture and logs a console warning about it, which the console guard (support/test.ts)
 * would count as the page's own output. The protection is a browser privacy feature, not part of
 * what the tests check, so it is off.
 */
export const FIREFOX_PREFS = { "privacy.bounceTrackingProtection.mode": 0 };
