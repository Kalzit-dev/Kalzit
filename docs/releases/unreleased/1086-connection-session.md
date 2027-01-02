## Improved

- Search (Ctrl+K): also finds Alerting, Reports and Ask, as the navigation shows them.
- Comments: a text you have not sent yet is still there after a reload.

## Fixed

- Without a connection a change no longer waits without a word and is stored later, even after Cancel: it says at once that the server cannot be reached, and nothing is sent afterwards. A Kalzit on the same computer or in the local network keeps working when the browser believes it is offline.
- When your session ends, unsaved changes of a dashboard and comments you have not sent are kept in this tab: sign in again and go on. Nobody else who signs in sees them, and they are gone after seven days. Signing out removes them in all open tabs, and the other tabs go to the sign-in page.
- When the browser has no room left for unsaved changes, Kalzit asks before it leaves the page; an older state no longer comes back in their place.
- A tab loads anew when another account has signed in.
- A page opened while the server cannot be reached says so and offers "Try again", instead of showing the page before under the new address; a short outage no longer replaces the whole app with an error page.
- Data sources: a list that could not be loaded offers "Try again".
- Lists of rules, silences, contact points, reports and report runs stay on screen when reading them again fails.
- Switching the organization in one tab no longer moves the other open tabs to it, and a link opened in a new tab starts in the organization of the tab it came from. When the browser does not let Kalzit store the choice, a message says so.
- Search: Enter right after typing opens what you typed, and an unreachable server is no longer shown as "Nothing found".
- Two quick changes of theme, language or another own setting: the last one stays.
- Switching the team: a switch the server refuses says so.

## Checklist for Windows (manual)

- Edit a dashboard in one tab and sign out in a second one: the first tab goes to the sign-in page too, and after signing in again the change is gone.
- Edit a dashboard, let the session end by itself (Account > Security on another computer: end this session), save, sign in again: the change is there.
