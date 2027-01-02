# Bug hunt through the UI before 0.9.2

Base: `ux/kit-all-2` (pull request #1002) at feebb6ac0. Findings only; nothing of the product is changed here. All tests ran on GitHub's Linux runners with Chromium against the built program. A finding is listed only when its test was red twice; where a part comes from reading, the entry says so. The specs that the areas below name stood on throwaway branches (`check/bughunt-*`) and are not kept in the repository; only the crawler and its sheets (`ui/e2e/hunt`) are. The run ids are the record of the proofs.

156 entries: 33 high, 87 medium, 36 low (some are one cause seen in several places, listed below).

Six areas were hunted by hand-written tests and random series, and a crawler (`ui/e2e/hunt`) opened every page in every role, language, theme and width.

## One cause, several entries

- Changes without a connection wait silently and are sent later: SHELL-1, ALERTS-10, DATA-8, part of DASH-2.
- A failed background read replaces what is on screen: DASH-3, DASH-4, DASH-26, SHELL-4, ALERTS-28.
- What is typed while a save runs is lost: ALERTS-4, 33, 43, DATA-14, ADMIN-13.
- Unsaved dashboard changes are gone after the session ended: DASH-14, SHELL-6.
- Number fields store what was typed so far: PANELS-2, 3, 4, 10, 12, ALERTS-9.

## The ten worst

As found; what has been fixed since says so, and "State of the findings" has every entry.

1. SHELL-1 (ALERTS-10, DATA-8): a change without a connection says nothing and is stored later, even after Cancel.
2. DASH-1: unsaved dashboard changes vanish when the page reads a newer version. Fixed (#1075).
3. DATA-10: a data source opened from the search keeps the form of the one before, so one source can get the other's settings. Fixed (#1076).
4. PANELS-8: values that lie very close together freeze the browser tab.
5. ALERTS-9: a threshold typed as "10,000" is stored as 10.
6. ALERTS-20: "Silence" on a firing instance is refused with the conditions the page filled in.
7. ALERTS-41: saving a report whose dashboard did not load turns several values into one.
8. PANELS-5 and PANELS-22: wrong values in tooltip and legend for rows in falling order; a gauge that cuts digits off.
9. SHELL-24: switching the organization in one tab switches the other tabs.
10. ADMIN-1, 6, 13: settings that are not saved, without a word.

## Fix pull requests

Each group keeps to its own files, so they can be built side by side. A finding that names a file of
another group is fixed by the group listed here.

| Group | Files | Findings |
|---|---|---|
| G1 Shell, connection, session | `app/`, `api/`, `auth/`, `shell/`, session and draft storage | SHELL-1 (with ALERTS-10, DATA-8, ADMIN-26), SHELL-2, 3, 4 (the page-level rule for a failed background read, used by DASH-3 and DASH-26), 6 (with DASH-14), 10, 12, 14, 21, 22, 24, ADMIN-25 |
| G2 Kit parts and time | time range picker, calendar, select, save bar, tag and toast styles, popover placement, `markdown.tsx`, `lib/clipboard.ts` | SHELL-13, 16, 17, 18, 19, ALERTS-12, PANELS-19, CRAWL-3, 5 (the helper and all its callers), 10 |
| G3 Dashboard page and editing | dashboard page, save dialogs, settings, versions, trash | DASH-1, 2, 3, 5, 6, 7, 12, 25, 26, CRAWL-11 |
| G4 Dashboard lists, import, sharing | playlists, library panels, export and import, Grafana import, sharing | DASH-4, 8, 9, 10, 11, 13, 15, 16, 17, 19, 21, CRAWL-1, 2 |
| G5 Alert rules, silences, history | `features/alerting` without contact points and policies | ALERTS-1, 1b, 2 to 9, 13, 20 to 29, CRAWL-6 |
| G6 Contact points, policies, reports | their folders under `features/alerting`, `features/reports` | ALERTS-30 to 36, 40 to 43 |
| G7 Administration and account | `features/settings`, `features/admin`, `features/account` and what belongs to them | ADMIN-1 to 14, 16, 18 to 24, 27, CRAWL-7, 8 |
| G8 Explore, analyses, patterns, AI | `features/explore`, `features/analyses`, `features/ai`, the leave guard | DATA-1 to 7, 9, 20 to 25, 30 to 33 |
| G9 Data sources and catalog | `features/datasources`, `features/plugins` | DATA-10 to 16, 18, 26 |
| G10 Panel options and steps | `panels/shared.tsx`, `panels/fieldConfig`, `analysis/`, `panels/map/MapEditor.tsx`, `panels/xy/index.tsx` | PANELS-1, 2, 3, 4, 10, 11, 12, 17 |
| G11 Panel drawing | the other files of `panels/` | PANELS-5, 6, 7, 8, 9, 18, 20, 21, 22, 24, 25, 26, 27, CRAWL-9 |
| G12 Scroll boxes, last | the guard test and one line in about 40 style sheets | CRAWL-4 |

Order: G1, G3 and G8 first (lost work), then G5, G9, G10 and G11 (wrong numbers and settings); G12 after the others, because it touches a line in many of their style sheets. Files that two groups name: `DashboardPage.tsx` belongs to G3 (with the session's part of SHELL-6 and DASH-14 agreed with G1), `ServiceAccountsPage.tsx` to G7 (CRAWL-5's caller there with ADMIN-18). `HistoryPanel.tsx` and `DashboardPage.tsx` of CRAWL-6 go with G8 and G3.

## State of the findings (2027-01-02)

29 fixed, 127 open (26 high, 71 medium, 30 low). All open ones are planned for 0.9.2; the package is the one under "Fix pull requests". A fixed entry was checked by reading the code with that pull request in it. An open entry has no fix on main as far as read: where its files changed since feebb6ac0, the code of the cause was read again; none was run again. The entries below are kept as found, so their line numbers and "Actual" describe feebb6ac0.

| Id | Severity | State | Note |
|---|---|---|---|
| DASH-1 | high | fixed, #1075 (0960088c2) | |
| DASH-2 | high | fixed, #1075 (0960088c2) | the dialog waits; after 15 s without an answer it can be left, and the save may still arrive |
| DASH-3 | high | fixed, #1075 (0960088c2) | |
| DASH-4 | high | open, 0.9.2, G4 | |
| DASH-5 | medium | fixed, #1075 (0960088c2) | |
| DASH-6 | medium | fixed, #1075 (0960088c2) | |
| DASH-7 | medium | fixed, #1075 (0960088c2) | |
| DASH-8 | medium | open, 0.9.2, G4 | |
| DASH-9 | medium | open, 0.9.2, G4 | |
| DASH-10 | medium | open, 0.9.2, G4 | |
| DASH-11 | low | open, 0.9.2, G4 | |
| DASH-12 | low | fixed, #1075 (0960088c2) | |
| DASH-13 | medium | open, 0.9.2, G4 | |
| DASH-14 | high | open, 0.9.2, G1 | with SHELL-6 |
| DASH-15 | medium | open, 0.9.2, G4 | |
| DASH-16 | low | open, 0.9.2, G4 | |
| DASH-17 | low | open, 0.9.2, G4 | |
| DASH-19 | low | open, 0.9.2, G4 | |
| DASH-21 | low | open, 0.9.2, G4 | |
| DASH-25 | medium | fixed, #1075 (0960088c2) | |
| DASH-26 | low | fixed, #1075 (0960088c2) | |
| PANELS-1 | high | fixed, #1074 (491386c7b) | |
| PANELS-2 | medium | fixed, #1074 (491386c7b) | |
| PANELS-3 | medium | fixed, #1074 (491386c7b) | |
| PANELS-4 | medium | fixed, #1074 (491386c7b) | |
| PANELS-5 | high | fixed, #1087 (9a032e535) | |
| PANELS-6 | medium | fixed, #1087 (9a032e535) | |
| PANELS-7 | high | fixed, #1087 (9a032e535) | |
| PANELS-8 | high | fixed, #1087 (9a032e535) | |
| PANELS-9 | medium | fixed, #1087 (9a032e535) | |
| PANELS-10 | medium | fixed, #1074 (491386c7b) | |
| PANELS-11 | low | fixed, #1074 (491386c7b) | |
| PANELS-12 | medium | fixed, #1074 (491386c7b) | the field follows the value; the layers are still keyed by position |
| PANELS-17 | low | fixed, #1074 (491386c7b) | |
| PANELS-18 | high | fixed, #1087 (9a032e535) | |
| PANELS-19 | medium | open, 0.9.2, G2 | |
| PANELS-20 | medium | fixed, #1087 (9a032e535) | |
| PANELS-21 | medium | fixed, #1087 (9a032e535) | |
| PANELS-22 | high | fixed, #1087 (9a032e535) | |
| PANELS-24 | low | fixed, #1087 (9a032e535) | |
| PANELS-25 | medium | fixed, #1087 (9a032e535) | |
| PANELS-26 | low | fixed, #1087 (9a032e535) | |
| PANELS-27 | low | fixed, #1087 (9a032e535) | |
| DATA-10 | high | fixed, #1076 (f8ffdadfd) | |
| DATA-1 | high | open, 0.9.2, G8 | |
| DATA-22 | high | open, 0.9.2, G8 | |
| DATA-14 | high | fixed, #1076 (f8ffdadfd) | |
| DATA-15 | high | fixed, #1076 (f8ffdadfd) | |
| DATA-11 | medium | fixed, #1076 (f8ffdadfd) | |
| DATA-13 | medium | fixed, #1076 (f8ffdadfd) | |
| DATA-16 | medium | fixed, #1076 (f8ffdadfd) | |
| DATA-18 | medium | fixed, #1076 (f8ffdadfd) | |
| DATA-12 | medium | fixed, #1076 (f8ffdadfd) | |
| DATA-3 | medium | open, 0.9.2, G8 | |
| DATA-2 | medium | open, 0.9.2, G8 | |
| DATA-4 | medium | open, 0.9.2, G8 | |
| DATA-7 | medium | open, 0.9.2, G8 | |
| DATA-8 | medium | open, 0.9.2, G1 | with SHELL-1 |
| DATA-9 | medium | open, 0.9.2, G8 | |
| DATA-25 | medium | open, 0.9.2, G8 | |
| DATA-23 | medium | open, 0.9.2, G8 | |
| DATA-24 | medium | open, 0.9.2, G8 | |
| DATA-30 | medium | open, 0.9.2, G8 | |
| DATA-31 | low | open, 0.9.2, G8 | |
| DATA-32 | medium | open, 0.9.2, G8 | |
| DATA-33 | medium | open, 0.9.2, G8 | |
| DATA-20 | low | open, 0.9.2, G8 | |
| DATA-21 | medium | open, 0.9.2, G8 | |
| DATA-6 | low | open, 0.9.2, G8 | |
| DATA-5 | low | open, 0.9.2, G8 | |
| DATA-26 | medium | fixed, #1076 (f8ffdadfd) | |
| ALERTS-1 | high | open, 0.9.2, G5 | |
| ALERTS-1b | high | open, 0.9.2, G5 | |
| ALERTS-2 | medium | open, 0.9.2, G5 | |
| ALERTS-3 | medium | open, 0.9.2, G5 | |
| ALERTS-4 | medium | open, 0.9.2, G5 | |
| ALERTS-5 | medium | open, 0.9.2, G5 | |
| ALERTS-6 | medium | open, 0.9.2, G5 | |
| ALERTS-7 | medium | open, 0.9.2, G5 | |
| ALERTS-8 | medium | open, 0.9.2, G5 | |
| ALERTS-9 | high | open, 0.9.2, G5 | |
| ALERTS-10 | high | open, 0.9.2, G1 | with SHELL-1 |
| ALERTS-12 | medium | open, 0.9.2, G2 | |
| ALERTS-13 | low | open, 0.9.2, G5 | |
| ALERTS-20 | high | open, 0.9.2, G5 | |
| ALERTS-21 | medium | open, 0.9.2, G5 | |
| ALERTS-22 | medium | open, 0.9.2, G5 | |
| ALERTS-23 | medium | open, 0.9.2, G5 | |
| ALERTS-24 | medium | open, 0.9.2, G5 | |
| ALERTS-25 | medium | open, 0.9.2, G5 | |
| ALERTS-26 | low | open, 0.9.2, G5 | |
| ALERTS-27 | low | open, 0.9.2, G5 | |
| ALERTS-28 | high | open, 0.9.2, G5 | |
| ALERTS-29 | medium | open, 0.9.2, G5 | |
| ALERTS-30 | medium | open, 0.9.2, G6 | |
| ALERTS-31 | medium | open, 0.9.2, G6 | |
| ALERTS-32 | medium | open, 0.9.2, G6 | |
| ALERTS-33 | medium | open, 0.9.2, G6 | |
| ALERTS-34 | low | open, 0.9.2, G6 | |
| ALERTS-35 | medium | open, 0.9.2, G6 | |
| ALERTS-36 | high | open, 0.9.2, G6 | |
| ALERTS-40 | high | open, 0.9.2, G6 | |
| ALERTS-41 | high | open, 0.9.2, G6 | |
| ALERTS-42 | medium | open, 0.9.2, G6 | |
| ALERTS-43 | medium | open, 0.9.2, G6 | |
| ADMIN-1 | high | open, 0.9.2, G7 | |
| ADMIN-4 | high | open, 0.9.2, G7 | |
| ADMIN-5 | high | open, 0.9.2, G7 | |
| ADMIN-6 | high | open, 0.9.2, G7 | |
| ADMIN-11 | high | open, 0.9.2, G7 | |
| ADMIN-13 | high | open, 0.9.2, G7 | |
| ADMIN-3 | medium | open, 0.9.2, G7 | |
| ADMIN-8 | medium | open, 0.9.2, G7 | |
| ADMIN-9 | medium | open, 0.9.2, G7 | |
| ADMIN-10 | medium | open, 0.9.2, G7 | |
| ADMIN-12 | medium | open, 0.9.2, G7 | |
| ADMIN-18 | medium | open, 0.9.2, G7 | |
| ADMIN-19 | medium | open, 0.9.2, G7 | |
| ADMIN-20 | medium | open, 0.9.2, G7 | |
| ADMIN-21 | medium | open, 0.9.2, G7 | |
| ADMIN-23 | medium | fixed, #1053 (0a038c45a) | the edit dialog is gone; the new sign-in page settings read the stored values again after a refusal |
| ADMIN-24 | medium | open, 0.9.2, G7 | |
| ADMIN-27 | medium | open, 0.9.2, G7 | |
| ADMIN-2 | low | open, 0.9.2, G7 | |
| ADMIN-7 | low | open, 0.9.2, G7 | |
| ADMIN-14 | low | open, 0.9.2, G7 | |
| ADMIN-16 | low | open, 0.9.2, G7 | |
| ADMIN-22 | low | open, 0.9.2, G7 | |
| ADMIN-25 | low | fixed, #1067 (e18d03850) | the route guard now names the ended session |
| SHELL-1 | high | open, 0.9.2, G1 | |
| SHELL-24 | high | open, 0.9.2, G1 | |
| SHELL-2 | medium | open, 0.9.2, G1 | |
| SHELL-3 | medium | open, 0.9.2, G1 | |
| SHELL-4 | medium | open, 0.9.2, G1 | in part: a change of only the search or hash of the address no longer asks the server (#1067, e18d03850); a move to another page still shows the error page |
| SHELL-6 | medium | open, 0.9.2, G1 | |
| SHELL-21 | medium | open, 0.9.2, G1 | |
| SHELL-12 | medium | open, 0.9.2, G1 | |
| SHELL-16 | medium | open, 0.9.2, G2 | |
| SHELL-14 | medium | open, 0.9.2, G1 | |
| SHELL-18 | medium | open, 0.9.2, G2 | |
| SHELL-22 | medium | open, 0.9.2, G1 | |
| SHELL-10 | medium | open, 0.9.2, G1 | |
| SHELL-13 | low | open, 0.9.2, G2 | |
| SHELL-17 | low | open, 0.9.2, G2 | |
| SHELL-19 | low | open, 0.9.2, G2 | |
| CRAWL-1 | medium | open, 0.9.2, G4 | |
| CRAWL-2 | low | open, 0.9.2, G4 | |
| CRAWL-3 | medium | open, 0.9.2, G2 | |
| CRAWL-4 | medium | open, 0.9.2, G12 | |
| CRAWL-5 | medium | open, 0.9.2, G2 | |
| CRAWL-6 | low | open, 0.9.2, G5 | |
| CRAWL-7 | low | open, 0.9.2, G7 | |
| CRAWL-8 | low | open, 0.9.2, G7 | |
| CRAWL-9 | low | fixed, #1087 (9a032e535) | |
| CRAWL-10 | low | open, 0.9.2, G2 | |
| CRAWL-11 | low | fixed, #1075 (0960088c2) | |

## Not covered

Firefox, WebKit and Safari; a Windows server; real mail, LDAP, SAML and passkeys; live MongoDB, Neo4j, Memgraph, TigerGraph and OpenSearch in the interaction tests; typing on a phone's keyboard; German in the interaction tests (the crawler covers it). Each area lists its own gaps at its end.

## Dashboards and sharing

Base feebb6ac0. Specs on branch `check/bughunt-dash`, `ui/e2e/hunt/dash-*.hunt.ts`; every proof ran with `--repeat-each 2`.
Runs: R1 = 52969790605, R2 = 52971515123, R3 = 52972692975, R4 = 52973039451. "2 of 2" = red for the same reason both times. Ids follow the specs, so numbers are missing where a suspicion was dropped.

#### DASH-1: Unsaved changes vanish without a word when the page reads a newer version
- Where: `/dashboards/{id}` in edit mode; `ui/src/features/dashboards/DashboardPage.tsx:515` (key `id:version`), 728 (`readDraft` only for the same version), 971-982 (the stored draft is then overwritten with nothing)
- Steps, three ways: (a) change a panel's size, somebody else saves the dashboard, the connection drops for a second and comes back; (b) the same, but instead of the drop use "Copy to another dashboard" on a panel; (c) save a panel from the view editor, press Edit, change another panel, then click Undo in the toast of the first save (no second person needed)
- Expected: my changes stay, and saving asks about the newer version (the conflict dialog exists for that)
- Actual: the page shows the newer version in view mode; the changes are gone, also from the tab's kept draft; no message
- Severity: high
- Cause: every refetch of the dashboard that brings another version mounts a new `DashboardView`; its state and its kept draft belong to the old version
- Proposed fix: while a draft exists, keep showing the version it was made on (hold the loaded dashboard in `DashboardPage` until the draft is saved or discarded) and say that a newer version exists; Save then answers 409 and the conflict dialog takes over. Never delete a kept draft only because the version differs. Files: `DashboardPage.tsx`, `draftStore.ts`
- Proof: `DASH-1a`, `DASH-1b`, `DASH-1c`, R1, 2 of 2 each

#### DASH-2: A cancelled save is stored all the same and takes later edits with it
- Where: save dialog; `ui/src/features/dashboards/SaveDialogs.tsx:84` (Cancel is active while saving), `DashboardPage.tsx:1213-1247`, 3244-3247 (`save.reset()` does not stop the request)
- Steps: (a) go offline, Save, "Saving…", Cancel, go online; (b) slow server: Save, Cancel, change another panel, wait for the answer
- Expected: Cancel stores nothing, or the dialog does not offer it any more; edits made afterwards stay
- Actual: (a) a new version is stored seconds after Cancel; (b) the answer of the cancelled save reloads the page's state and the edit made after Cancel is lost
- Severity: high
- Cause: `reset()` only forgets the mutation's state; the request and its `onSuccess` go on
- Proposed fix: disable Cancel, the X and Escape while the request runs, or give the save an `AbortSignal` and ignore its answer; for a paused (offline) mutation remove it from the mutation cache. If a save answers after more edits, keep the newer draft. Files: `SaveDialogs.tsx`, `DashboardPage.tsx`, `api.ts`
- Proof: `DASH-2a`, `DASH-2b`, R1, 2 of 2 each

#### DASH-3: One failed background read replaces an open dashboard with an error page
- Where: `/dashboards/{id}`; `DashboardPage.tsx:491`
- Steps: (a) save while the server answers the read after it with 500; (b) edit, connection drops, on return the server answers 500 three times (a restart)
- Expected: the dashboard stays; at most a hint that it could not be refreshed
- Actual: "The dashboard could not be loaded" with only "Back to dashboards"; no way to try again. In (a) the save had worked, in (b) the person is in the middle of an edit
- Severity: high
- Cause: `dashboard.isError` is tested before `dashboard.data`; after a failed refetch both are set
- Proposed fix: show the error only when `dashboard.data === undefined` (except for `not_found`), add a "Try again" button. File: `DashboardPage.tsx`
- Proof: `DASH-3a`, `DASH-3b`, R1, 2 of 2 each

#### DASH-4: A wall screen's playlist stops for good after one failed read
- Where: `/dashboards/playlists/{id}/play`; `ui/src/features/dashboards/PlaylistPlayer.tsx:55`
- Steps: play a playlist; the network drops; on return the server answers 500 for a few seconds, then works again
- Expected: the playlist goes on with the order it has
- Actual: "The playlist could not be loaded" stays, although the server is fine again; nobody stands at a wall screen to reload it
- Severity: high
- Cause: `order.isError` wins over `order.data`; nothing asks again
- Proposed fix: keep playing `order.data`; without data retry on a timer. File: `PlaylistPlayer.tsx`
- Proof: `DASH-4`, R1, 2 of 2

#### DASH-5: Undo of a deleted panel does nothing once the dashboard was saved
- Where: edit mode; `DashboardPage.tsx:1766-1791`, the same shape at 1760 and 1866 (duplicate, paste)
- Steps: delete a panel, save at once, click Undo in the toast that is still there
- Expected: the panel comes back (as an unsaved change), or the toast is gone
- Actual: the toast closes, nothing happens
- Severity: medium
- Cause: the toast calls `changeDraft` of the view of the old version, which is no longer mounted
- Proposed fix: hold the draft above the versioned view (goes with DASH-1), or withdraw these toasts when a save succeeds. Files: `DashboardPage.tsx`, `lib/toasts`
- Proof: `DASH-5`, R1, 2 of 2 (deleting; duplicate and paste only by reading)

#### DASH-6: The folder chosen in the settings is dropped when the save dialog is cancelled
- Where: `/dashboards/{id}/settings` opened while viewing; `DashboardPage.tsx:2502` (key changes from "saved" to "draft"), 2520-2530
- Steps: choose a folder (and change the title), "Save…", Cancel, "Save…" again, Save
- Expected: title and folder are stored
- Actual: after Cancel the field is back at "No folder". With a title change the second save stores the title and silently not the move; with only a folder, "Save…" is disabled
- Severity: medium
- Cause: `onSave` sets the draft, which mounts the form anew, but the folder lives only in the dialog's state; `pendingFolder` is not set
- Proposed fix: call `setPendingFolder` in `onSave` as `onApply` does, and count a pending folder as unsaved. File: `DashboardPage.tsx`
- Proof: `DASH-6b`, R2, 2 of 2; `DASH-6c`, R4, 2 of 2

#### DASH-7: A variable keeps a value it no longer has after its fixed values changed
- Where: settings, Variables; `DashboardPage.tsx:2522`, 2541, 3053
- Steps: variable with the values alpha, beta (alpha chosen); change the values to "gamma, delta"; Apply; Save
- Expected: the bar shows one of the new values and the panels use it
- Actual: the value stays "alpha", also after saving
- Severity: medium
- Cause: `{ ...initialVariables(next.variables), ...v }`: the old values always win, also when they are no option any more
- Proposed fix: keep an old value only if the new definition still allows it (one helper for the three places). Files: `DashboardPage.tsx`, `model.ts`
- Proof: `DASH-7c` (after Apply) and `DASH-7` (after Save), R4, 2 of 2 each. A changed constant is fine

#### DASH-8: Enter in a playlist's "Tag" field saves and closes the playlist without the tag
- Where: `/dashboards/playlists`, New playlist; `PlaylistsPage.tsx:297`, 398-412
- Steps: type a name, type a tag, press Enter
- Expected: the tag is added to the list
- Actual: the playlist is saved with 0 entries and the dialog closes
- Severity: medium
- Cause: the field sits in the dialog's form; Enter submits it, "Add tag" is a plain button
- Proposed fix: Enter in this field adds the tag (and does not submit); a typed but not added tag is added on Save. File: `PlaylistsPage.tsx`
- Proof: `DASH-8`, R1, 2 of 2

#### DASH-9: A playlist entry shows a bare id when the dashboard is not on the first page of the list
- Where: Change playlist; `PlaylistsPage.tsx:231-250`
- Steps: an organization with more than 50 dashboards; open a playlist whose dashboard comes late in the list (a title starting with Z)
- Expected: its title
- Actual: `01a2cc42-2d97-…` with a Remove button
- Severity: medium
- Cause: titles come from the first page of the list of dashboards only
- Proposed fix: the server sends each entry's title with the playlist, or the dialog reads missing titles one by one. Files: `PlaylistsPage.tsx`, perhaps `server/src/routes/playlists.rs`
- Proof: `DASH-9`, R2, 2 of 2 (110 dashboards before it; a title starting with A was fine)

#### DASH-10: Import replaces a data source variable in the panels by one fixed source
- Where: `/dashboards?create=import`; `exportImport.ts:26-31`, 111, 167-184
- Steps: export a dashboard whose panel uses `$ds` (a data source variable), import the file
- Expected: the panel still follows the variable; the dialog asks only for real sources
- Actual: the dialog lists "$ds" as a data source to pick, Import is blocked until one is chosen, and the stored panel then has that source's id: the variable no longer changes anything
- Severity: medium
- Cause: `referencedSources` and `remapSources` treat every `datasourceId` as an id, `$name` included. By reading: the variable's own `current` id is neither listed nor mapped
- Proposed fix: skip ids that start with `$`, list and map the `current` of data source variables. File: `exportImport.ts`
- Proof: `DASH-10`, R1, 2 of 2; `DASH-10b` (what is stored), R3, 2 of 2

#### DASH-11: The next delete dialog opens with the error of the previous one
- Where: `/dashboards/playlists`; `PlaylistsPage.tsx:83-89`, 192-199; the same shape in `LibraryPanelsPage.tsx:80`, 160-171
- Steps: deleting playlist A fails, Cancel, choose Delete on playlist B
- Expected: a plain question about B
- Actual: B's dialog already says "Something went wrong on the server"
- Severity: low
- Cause: the mutation's error is not reset when the dialog closes
- Proposed fix: `remove.reset()` when the dialog opens or closes. Files: `PlaylistsPage.tsx`, `LibraryPanelsPage.tsx`
- Proof: `DASH-11`, R2, 2 of 2 (playlists; library panels only by reading)

#### DASH-12: "Add variable" gives a name that is already taken
- Where: settings, Variables; `DashboardSettingsPage.tsx:531`
- Steps: variables var1 and var2; remove var1; Add variable
- Expected: a free name
- Actual: a second "var2"
- Severity: low
- Cause: the name is `var${list.length + 1}`
- Proposed fix: count up to the first free name. File: `DashboardSettingsPage.tsx`
- Proof: `DASH-12`, R1, 2 of 2

#### DASH-13: "Copy to another dashboard" changes a dashboard that is no longer in the list
- Where: panel menu, Copy to another dashboard; `ToolDialogs.tsx:276`, 286
- Steps: search "Alpha", choose it, search "Beta" (Alpha disappears, nothing looks chosen), press Enter
- Expected: nothing is copied before one of the shown dashboards is chosen
- Actual: the panel is copied into Alpha, which gets a new version
- Severity: medium
- Cause: the chosen target outlives the search that showed it
- Proposed fix: forget the target when the results no longer hold it, or keep the chosen one visible above the list. File: `ToolDialogs.tsx`
- Proof: `DASH-13`, R1, 2 of 2

#### DASH-14: Signing in again after the session ended loses the unsaved changes the page promised to keep
- Where: any dashboard in edit mode; `ui/src/app/app.tsx:46`, `ui/src/api/auth.ts:298-302`, `ui/src/auth/LoginPage.tsx:200`
- Steps: change a panel; the session ends; Save; the sign-in page says "After signing in you continue where you left off."; sign in as the same person
- Expected: the dashboard opens with the unsaved change
- Actual: it opens as stored; the change is gone
- Severity: high
- Cause: a 401 calls `forgetAccountData`, which deletes all kept drafts, and the sign-in does so again, also for the same person
- Proposed fix: on a 401 keep the drafts (their keys already hold account and organization); after signing in delete only those of other accounts; an explicit sign-out keeps deleting all. Files: `app.tsx`, `api/auth.ts`, `LoginPage.tsx`, `draftStore.ts`
- Proof: `DASH-14`, R1, 2 of 2

#### DASH-15: Grafana import goes on with the old text after the text was changed
- Where: `/dashboards/import/grafana`, Paste; `ui/src/features/provisioning/GrafanaImportPage.tsx:119`, 439-441
- Steps: paste dashboard 1, "Read JSON", replace the text by dashboard 2, Next
- Expected: dashboard 2 is read, or Next waits for "Read JSON"
- Actual: the report (and the import) is about dashboard 1
- Severity: medium
- Cause: `read` is not cleared when the text changes
- Proposed fix: clear `read` in the text's `onChange`. File: `GrafanaImportPage.tsx`
- Proof: `DASH-15`, R1, 2 of 2

#### DASH-16: Grafana import cannot ask for the report again after a failure
- Where: the same page, last step; `GrafanaImportPage.tsx:573-579`
- Steps: a file without data sources, Next, the server fails once; Back, Next
- Expected: the report is asked for again
- Actual: the old error stays and Import stays disabled; only starting over helps
- Severity: low
- Cause: `ReportLoader` is drawn only while `preview.isError` is false, and nothing resets it
- Proposed fix: `preview.reset()` on Back, and a "Try again" button in the error. File: `GrafanaImportPage.tsx`
- Proof: `DASH-16`, R1, 2 of 2

#### DASH-17: "Change expiry" shows another day than the list
- Where: Share, Snapshot or Public link, Change expiry; `ui/src/features/sharing/model.ts:230-250`
- Steps: a person whose time zone in the preferences differs from the browser's; open Change expiry
- Expected: the day the list names (Jan 21)
- Actual: the day before (Jan 20); a chosen day is by the same code also the browser's day, not the person's
- Severity: low
- Cause: `toDateInput` and `fromDateInput` use the browser's zone, the list uses the person's
- Proposed fix: use the zone in effect (`lib/zonedTime`). File: `sharing/model.ts`
- Proof: `DASH-17`, R1, 2 of 2

#### DASH-19: Import does not suggest the data source when the list of sources loads slowly
- Where: `/dashboards?create=import`; `ImportDialog.tsx`, `check.onSuccess` (`suggestMapping(result.sources, available)`)
- Steps: open Import on a slow connection, paste a file, Check before the sources are loaded
- Expected: the same source is chosen as soon as the list is there
- Actual: "Pick a data source" stays for every source, although the very same one exists
- Severity: low
- Cause: the suggestion is worked out once, from an empty list
- Proposed fix: derive the suggestion while drawing (chosen value, else suggestion), or wait for the list in Check. File: `ImportDialog.tsx`; the Grafana import has the same shape (only by reading)
- Proof: `DASH-19`, R2, 2 of 2

#### DASH-21: A double click on Import opens some other dashboard
- Where: `/dashboards?create=import`, Import; `ImportDialog.tsx`, `create.onSuccess` (`onClose()` before `navigate`)
- Steps: double-click Import (clicks 40 or 90 ms apart) with a quick server
- Expected: the imported dashboard opens
- Actual: the dialog is gone before the second click, which hits the row behind it: another dashboard opens. The import itself is stored once
- Severity: low
- Cause: the dialog closes first, the page changes later
- Proposed fix: navigate first and let the dialog go with the page. File: `ImportDialog.tsx`
- Proof: `DASH-21 ... on Import`, R2, 2 of 2 at both gaps (which dashboard opened was read from the picture)

#### DASH-25: Undo of a duplicated panel leaves a hole
- Where: edit mode; `DashboardPage.tsx:1760`, `dropPanel`
- Steps: two panels below each other; duplicate the upper one; Undo in the toast
- Expected: the layout from before
- Actual: the copy goes, but the panels it pushed down stay down, with an empty band between
- Severity: medium
- Cause: Undo only removes the copy; the places of the others are not put back
- Proposed fix: remember the places from before and put back those that did not change since; paste (1866) likewise. File: `DashboardPage.tsx`
- Proof: `DASH-25`, R2, 2 of 2; also found by the random series, seeds 11, 37, 41, 59, R1, 2 of 2

#### DASH-26: The lists of versions and dashboards vanish after one failed background read
- Where: `/dashboards/{id}/versions`, `/dashboards`; `VersionsPage.tsx:125`, `DashboardsPage.tsx:761`; `TrashPage.tsx:129` has the same shape (only by reading)
- Steps: open the list, the connection drops, on return the server answers 500
- Expected: the entries stay
- Actual: an error takes their place
- Severity: low
- Cause: as in DASH-3
- Proposed fix: as in DASH-3, one shared rule "error only without data". Files: the three pages
- Proof: `DASH-26`, R3, 2 of 2; `DASH-27`, R2, 2 of 2

### Checked and fine

- Random series on dashboard editing (move, resize, duplicate, delete, undo by toast, title, reload, discard, save), 8 seeds with 22 steps: apart from DASH-25, page and server agreed after every save, after discarding and after opening again. Seeds 11, 23, 37, 41, 59, 73, 97, 101
- The same with rows and a variable's label, 4 seeds with 16 steps: 5, 17, 29, 43
- Back, forward and reload in the middle of an edit keep the change; two tabs: the second save asks, "overwrite" stores
- A save sent while offline goes through once the connection is back
- Answers in the wrong order after two variable changes and after two time ranges: the last choice stays
- Restoring an old version; trash and restore; import of an exported model; a link shared in the organization opens for a viewer with its variable; a public link follows the dashboard, a snapshot stays as it was
- Two clicks 40 and 90 ms apart on Create make one dashboard

### Not proven

- Two clicks in the very same moment on Create make two dashboards, and on Save send a second request that ends in 409 (R1, 2 of 2). A hand is slower: with 40 ms between the clicks Create was fine, Save was not tried with a gap. A guard in the submit handler would still be cheap
- A row drag ended by `pointercancel` (touch, a system gesture) looks like a drop (`DashboardGrid.tsx:666`)
- "Save as" takes the stored folder, not one chosen but not yet saved (`DashboardPage.tsx`, `SaveAsDialog`)
- An annotation changed by someone else meanwhile: the dialog replaces the text just typed by the stored one (`AnnotationDialog.tsx`, `onError`); it says so, but the typed text is gone

### Not covered

- Redo: dashboard editing has none, only Undo in toasts
- Mouse dragging in the random series (keys only; an existing spec drags), adding a panel or a row in them, and changing variables other than by label
- Live mode beyond the existing spec; library panels in the browser; sharing of explorations; repeated panels; dashboard links; team spaces and folder rights; phone widths; German texts; Firefox and WebKit; Windows server

## Panels and steps

Lines at feebb6ac0. Specs on branch `check/bughunt-panels`, `ui/e2e/hunt/panels-*.hunt.ts`.
Runs: A = 52970351707 (forms, sweep), B = 52971569493 (data, sweep; its `forms` job does not count, see PANELS-8),
C = 52987084124 (pictures, freeze, random steps), D = 52989362153, E = 52990531413.

#### PANELS-1: Typing a threshold overwrites another threshold and loses it
- Where: panel editor, Thresholds (every panel type with thresholds); `ui/src/panels/fieldConfig/FieldConfigEditor.tsx:195-222`, `ui/src/panels/fieldConfig/fieldConfig.ts:219-245`
- Steps: a panel with a threshold at 80; add a step, type 50 over its value, save. Or with 50 (warning) and 80 (critical): type 120 over the 80.
- Expected: 50 and 80 are stored; 50 warning and 120 critical.
- Actual: 5 and 50 are stored, the 80 is gone, while the form shows 80 and 50. In the second case 1 critical and 120 warning are stored: the 50 is lost and the colours are swapped.
- Severity: high (wrong thresholds and colours stored without a sign)
- Cause: the stored options are parsed again on every render and parsing sorts the steps by value. As soon as the first typed digit changes the order, the row with this index is another step; the fields are uncontrolled and keyed by index, so the next digit goes into the wrong step.
- Proposed fix: sort only when the thresholds are used (drawing), not in the options handed to the editor, or keep a draft with ids in `ThresholdsEditor` and sort when the field is left (`fieldConfig.ts`, `FieldConfigEditor.tsx`).
- Proof: `PANELS-1 a threshold typed over a new step keeps the other steps`, `PANELS-1b editing one of three thresholds changes only that one`, run A, 2 of 2 each

#### PANELS-2: "Reset" of an override's option leaves the old number in the field
- Where: panel editor, Overrides; `ui/src/panels/fieldConfig/FieldConfigEditor.tsx` (reset chips, about line 660), `ui/src/panels/shared.tsx:124` (`defaultValue`)
- Steps: override with Decimals 3; press its reset.
- Expected: the field Decimals is empty.
- Actual: the preview uses the default again, the field still shows 3.
- Severity: medium
- Cause: `NumberField` is uncontrolled and does not notice a value changed from outside.
- Proposed fix: let `NumberField` keep its own text and take over the value when it changes from outside (`shared.tsx`). Also fixes PANELS-3, 4 and 12.
- Proof: `PANELS-2 resetting an override's option empties its field`, run A, 2 of 2

#### PANELS-3: A number above the maximum is stored as its first digits, without a word
- Where: every number option of a panel; `ui/src/panels/shared.tsx:126-140`
- Steps: Decimals (at most 10): type 15 and save. Table, rows per page (at most 1,000): type 2000 and save.
- Expected: an error at the field, or the largest allowed value.
- Actual: 1 and 200 are stored; the field shows 15 and 2000 and is not marked wrong.
- Severity: medium
- Cause: every key stroke in range is stored, one out of range is dropped silently, so the prefix stays.
- Proposed fix: mark the field and say the range while it is out of range; do not leave the prefix stored (`shared.tsx`).
- Proof: `PANELS-3 a number above the maximum is not stored as its first digits`, `PANELS-3b the table's rows per page above the maximum`, run A, 2 of 2 each

#### PANELS-4: XY chart: typing the largest point size changes the smallest one unseen
- Where: panel editor, XY chart; `ui/src/panels/xy/index.tsx:254-266`
- Steps: sizes 3 to 9; type 12 as the largest size, save.
- Expected: 3 to 12.
- Actual: 1 to 12 is stored; the form still shows 3.
- Severity: medium
- Cause: the first digit "1" is taken as the largest size and pulls the smallest down to 1; the field of the smallest size does not follow (PANELS-2).
- Proposed fix: adjust the other bound only when the field is left (`xy/index.tsx`).
- Proof: `PANELS-4 the largest point size leaves the smallest alone`, run A, 2 of 2

#### PANELS-5: Time series over rows in falling time order shows wrong values in tooltip, legend and readout
- Where: time series panel; `ui/src/panels/timeseries/series.ts:170` (`nearestIndex`), `ui/src/panels/timeseries/ChartShell.tsx:219`
- Steps: a query with `ORDER BY ts DESC` (newest first); values rise from 10 to 69. Move the pointer over the chart.
- Expected: the same values as with `ORDER BY ts`: 25 and 50 at the two places tested, Last = 69.
- Actual: the line is drawn right, but the tooltip says 69 and 10 at these places, the legend says Last = 10, and the keyboard readout starts with 69 and ends with 10. No hint that the order is the reason.
- Severity: high (wrong values under a right picture)
- Cause: the search for the nearest time assumes rising times; the series are not sorted.
- Proposed fix: sort each series by time when it is built, or show the hint the trend panel has for falling X (`timeseries/series.ts`).
- Proof: `PANELS-5 a time series over rows in falling time order reads out like the rising one`, run D, 2 of 2

#### PANELS-6: Table: a column filter does not find the text the cell shows
- Where: table panel with column filters; `ui/src/panels/table/index.tsx:306` (`parseFilter`)
- Steps: type the text of a cell into its column's filter: `1,234.5` or `3/1/26, 10:00:00 AM`; in German `1.234,5` or `01.03.26, 10:00:00`.
- Expected: the row stays.
- Actual: the table is empty.
- Severity: medium
- Cause: the filter compares with the raw value, not with the shown text or a number in the person's format.
- Proposed fix: match the displayed text as well, and read numbers in the person's language (`table/index.tsx`).
- Proof: `PANELS-6 a column filter finds the text the cell shows (en)` and `(de)`, run A, 2 of 2 each

#### PANELS-7: Histogram with a decimal bucket size counts values in the wrong bucket
- Where: histogram panel; `ui/src/panels/histogram/index.tsx` (`Math.floor((v - low) / size)`)
- Steps: values 0.1, 0.2, 0.3, 0.3, 0.4, 0.5, 0.6, 0.6, 0.6, 0.7; bucket size 0.1.
- Expected: 1, 1, 2, 1, 1, 3, 1.
- Actual: 1, 3, 0, 1, 1, 4, 0: the bucket 0.3 to 0.4 is empty although two values are 0.3.
- Severity: high (wrong counts)
- Cause: rounding of the division (0.2 / 0.1 is 1.9999...).
- Proposed fix: nudge the quotient to the nearest whole number within a small tolerance (`histogram/index.tsx`).
- Proof: `PANELS-7 a histogram with bucket size 0.1 counts each value in its bucket`, run A, 2 of 2

#### PANELS-8: Numbers that lie very close together freeze the browser tab, also 0.3 next to 0.1 + 0.2
- Where: time series and XY chart; `ui/src/panels/timeseries/series.ts:191-203` (`niceTicks`), used by `axis.ts` and `axisScale.ts`
- Steps: open a dashboard with a time series over the two values 0.3 and 0.30000000000000004 (0.1 + 0.2, an ordinary rounding rest of sums), or over 1.7e18 and 1.7e18 + 256 (time stamps in nanoseconds, long ids).
- Expected: a flat line.
- Actual: the page hangs for many seconds while memory fills. For 0.3 it ends (once within 15 s, once later) in "This panel could not be drawn"; the large numbers did not answer within 15 s in any try.
- Severity: high (page unusable, on every refresh again)
- Cause: the step between two ticks is smaller than the distance of two neighbouring numbers, so `tick += step` never moves on and the loop adds ticks until the array is full (`RangeError: Invalid array length`).
- Proposed fix: count the ticks by a whole number with an upper limit, and treat a range below the precision of the numbers as one value (`series.ts`).
- Proof: `PANELS-8 a time series of very large, close numbers does not freeze the page`, `PANELS-8b ... in the xy chart ...`, run A, 2 of 2 each; `PANELS-8c 0.3 and 0.1 + 0.2 in one time series do not freeze the page`, run C, 2 of 2. The bar chart is fine (run A). In run B the frozen pages starved the whole `forms` job, so its results are not used.

#### PANELS-9: Very small numbers are shown as 0
- Where: table, stat, gauge, bar gauge, pie legend; `ui/src/panels/frame.ts:189`
- Steps: show 0.0000001 without a decimals option.
- Expected: the number, or 1E-7.
- Actual: "0", next to a chart whose axis reads 0.0000001.
- Severity: medium
- Cause: at most six decimals, also when nothing else is left.
- Proposed fix: significant digits for values below 0.000001 (`frame.ts`).
- Proof: `PANELS-9 a very small number is not shown as 0`, run A, 2 of 2

#### PANELS-10: Step fields: deleting a number and typing a new one gives another number
- Where: panel editor and Explore, steps (Limit, rows); `ui/src/analysis/stepFields.tsx:31-66`
- Steps: Limit step with 10 rows; delete with Backspace, type 25.
- Expected: 25.
- Actual: 125.
- Severity: medium
- Cause: the empty field is turned into the minimum 1 at once, so the typing goes on behind this 1.
- Proposed fix: keep the typed text while the field has the focus and clamp when it is left (`stepFields.tsx`).
- Proof: `PANELS-10 clearing a step's number and typing a new one gives the new one`, run A, 2 of 2

#### PANELS-11: A date unit does nothing on a time column
- Where: panel editor, table, Unit of a time column; `ui/src/panels/fieldConfig/fieldConfig.ts` (`displayValue`)
- Steps: override for the time column with the ISO date unit.
- Expected: 2026-03-01.
- Actual: unchanged, 3/1/26, 10:00:00 AM.
- Severity: low
- Cause: units are applied to number fields only.
- Proposed fix: apply the date units to time fields, or do not offer units for them (`fieldConfig.ts`).
- Proof: `PANELS-11 an override's date unit shows on a time column`, run A, 2 of 2

#### PANELS-12: Map: after moving a layer the size fields show the other layer's numbers
- Where: panel editor, map, layers; `ui/src/panels/map/MapEditor.tsx:59`
- Steps: two point layers with different sizes, the second 12 to 28; move the first one down.
- Expected: the layer now first shows 12 to 28.
- Actual: it shows the sizes of the other layer; typing there changes a layer whose real values are not seen.
- Severity: medium
- Cause: layers are keyed by position and the number fields keep their old text.
- Proposed fix: a stable key per layer, or PANELS-2's fix (`MapEditor.tsx`, `shared.tsx`).
- Proof: `PANELS-12 moving a map layer moves its sizes in the form`, run B, 2 of 2

#### PANELS-17: Percentiles typed as "90,99" become one percentile, 90.99
- Where: steps, Reduce, percentiles; `ui/src/analysis/StepsEditor.tsx:2042-2074`
- Steps: English interface, type `90,99`.
- Expected: p90 and p99.
- Actual: one column p90.99 with a plausible but unwanted value.
- Severity: low
- Cause: a comma without a space is read as a decimal mark in every language.
- Proposed fix: read it as a decimal mark only in languages that write it so, or show the values read as chips (`StepsEditor.tsx`).
- Proof: `PANELS-17 percentiles written as 90,99 are two percentiles`, run B, 2 of 2

#### PANELS-18: Map of documents is empty when the first document has no coordinates
- Where: map panel over documents; `ui/src/panels/map/points.ts:401, 512`
- Steps: four documents, three with `lat` and `lon`, the first without.
- Expected: "3 of 4 rows on the map".
- Actual: "No place found. None of the 4 rows has coordinates". With the same gap in the last document three are drawn.
- Severity: high (data there, map empty, false statement)
- Cause: the place fields are looked for among the keys of the first document only.
- Proposed fix: use the keys of all (sampled) documents (`map/points.ts`).
- Proof: `PANELS-18 a map places the documents that have coordinates though the first has none`, run B, 2 of 2

#### PANELS-19: Text panel: a numbered list with blank lines shows 1. 1. 1.
- Where: text panel, handbook-like texts; `ui/src/components/markdown.tsx` (lists in `markdown`)
- Steps: Markdown `1. one`, blank line, `2. two`, blank line, `3. three`.
- Expected: 1, 2, 3.
- Actual: 1, 1, 1.
- Severity: medium
- Cause: a blank line ends the list, every point becomes its own list, and the typed number is dropped.
- Proposed fix: go on with the list over single blank lines and set `start` from the first number (`markdown.tsx`).
- Proof: `PANELS-19 a numbered list with blank lines between its points counts on`, run C, 2 of 2

#### PANELS-20: Histogram with small counts: the count axis reads 0, 0, 1, 1, 1
- Where: histogram panel; `ui/src/panels/histogram/index.tsx` (`number` with no decimals, `ValueAxisMarks`)
- Steps: a histogram whose highest bucket holds 1 value.
- Expected: lines at whole counts, each named once.
- Actual: five evenly spaced lines named 0, 0, 1, 1, 1. With a highest count of 10 the lines at 2.5 and 7.5 are named 3 and 8 (seen in a picture of run A).
- Severity: medium (wrong axis)
- Cause: the axis picks fractional steps and the labels are rounded.
- Proposed fix: whole steps of at least 1 for counts (`histogram/index.tsx`, `barAxis`).
- Proof: `PANELS-20 a histogram's count axis names each line with its own count`, run C, 2 of 2

#### PANELS-21: Heatmap: row names lose the minus sign or first digit at the left edge
- Where: heatmap panel; `ui/src/panels/heatmap/index.tsx` (`AXIS_LEFT = 96`, names cut to 16 characters)
- Steps: values from -200,000 to -141,000.
- Expected: `-200,000` readable, or shortened as a whole.
- Actual: the name stands up to 6 px outside of the drawing, so the minus is gone and it reads "200,000 - -194...".
- Severity: medium (reads as another number)
- Cause: a fixed width of 96 px, and shortening by count of characters instead of measured width.
- Proposed fix: measure the names as the other axes do, or use short numbers (200 k) (`heatmap/index.tsx`).
- Proof: `PANELS-21 a heatmap's row names keep their first digits`, run C, 2 of 2 (positive numbers of six digits fit)

#### PANELS-22: Gauge cuts long numbers on both sides: 21,474,836,480 reads "1,474,836,48"
- Where: gauge panel; `ui/src/panels/gauge/index.tsx:111`, `ui/src/panels/viz.css:477`
- Steps: a gauge with 1,234,567,890 and 21,474,836,480 without a unit.
- Expected: the whole number, smaller if need be, as the stat panel does.
- Actual: the number runs over the ring and is cut at both ends without a sign.
- Severity: high (a wrong number is read)
- Cause: a fixed font size, no fitting to the ring.
- Proposed fix: fit the size to the inner width of the ring, or shorten the number (`gauge/index.tsx`, `measure.ts`).
- Proof: `PANELS-22 a gauge shows the whole number`, run C, 2 of 2

#### PANELS-24: XY chart cuts the points at its edges in half
- Where: XY panel; `ui/src/panels/xy/XYChart.tsx:329` (clip at the plot), axis bounds without room
- Steps: any XY chart whose smallest or largest value is a round number; or a single row.
- Expected: whole points.
- Actual: points on the edge are cut by half, one in a corner to a quarter; with one row this quarter dot in the corner is all there is to see.
- Severity: low (medium with one row)
- Cause: the axis ends at the value itself and the drawing is clipped there.
- Proposed fix: widen the clip by the point size, and give a single value room on both sides (`XYChart.tsx`).
- Proof: `PANELS-24 an XY chart draws the points at its edges whole`, run C, 2 of 2

#### PANELS-25: Last names of the lower axis are cut at the right edge
- Where: status history (`ui/src/panels/state/index.tsx`, `TimeAxis`), histogram (`ui/src/panels/histogram/index.tsx`, bucket names)
- Steps: status history over several hours; histogram up to 6,900,000.
- Expected: whole names, or none, as the heatmap does.
- Actual: "2:00 P" without its M (20 px cut); "6,900,000" loses 20 px, "200" its last digit in part.
- Severity: medium for the histogram (digits missing), low for the time
- Cause: names are centred on the last mark without room to its right.
- Proposed fix: the heatmap's rule for the last name (`TIME_LABEL_OVERHANG`) in both (`state/index.tsx`, `histogram/index.tsx`).
- Proof: `PANELS-25 the last names of the axes are whole`, run C, 2 of 2

#### PANELS-26: Pie chart of negative numbers says "No number fields in the result"
- Where: pie chart; `ui/src/panels/piechart/index.tsx:258, 270, 425`
- Steps: names with negative numbers.
- Expected: a sentence that a pie needs numbers above zero.
- Actual: "No number fields in the result.", which is not true and sends people to the query.
- Severity: low
- Cause: values of 0 and below are skipped; the empty state has only this one reason.
- Proposed fix: an own reason for it (`piechart/index.tsx`, catalogs).
- Proof: `PANELS-26 a pie over negative numbers does not say that there are no numbers`, run C, 2 of 2

#### PANELS-27: A graph of 17 nodes says "More than 2,000 nodes or 8,000 edges"
- Where: network panel with Group = label; `ui/src/panels/graph/GraphPanelBody.tsx:3360`
- Steps: small graph, choose grouping by label in the form.
- Expected: "Nodes are grouped by label."
- Actual: "17 nodes, 16 edges" and right below "More than 2,000 nodes or 8,000 edges: nodes are grouped by label."
- Severity: low
- Cause: the sentence hangs on "there are groups", not on the automatic grouping.
- Proposed fix: own sentence when the grouping was chosen (`GraphPanelBody.tsx`, catalogs).
- Proof: `PANELS-27 a small graph grouped by choice does not say it has more than 2,000 nodes`, run C, 2 of 2

### Checked and fine
- Every option of the form changed once, saved, opened again, form equal to before; and changed to another type and back without loss: time series, stat, gauge, bar gauge, bar, table, pie, histogram, XY, trend, heatmap, state timeline, status history, text (no switch), documents, document, distribution, schema, map, path. One run. In network and hierarchy the only differences were number fields the test had filled with text; the form marks these as wrong. The heatmap's colour scale differed after opening again; its time buckets move with "last 6 hours".
- 45 random changes, saved and opened again: time series (seed 4711), bar (4712), table (4713), pie (4714), XY (4715), map (4716), 2 of 2 each.
- 14 panel types over empty, one row, all null, partly null, negative, huge, tiny, equal, duplicate names, very long names, mixed types and gaps: no NaN, Infinity or undefined, no page error.
- Steps with an error in the middle: later ones wait, removing it runs them. CSV after sort and limit equals the table. Ticks on both clock changes (Europe/Berlin) stand right. The table footer's date follows the regional format.

### Not proven
- PANELS-23: a trend over one row draws nothing: grid and legend, no point (a time series shows a dot). It is plain in the pictures of runs C and D, and the code draws a path with a single "move to" (`ui/src/panels/timeseries/SvgTimeSeriesChart.tsx`, `linePath`), but the test is green in runs D and E because it counts the invisible area under the point. Medium if confirmed. Proven by a unit test that counts points, and fixed in #1087 (9a032e535).

### Not covered
- Undo and redo (the panel editor has none for options; the dashboard's undo belongs to DASH), links, repeat and own time of a panel, colour pickers.
- Logs panel and `ui/src/logs`, traces, data tables of graph results, saving as a picture: read only or not tested in the browser. Projections of documents and graphs, reordering of steps: only read. Names that are null or empty: that query failed in the test, so nothing is said about them.
- Number of rows, NaN from a source other than SQLite, phones, Firefox and WebKit.

## Explore, data sources, plugins, AI

Base: feebb6ac0. Branch `check/bughunt-data`, commits 58daa3880 to fa4fb4cb3. All proofs come from one run, 52971332571
(DATA-26: 52973253430), with `--repeat-each 2`; "2 of 2" means both repeats were red with the same message. Lines are lines at feebb6ac0.

#### DATA-10: Another data source opened from the search palette keeps the form of the one before
- Where: `/data-sources/:id`; `ui/src/features/datasources/DataSourceEdit.tsx:89` (no key), `:118`, `:407-408`
- Steps: Open source A's page, then open source B through the search palette (Ctrl+K). B was open before in this session. Change the name and save.
- Expected: B's settings in the form; only B's name changes.
- Actual: The heading names B, the form holds A's settings (a). Saving the rename writes A's host into B (b). A's "Connected" stands on B's page although B was never tested and cannot connect (c).
- Severity: high (a source silently points at another database)
- Cause: The route component stays mounted when only the id changes. `EditDataSource` keeps `formKey`, `base`, `health`, `draft` and `dirty` of A.
- Proposed fix: `key={datasourceId}` on `EditDataSource` in `EditDataSourcePage` (`DataSourceEdit.tsx`).
- Proof: `DATA-10a`, `DATA-10b`, `DATA-10c`, run 52971332571, 2 of 2 each

#### DATA-1: Back and Forward between saved analyses throw away unsaved changes without a question
- Where: `/explore?analysis=…`; `ui/src/shell/useLeaveGuard.tsx:32`, `ui/src/features/explore/ExplorePage.tsx:485`, `:664`, `:750`
- Steps: Open analysis A, open analysis B, change B's query, press Back. Or: open A, change it, click "Explore" in the breadcrumb, then Back.
- Expected: The question about unsaved changes, or the changed query stays.
- Actual: The editor holds A's stored query; the changed text is gone.
- Severity: high (typed work lost)
- Cause: The leave guard blocks only when the path changes. Here only `?analysis=` changes, and `load()` replaces the editor.
- Proposed fix: Let the guard also block when `analysis` changes to another id and the editor is dirty; without an open analysis, count a query that differs from the last loaded one as dirty (`useLeaveGuard.tsx`, `ExplorePage.tsx`).
- Proof: `DATA-1`, `DATA-1b`, run 52971332571, 2 of 2 each

#### DATA-22: "Add to dashboard" adds to a dashboard the field does not show
- Where: `/explore`, dialog; `ui/src/features/explore/AddToDashboardDialog.tsx:60`, `:135`, `:191`
- Steps: Choose a dashboard, then type another search so it leaves the list. The field shows "Choose a dashboard". Submit.
- Expected: "Choose a dashboard" as a field error, nothing is added.
- Actual: The panel is saved into the dashboard chosen before.
- Severity: high (another dashboard is changed unseen)
- Cause: `dashboardId` stays when `choices` no longer holds it.
- Proposed fix: Keep the chosen dashboard in the options while it is chosen, or clear `dashboardId` when it leaves the list (`AddToDashboardDialog.tsx`).
- Proof: `DATA-22`, run 52971332571, 2 of 2

#### DATA-14: What is typed while a data source is being saved is thrown away
- Where: `/data-sources/:id`; `ui/src/features/datasources/DataSourceEdit.tsx:132-136`, `:176`
- Steps: Change the name, save on a slow connection, go on typing before the answer.
- Expected: The later text stays and counts as unsaved.
- Actual: The form is built anew from the answer; the later text is gone without a word.
- Severity: high (typed work lost)
- Cause: `startFrom` bumps `formKey` after every save.
- Proposed fix: Lock the fields while the save runs, or rebuild only when the form still equals what was sent (`DataSourceEdit.tsx`, `DataSourceForm.tsx`).
- Proof: `DATA-14`, run 52971332571, 2 of 2

#### DATA-15: Closing the conflict question with Escape loads the stored version over the typed one
- Where: `/data-sources/:id`; `ui/src/features/datasources/DataSourceForm.tsx:508`
- Steps: A colleague saves the source while you edit it. Save, then press Escape in "changed meanwhile".
- Expected: The question closes, the typed text stays.
- Actual: The stored version replaces everything typed.
- Severity: high (typed work lost)
- Cause: `onClose={onLoadStored}`.
- Proposed fix: A close of its own that only drops the conflict (`DataSourceForm.tsx`, `DataSourceEdit.tsx`).
- Proof: `DATA-15`, run 52971332571, 2 of 2

#### DATA-11: After a refused save the page is left without a question
- Where: `/data-sources/:id`; `ui/src/features/datasources/DataSourceForm.tsx:986`
- Steps: Give a source a name that is taken, save (refused), click another menu entry.
- Expected: "Leave without saving?", as before the save.
- Actual: The page is left, the changes are gone.
- Severity: medium
- Cause: `submit()` calls `setDirty(false)` before the server answered.
- Proposed fix: Clear it on success only (`DataSourceForm.tsx`, `DataSourceEdit.tsx`).
- Proof: `DATA-11` (control in the test: the question appears before the save), run 52971332571, 2 of 2

#### DATA-13: A filled form for a new data source is left without a question
- Where: `/data-sources/new?kind=…`; `ui/src/features/datasources/DataSourceForm.tsx:240`
- Steps: Fill in the form, click another menu entry.
- Expected: The question the edit page asks.
- Actual: Everything typed is gone.
- Severity: medium
- Cause: `useLeaveGuard` is used in `DataSourceEdit.tsx:129` only.
- Proposed fix: The same guard in `NewDataSource`, released after creating (`DataSourceForm.tsx`).
- Proof: `DATA-13`, run 52971332571, 2 of 2

#### DATA-16: A connection string with a password cannot be typed by hand
- Where: `/data-sources/new?kind=postgres`, "Connection string"; `ui/src/features/datasources/DataSourceForm.tsx:1365-1382`
- Steps: Type `postgres://reader:secret@db.example.test:5433/warehouse` key by key.
- Expected: Host `db.example.test`, port 5433, database `warehouse`.
- Actual: After the first letter of the host the box is rewritten with the masked password and the default port; the rest lands behind it (`…@d:5432b.example.test:5433/warehouse`). The fields are wrong. Pasting works.
- Severity: medium
- Cause: `read()` replaces the text as soon as it parses with a password.
- Proposed fix: Mask on blur or on paste, not while typing (`DataSourceForm.tsx`).
- Proof: `DATA-16`, run 52971332571, 2 of 2

#### DATA-18: A slow test of old settings shows as the test of the new ones
- Where: `/data-sources/:id`; `ui/src/features/datasources/DataSourceEdit.tsx:217-235`, `:434`
- Steps: Press "Test", change a setting before the answer.
- Expected: No result for settings that were not tested.
- Actual: "Connected in 7 ms" stands below the changed settings.
- Severity: medium
- Cause: `testForm.reset()` does not stop the running request; its `onSuccess` still sets `draft`.
- Proposed fix: Ignore an answer whose settings are not the form's anymore, or abort the request on edit (`DataSourceEdit.tsx`).
- Proof: `DATA-18`, run 52971332571, 2 of 2

#### DATA-12: A failed test stays when another kind of source is chosen
- Where: `/data-sources/new`; `ui/src/features/datasources/DataSourceForm.tsx:283`
- Steps: Test a PostgreSQL form (fails), "Change kind", choose SQLite.
- Expected: "Not tested yet".
- Actual: The empty SQLite form says "The connection failed. Cannot connect to 127.0.0.1:1 …".
- Severity: medium
- Cause: The mutations `test` and `create` live above the form keyed by kind and are not reset.
- Proposed fix: Reset both when the kind changes, or key the whole part by kind (`DataSourceForm.tsx`).
- Proof: `DATA-12`, run 52971332571, 2 of 2

#### DATA-3: "Take into the query" puts the query of the source before into the one chosen now
- Where: `/explore`; `ui/src/features/explore/ExplorePage.tsx:2284-2293`
- Steps: Run a query with a group step on source A. Switch to source B, write a query there, press the button that folds the step into the query.
- Expected: B's query stays, or the button is off until B ran.
- Actual: A's query replaces the one written for B and runs on B at once. (An Undo toast is offered.)
- Severity: medium
- Cause: `StepsQuery` gets `submitted?.query` with the kind of the source chosen now; `applyGuideQuery` writes to and runs on the chosen source.
- Proposed fix: Offer it only while `submitted.datasourceId === datasource.id` (`ExplorePage.tsx`).
- Proof: `DATA-3`, run 52971332571, 2 of 2

#### DATA-2: After switching the source, panel and export are named after the wrong source
- Where: `/explore`; `ui/src/features/explore/ExplorePage.tsx:2338`, `:2361`
- Steps: Run a query on source A, choose source B without running, "Add to dashboard" or "Export".
- Expected: Names of A, whose rows are shown and used.
- Actual: The panel title offered and the export's title say B; the content is A's.
- Severity: medium
- Cause: The titles use `datasource.name` (chosen now), the data uses `submitted`.
- Proposed fix: The name of the source of `submitted` (`ExplorePage.tsx`).
- Proof: `DATA-2a`, `DATA-2b`, run 52971332571, 2 of 2 each

#### DATA-4: A shared link of a saved analysis loses the time range on screen
- Where: `/explore?analysis=…`; `ui/src/features/explore/ExplorePage.tsx:911-918`
- Steps: Open an analysis saved without a time range, choose "Last 7 days", copy the link, open it.
- Expected: Last 7 days.
- Actual: Last hour.
- Severity: medium (the reader sees other data than the sender)
- Cause: The range does not count as a change for such an analysis, and the short link carries only the id.
- Proposed fix: Use the full link when the range differs from what the analysis opens with, or add the range to the short one (`ExplorePage.tsx`, `share.ts`).
- Proof: `DATA-4`, run 52971332571, 2 of 2

#### DATA-7: A query loaded from the history replaces an unrun draft with no way back
- Where: `/explore`; `ui/src/features/explore/ExplorePage.tsx:2245`
- Steps: Write a query without running it, click an entry in the history.
- Expected: Undo, as after a query from the guide.
- Actual: No Undo toast, and Ctrl+Z does nothing. The draft was never run, so the history does not have it.
- Severity: medium (typed work lost)
- Cause: `loadEntry` offers no undo and builds a new editor with an empty undo history.
- Proposed fix: The toast of `applyGuideQuery` for history entries too (`ExplorePage.tsx`).
- Proof: `DATA-7`, run 52971332571, 2 of 2

#### DATA-8: Without a network nothing is sent and nothing is said, even when the server is reachable
- Where: `/explore`, and by its cause every page; `ui/src/app/app.tsx:80-94`
- Steps: (a) Go offline, run a query. (b) Go offline, save. (c) The browser reports "offline" while the server (localhost) still answers; run a query.
- Expected: (a, b) An error with a retry. (c) The query runs.
- Actual: (a) "Loading…" with no word for as long as it lasts. (b) Save stays grey without a word. (c) The query is never sent.
- Severity: medium; (c) stops a Kalzit on the same machine or on an isolated network whenever the browser believes to be offline
- Cause: TanStack Query's default `networkMode: "online"` pauses requests while `navigator.onLine` is false.
- Proposed fix: `networkMode: "always"` for queries and mutations in the default options (`app.tsx`), so a failed request ends in the existing error texts.
- Proof: `DATA-8a`, `DATA-8b`, `DATA-8c`, run 52971332571, 2 of 2 each. (c) sets the browser's offline event by hand and checks that the server answers.

#### DATA-9: The query being written is gone when the session ends
- Where: `/explore?analysis=…`; `ui/src/features/explore/ExplorePage.tsx` (state only in memory)
- Steps: Change a query, let the session end, press Run, sign in again.
- Expected: Back on the page with the changed query, or a warning before it is dropped.
- Actual: Back on the page with the stored query; the changes are gone.
- Severity: medium
- Cause: The way to the sign-in page drops the page's state, and nothing keeps the draft.
- Proposed fix: Keep the unsaved query for this tab and this person until it is saved or discarded, or sign in again in a dialog over the page. What may be kept in the browser needs a decision.
- Proof: `DATA-9`, run 52971332571, 2 of 2

#### DATA-25: Text typed while "Open as pattern" is working is replaced
- Where: `/explore` with a graph source; `ui/src/features/datasources/editors/GraphModes.tsx:86-95`
- Steps: Write Cypher, press "Open as pattern", go on typing before the answer.
- Expected: The new text stays.
- Actual: The pattern of the old text replaces it.
- Severity: medium (typed work lost, only with a slow answer)
- Cause: `openAsPattern` applies the answer without checking that the text is still the one it sent.
- Proposed fix: Drop the answer when the text changed (`GraphModes.tsx`).
- Proof: `DATA-25` (answer delayed by 3 s), run 52971332571, 2 of 2

#### DATA-23: The count of matches stays beside another pattern
- Where: `/explore` with a graph source, pattern; `ui/src/features/graphPatterns/PatternBuilder.tsx:191`, `:492`
- Steps: Pattern "Customer", "Count matches" (5), change the type to "Order" (8 in the source).
- Expected: The count goes away.
- Actual: "5 matches in all" stands beside the orders.
- Severity: medium (wrong number)
- Cause: `counted` is not cleared when the pattern changes; a late answer lands on the changed pattern the same way.
- Proposed fix: Keep the pattern and values with the count and show it only while they are the same (`PatternBuilder.tsx`).
- Proof: `DATA-23`, run 52971332571, 2 of 2

#### DATA-24: Without a schema only one label can be typed
- Where: `/explore` with a graph source whose schema cannot be read, pattern; `ui/src/features/graphPatterns/ElementPanel.tsx:155` (the edge types at `:413` read the same way)
- Steps: Add a node, type `Person, Company` as its type.
- Expected: Two labels, as the hint says ("Several labels mean one of").
- Actual: `PersonCompany`; the comma disappears as it is typed.
- Severity: medium
- Cause: The field shows `labels.join(", ")` of the text split at commas, so a comma at the end is always dropped.
- Proposed fix: Keep the text as typed and split it for the pattern only (`ElementPanel.tsx`).
- Proof: `DATA-24` (nodes; edges by reading), run 52971332571, 2 of 2

#### DATA-30: A follow-up typed while the first answer runs is thrown away
- Where: `/ask`; `ui/src/features/ai/chat/AskPage.tsx:135`, `:246`
- Steps: Ask the first question of a new chat, type the next one while the answer comes.
- Expected: The text stays.
- Actual: The field is empty once the answer is complete.
- Severity: medium (typed work lost)
- Cause: The new chat's id goes into the address, which changes the key of `AskChat` and builds it anew.
- Proposed fix: Hand the draft over like the reading place, or keep the key for a chat this page created (`AskPage.tsx`).
- Proof: `DATA-30` (mocked answers), run 52971332571, 2 of 2

#### DATA-31: A refused question overwrites what was typed since
- Where: `/ask`; `ui/src/features/ai/chat/AskPage.tsx:373`
- Steps: Send a question the server refuses, type something else before the refusal arrives.
- Expected: The new text stays.
- Actual: The refused question replaces it.
- Severity: low
- Cause: `setDraft(question)` without looking at the field.
- Proposed fix: Put it back only into an empty field (`AskPage.tsx`).
- Proof: `DATA-31` (mocked answers), run 52971332571, 2 of 2

#### DATA-32: The AI summary of an old result stands beside the new result
- Where: `/explore`; `ui/src/features/ai/ExploreAi.tsx:229-257`
- Steps: Run a query, "Summarize", run another query.
- Expected: The summary goes away or says which run it belongs to.
- Actual: "Summary of the result" still tells about the result before.
- Severity: medium (wrong statement about the data shown)
- Cause: The call is not reset when `run` changes.
- Proposed fix: Tie the card to the run it was asked for (`ExploreAi.tsx`).
- Proof: `DATA-32` (mocked answers), run 52971332571, 2 of 2

#### DATA-33: A passed provider test stays for an address that was never tested
- Where: `/admin/server/ai`, provider dialog; `ui/src/features/ai/admin/ProviderDialog.tsx:153`, `:641`
- Steps: Test a provider (passes), type another base URL.
- Expected: The result goes away.
- Actual: "Connection OK … Data sent to this provider goes to" the new, untested host.
- Severity: medium
- Cause: `testResult` is not cleared on edit, and the text reads the host from the field.
- Proposed fix: Clear it when a field the test used changes (`ProviderDialog.tsx`).
- Proof: `DATA-33` (mocked answers), run 52971332571, 2 of 2

#### DATA-20: The search of saved analyses comes back after it was cleared by the menu
- Where: `/explore/saved?q=…`; `ui/src/features/analyses/AnalysesPage.tsx:165-178`
- Steps: Search, then click "Saved" in the menu.
- Expected: All saved analyses.
- Actual: The old search returns to the address and the list stays filtered.
- Severity: low
- Cause: The local `query` is not read again from the address; the effect writes the old one back.
- Proposed fix: Take over `search.q` when it changes from outside (`AnalysesPage.tsx`).
- Proof: `DATA-20`, run 52971332571, 2 of 2

#### DATA-21: An Undo of "Move to trash" that fails says nothing
- Where: `/explore/saved`; `ui/src/features/analyses/AnalysesPage.tsx:567`, `:624`
- Steps: Move an analysis to the trash, press Undo, the server refuses.
- Expected: An error.
- Actual: Nothing; the analysis stays in the trash.
- Severity: medium (action silently not done)
- Cause: `restore` has no `onError`.
- Proposed fix: The error toast the other actions use (`AnalysesPage.tsx`).
- Proof: `DATA-21` (refusal mocked), run 52971332571, 2 of 2

#### DATA-6: "This analysis cannot be opened here" stays above a query that works
- Where: `/explore`; `ui/src/features/explore/ExplorePage.tsx:445`, `:1565`
- Steps: Open an analysis whose source is gone, click "Explore" in the menu, choose another source, run a query.
- Expected: The message goes away.
- Actual: It stays above the result.
- Severity: low
- Cause: `loadError` is cleared only when another analysis or link is loaded.
- Proposed fix: Clear it when the address changes and when a query runs (`ExplorePage.tsx`).
- Proof: `DATA-6`, run 52971332571, 2 of 2

#### DATA-5: A saved analysis opened again shows and runs its old version first
- Where: `/explore?analysis=…`; `ui/src/features/explore/ExplorePage.tsx:745-753`
- Steps: Open an analysis, go elsewhere in Kalzit, someone saves a new version, open it again.
- Expected: The version stored now.
- Actual: The old version from the cache is loaded and run; a notice offers "Load the new version".
- Severity: low (the notice is there)
- Cause: `load()` takes the cached answer before the request for the current one is back.
- Proposed fix: Wait for the fresh answer when opening by address (`ExplorePage.tsx`).
- Proof: `DATA-5`, run 52971332571, 2 of 2

#### DATA-26: Enter and then Tab in the catalog's address shows a conflict nobody caused
- Where: `/admin/server/plugins#catalog`; `ui/src/features/plugins/CatalogTab.tsx`, `saveUrl` and the field's `onBlur`
- Steps: Type an https address, press Enter, leave the field before the answer is there (1.2 s in the test).
- Expected: The address is saved once.
- Actual: It is saved (200), sent again on the old version (409), and the page says "Enter an https:// address without user name or password." and "Someone else saved a newer version in the meantime".
- Severity: medium (a stored change is reported as refused, with two wrong reasons)
- Cause: Enter and blur both call `saveUrl`, which does not look at a save under way; every error without a reason is shown as an invalid address.
- Proposed fix: Do nothing while the same value is being saved, and show the address error only for a validation error (`CatalogTab.tsx`).
- Proof: `DATA-26`, run 52973253430, 2 of 2

### Checked and fine

- Random steps in Explore: seeds 4100 to 4107, 40 steps each (type, run, history, save, open, source, time range, undo, redo, back, forward, reload; answers delayed at random), 2 of 2 green. The result always belonged to the last query sent, the heading to the address, the "Changed" mark to what is stored. Adding analysis steps was not among the random steps.
- A slow answer of source A never lands under source B (`DATA-C1`).
- A double click on Save makes one analysis, and typing during a save in Explore stays (`DATA-C2`).
- Two tabs on one analysis: the second save asks (`DATA-C3`).
- Whole tasks: PostgreSQL form with a failing test, secret kept, re-entered after the host moved, trash and undo (`DATA-C4`); MongoDB with a wrong and a right password, edit, query (`DATA-C6`); Neo4j, a table source in between, back (`DATA-C7`).
- Neo4j from the form: a wrong and a right password, an edit that keeps it, trash and undo (`DATA-C9`, run 52973253430).
- Access to one source given in its dialog lets a viewer use it in Explore, and taking it back closes Explore for them (`DATA-C10`, run 52973253430).
- The catalog's refresh interval changes at once and Undo brings it back (`DATA-C11`, run 52973253430).
- A file source from the form: test, create, a wrong path refused, edit, a result in Explore, trash and undo (`DATA-C8`, run 52974391416).
- Plugin page and catalog open and go back, with mocked answers (`DATA-C5`).
- A double click on Restore in the trash of data sources (`DATA-19`).
- Ctrl+Z after applying an AI draft (`DATA-34`).

### Not proven

- A password typed before is cleared when the connection string is edited: a comment in the code says this is meant (`DataSourceForm.tsx:1105`), so it is no finding.
- "Delete selected" in the chat history also deletes chosen chats hidden by a search: by reading only; the question names the number.
- The limit field of a pattern shows an invalid number as invalid, but the query runs with the last valid one: by reading only.

### Not covered

- Cancelling a query: Explore has no cancel button; only a new run replacing a running one was tested.
- Rights per source: one person with "query" only; not teams, roles or the levels edit and admin.
- The trash of a MongoDB source.
- Installing, approving and removing plugins, trusted keys and app pages: read in part, not driven in the browser.
- TigerGraph, Memgraph, Loki, InfluxDB, Graphite, Redis and trace editors: read in part, not driven.
- Windows, Firefox, WebKit, phone widths and German: all runs were Linux, Chromium, desktop, English.

## Alerting, reports, provisioning

Base feebb6ac0. Specs on branch `check/bughunt-alerts`, `ui/e2e/hunt/alerts-*.hunt.ts`. Chromium, 1280 x 720, English, UTC.

#### ALERTS-1: A colleague's save and a short loss of the connection throw away the typed changes of a rule

- Where: /alerting/rules/:id/edit; ui/src/features/alerting/RuleEditorPage.tsx:253
- Steps: Open a rule's editor and change the threshold. A colleague saves the same rule. Your connection drops for a moment and comes back.
  Expected: The typed threshold stays; the save then reports the conflict.
  Actual: The form is back on the stored values, without a word.
- Severity: high (typed work lost silently)
- Cause: The editor is keyed by `id:version`. After a reconnect the rule query is read again, the version is another one and the whole form mounts anew.
  Proposed fix: Key by the id only; keep the version the draft was started from and offer the conflict choice when a newer one arrives while there are changes. Files: RuleEditorPage.tsx.
- Proof: spec `ALERTS-1 ...`, run 52969603735, 2 of 2.

#### ALERTS-1b: Pausing a rule in its own editor and a short loss of the connection throw away the typed changes

- Where: /alerting/rules/:id/edit; ui/src/features/alerting/RuleEditorPage.tsx:253, 425-436
- Steps: Change the threshold, switch the rule off with its Active switch (saved at once), lose the connection for a moment.
  Expected: The typed threshold stays.
  Actual: It is gone without a word. Nobody else is involved.
- Severity: high (typed work lost silently)
- Cause: Pausing raises the version on the server; the page updates only its own state and the list. The next read of the rule changes the key of the form.
  Proposed fix: As ALERTS-1.
- Proof: spec `ALERTS-1b ...`, run 52969603735, 2 of 2.

#### ALERTS-2: After a conflict, "Load the saved version" leads to the next conflict

- Where: /alerting/rules/:id/edit; ui/src/features/alerting/RuleEditorPage.tsx:1134
- Steps: Two people edit a rule; the second save is refused. Choose "Load the saved version", change the threshold, save.
  Expected: The save goes through.
  Actual: Refused as a conflict again; nothing is stored.
- Severity: medium
- Cause: The button replaces the draft and clears the conflict, but `version` stays the old one.
  Proposed fix: Set the version (and the base of the change count) to the loaded one. Files: RuleEditorPage.tsx.
- Proof: spec `ALERTS-2 ...`, run 52969603735, 2 of 2.

#### ALERTS-3: A failed "Save mine anyway" says nothing

- Where: /alerting/rules/:id/edit; ui/src/features/alerting/RuleEditorPage.tsx:471, 478
- Steps: Get a conflict, press "Save mine anyway" while the server answers with an error.
  Expected: An error message.
  Actual: The page reads exactly as before; the person takes the rule for saved or presses again.
- Severity: medium
- Cause: `formError` and `serverField` are shown only while `conflict === null`, and the conflict is still set.
  Proposed fix: Clear the conflict when the overwrite starts, or show the error beside the conflict. Files: RuleEditorPage.tsx.
- Proof: spec `ALERTS-3 ...`, run 52969603735, 2 of 2.

#### ALERTS-4: What is typed while a rule is being saved is lost

- Where: /alerting/rules/:id/edit; ui/src/features/alerting/RuleEditorPage.tsx:253, 402
- Steps: Save on a slow connection and type on in Description until the answer comes.
  Expected: The text stays as an unsaved change.
  Actual: The field is empty again.
- Severity: medium
- Cause: The answer goes into the cache, the version changes, the form mounts anew (key).
  Proposed fix: Keep the draft after a save and move only its base to what was sent. Files: RuleEditorPage.tsx.
- Proof: spec `ALERTS-4 ...`, run 52969603735, 2 of 2.

#### ALERTS-5: A late preview of the old source changes the result kind of the new source

- Where: /alerting/rules/new and /edit; ui/src/features/alerting/RuleEditorPage.tsx:444-456
- Steps: "Evaluate now" on a slow SQL source, switch to a document source before the answer.
  Expected: The editor stays on "returns documents".
  Actual: The old answer turns the new source into "returns a table", with the reduce choices of tables.
- Severity: medium
- Cause: `onPreview` takes the shape of any answer, whatever the draft holds by now.
  Proposed fix: Remember the source and query a preview was asked for and drop an answer to another one. Files: RuleEditorPage.tsx.
- Proof: spec `ALERTS-5 ...`, run 52969603735, 2 of 2.

#### ALERTS-6: A rule made from a document panel starts as a rule for tables

- Where: panel menu > new alert rule; ui/src/features/alerting/ruleModel.ts:264
- Steps: Create a rule from a panel of a MongoDB source.
  Expected: "returns documents" and the matching reduce step.
  Actual: "returns a table"; the reduce step is that of a table until a preview has run.
- Severity: medium
- Cause: `draftFromPanel` leaves the shape at `frame`; only a change of the source by hand asks `shapeForKind`.
  Proposed fix: Set the shape from the source's kind in `draftFromPanel` or where it is called. Files: ruleModel.ts, RuleEditorPage.tsx.
- Proof: spec `ALERTS-6 ...`, run 52969603735, 2 of 2.

#### ALERTS-7: A rule from a panel that uses a constant variable cannot be evaluated

- Where: panel menu > new alert rule; ui/src/features/alerting/ruleModel.ts:232
- Steps: Dashboard with a constant variable used in a panel's query; the panel works. Create a rule from it and evaluate.
  Expected: The rule gives the panel's result.
  Actual: "The variable gebiet has no value. The query failed." Saved, the rule would only be in the state Error.
- Severity: medium
- Cause: `panelQuery` leaves constants out and variables without a current value.
  Proposed fix: Take over the value of constants (the server knows it from the dashboard; the rule has no dashboard to ask). Files: ruleModel.ts.
- Proof: spec `ALERTS-7 ...`, run 52969603735, 2 of 2.

#### ALERTS-8: The preview shows the old result beside the new threshold

- Where: /alerting/rules/:id/edit, Preview; ui/src/features/alerting/RuleEditorPage.tsx (preview column)
- Steps: Evaluate with "greater than 1" (values 5 and 7, Firing), then type 1000 as the threshold.
  Expected: The result is marked as out of date or goes away.
  Actual: The column reads "Condition > 1,000" and "Firing" for 5 and 7.
- Severity: medium (visibly wrong)
- Cause: The condition is drawn from the draft, the table from the last answer.
  Proposed fix: Draw the condition from the answer's own input, or mark the result as old once the draft differs. Files: RuleEditorPage.tsx.
- Proof: spec `ALERTS-8 ...`, run 52969603735, 2 of 2.

#### ALERTS-9: A threshold typed as "10,000" is stored as 10

- Where: /alerting/rules/:id/edit; ui/src/features/alerting/ruleModel.ts:312
- Steps: English interface, type 10,000 as the threshold (as the page itself writes ten thousand), save.
  Expected: Stored as 10000, or refused with an error at the field.
  Actual: Stored as 10. The rule fires at the wrong value.
- Severity: high (wrong value stored silently)
- Cause: `parseNumber` replaces the first comma by a point in every language.
  Proposed fix: Read numbers by the language, and refuse what has two readings. Files: ruleModel.ts.
- Proof: spec `ALERTS-9 ...`, run 52971627318, 2 of 2.

#### ALERTS-10: A change given up on leaving is saved later, once the connection is back

- Where: /alerting/rules/:id/edit; ui/src/app/app.tsx:80
- Steps: Change the threshold, lose the connection, press Save, leave the page and confirm that the change is lost. The connection comes back.
  Expected: The rule stays as it was.
  Actual: The change is stored after all.
- Severity: high (a discarded change is stored)
- Cause: Mutations have the default network mode: without a connection they are held back and sent after the reconnect, whether the page still stands or not.
  Proposed fix: `networkMode: "always"` for mutations, so a save without connection fails at once with a message. It holds for every page, not only this one. Files: app.tsx.
- Proof: spec `ALERTS-10 ...`, run 52969603735, 2 of 2.

#### ALERTS-12: The confirmation of a save covers Discard and Save, and stays while the pointer rests there

- Where: every editor with a save bar, seen on /alerting/rules/:id/edit at 1280 x 720; ui/src/components/toast.css:7-41, Toaster.tsx:145
- Steps: Save a rule with the mouse, leave the pointer where it is, type the next change.
  Expected: Save can be pressed.
  Actual: The notification lies over both buttons. As the pointer is on it, it does not go away (still there after nine seconds; it should stay six). A click on Save does nothing.
- Severity: medium
- Cause: The stack stands at the lower edge of the content; it makes room only for the phone's action bar, not for `.save-bar`.
  Proposed fix: Raise the stack above a standing save bar at every width. Files: toast.css, saveBar.css.
- Proof: spec `ALERTS-12 ...`, run 52971627318, 2 of 2.

#### ALERTS-13: A rule from files cannot be paused in its editor although the page says it can

- Where: /alerting/rules/:id/edit; ui/src/features/alerting/RuleEditorPage.tsx:1109-1113, 379
- Steps: Open a rule that comes from files and open "managed by files".
  Expected: The Active switch works: the text says "Pausing and silencing are not part of the file and keep working".
  Actual: The switch is disabled. In the list the same person can pause it.
- Severity: low
- Cause: `readOnly` includes the lock by files and also holds for the switch.
  Proposed fix: Disable the switch only without the right to write or with a hidden query. Files: RuleEditorPage.tsx.
- Proof: spec `ALERTS-13 ...`, run 52971627318, 2 of 2.

#### ALERTS-20: "Silence" on a firing instance is refused with conditions the page filled in itself

- Where: /alerting/rules/:id > Silence, /alerting/silences; ui/src/features/alerting/ruleModel.ts:321, silenceModel.ts:107-110
- Steps: Let a rule on a plain SQL table fire, press Silence on the instance, give a reason, press Silence.
  Expected: The instance is silenced.
  Actual: "Give 1 to 20 conditions, each with a label name and a value." Nothing is saved; all three rows are filled in.
- Severity: high (the action fails for every rule on such a table)
- Cause: The server adds the label `__field__` to such instances; `labelNameValid` refuses names that begin with `__`. The server accepts the condition.
  Proposed fix: A check of its own for conditions that allows `__field__`. Files: silenceModel.ts.
- Proof: spec `ALERTS-20 ...`, run 52969603735, 2 of 2.

#### ALERTS-21: With two silences the list names the earlier end

- Where: /alerting; ui/src/features/alerting/ruleModel.ts:925-934
- Steps: Silence a rule for one hour and again for five.
  Expected: "silenced until" the later end.
  Actual: It names the earlier one.
- Severity: medium
- Cause: `silenceEnd` takes the smallest end.
  Proposed fix: For one instance take the latest end of the silences that hold it; over several instances the earliest of those. The unit test `alerting.test.tsx:524` expects the earliest end today, so this is a decision to confirm. Files: ruleModel.ts, alerting.test.tsx.
- Proof: spec `ALERTS-21 ...`, run 52969603735, 2 of 2.

#### ALERTS-22: The opened instances of a rule do not follow the row above them

- Where: /alerting, a rule opened; ui/src/features/alerting/RuleList.tsx:222-228
- Steps: Open a firing rule in the list and wait until it is OK again (or a colleague changes it).
  Expected: Row and instances agree.
  Actual: The row says OK, its instances say Firing with a Silence button for more than half a minute, until something else reads them.
- Severity: medium
- Cause: The list is read every 30 s, the detail of an opened row only once.
  Proposed fix: Read the detail with the list (same interval, or when the row's state changes). Files: RuleList.tsx.
- Proof: spec `ALERTS-22 ...`, run 52969603735, 2 of 2.

#### ALERTS-23: A silence that has ended stays in the list as active

- Where: /alerting/silences; ui/src/features/alerting/api.ts:1474, SilenceList.tsx:186-198
- Steps: Leave the page open past the end of a silence.
  Expected: It leaves the active ones.
  Actual: A minute after its end it is still "active" with "1 min left".
- Severity: medium
- Cause: The status comes from the last answer; the list is never read again on its own.
  Proposed fix: Read again at the next end, or work the status out from the clock the page has already. Files: api.ts or SilencesPage.tsx.
- Proof: spec `ALERTS-23 ...`, run 52969603735, 2 of 2.

#### ALERTS-24: A failed look-up reads as "Affects no instance right now"

- Where: /alerting/silences, dialog; ui/src/features/alerting/SilenceList.tsx:326, 445
- Steps: The rule fires; the request for the affected instances fails.
  Expected: The dialog says that it could not look them up.
  Actual: "Affects no instance right now. Saving is still possible, for planned work."
- Severity: medium
- Cause: `affected.data ?? []` treats an error (and loading) as an empty answer.
  Proposed fix: Tell error and loading apart from zero. Files: SilenceList.tsx, i18n.
- Proof: spec `ALERTS-24 ...`, run 52969603735, 2 of 2. The error answer was made in the browser.

#### ALERTS-25: The history filtered by "Firing" says that a resolved rule still fires

- Where: /alerting/rules/:id/history?state=firing; ui/src/features/alerting/HistoryPage.tsx:426
- Steps: A rule fired for one minute and is OK. Choose the state Firing.
  Expected: The timeline keeps the end of the firing time.
  Actual: The strip runs on to now ("Firing from 1:20 PM to 1:22 PM" instead of 1:21).
- Severity: medium (visibly wrong)
- Cause: The timeline is built from the filtered entries; the change back to OK is not among them.
  Proposed fix: Build the timeline from the unfiltered changes of the range, or hide it while a state filter is set. Files: HistoryPage.tsx.
- Proof: spec `ALERTS-25 ...`, run 52971627318, 2 of 2.

#### ALERTS-26: Back takes the label filter away but leaves it in its box

- Where: /alerting/history; ui/src/features/alerting/HistoryPage.tsx:108
- Steps: Filter by a label, press the browser's Back.
  Expected: The box is empty.
  Actual: The list is unfiltered, the box still shows the filter.
- Severity: low
- Cause: The box is set from the address only once.
  Proposed fix: Follow the address when it changes. Files: HistoryPage.tsx.
- Proof: spec `ALERTS-26 ...`, run 52969603735, 2 of 2.

#### ALERTS-27: A panel's alert names its instances with a stray comma

- Where: dashboard, bell of a panel with a rule; ui/src/features/alerting/PanelAlerts.tsx:349
- Steps: A rule on a plain SQL table fires on a panel.
  Expected: "Nord = 5 (> 1) since ..."
  Actual: ", Nord = 5 (> 1) since ..., , West = 7 ..."
- Severity: low
- Cause: The text is cut at `=`, but the label `__field__` is written without one.
  Proposed fix: Build it from the labels, not from the finished text. Files: PanelAlerts.tsx.
- Proof: spec `ALERTS-27 ...`, run 52969603735, 2 of 2.

#### ALERTS-28: A reconnect empties the silence dialog and widens it to the whole rule

- Where: /alerting/silences?rule=&fingerprint=; ui/src/features/alerting/SilencesPage.tsx:59, 143
- Steps: Open Silence for one instance and type a reason. Meanwhile the instance ends; the connection drops and comes back.
  Expected: The dialog keeps what was typed and its conditions.
  Actual: The reason is gone and the conditions of the instance too: the silence would now hold for the whole rule.
- Severity: high (typed work lost, silences more than asked for)
- Cause: The start of the dialog is worked out on every render and is its key.
  Proposed fix: Fix the start when the dialog opens. Files: SilencesPage.tsx.
- Proof: spec `ALERTS-28 ...`, run 52969603735, 2 of 2. The answer without the instance was made in the browser.

#### ALERTS-29: A link to silence an instance that is gone silences the whole rule

- Where: /alerting/silences?rule=&fingerprint=; ui/src/features/alerting/SilencesPage.tsx:59-69
- Steps: Open a Silence link of an instance that no longer exists.
  Expected: A word that the instance is gone.
  Actual: The dialog opens with the rule's name as the only condition and affects all other instances; nothing says so.
- Severity: medium
- Cause: An instance that is not found is treated like none asked for.
  Proposed fix: Say it in the dialog and let the person choose the whole rule. Files: SilencesPage.tsx, i18n.
- Proof: spec `ALERTS-29 ...`, run 52969603735, 2 of 2.

#### ALERTS-30: After renewing the secret a contact point can no longer be saved

- Where: /alerting/contact-points/:id; ui/src/features/alerting/ContactPointEditorPage.tsx:331, 395
- Steps: Renew the signing secret of a webhook, change its name, save.
  Expected: Saved.
  Actual: Refused as a conflict with one's own change, every time until the page is loaded again.
- Severity: medium
- Cause: Renewing raises the version on the server; the page keeps the old one.
  Proposed fix: Take the version from the answer (or read the point again). Files: ContactPointEditorPage.tsx, api.ts if the answer lacks it.
- Proof: spec `ALERTS-30 ...`, run 52969603735, 2 of 2.

#### ALERTS-31: A conflict on a contact point has no way out

- Where: /alerting/contact-points/:id; ui/src/features/alerting/ContactPointEditorPage.tsx:331, 354, 786
- Steps: A colleague saves the contact point you are editing. Save, press Discard, change again, save.
  Expected: A choice to load the saved version or to overwrite it, as in the rule editor.
  Actual: Neither is offered, and Discard goes back to the old values: every further save is refused.
- Severity: medium
- Cause: Only an error text; `version` and `initial` never change after a conflict.
  Proposed fix: The conflict choice of the rule editor. Files: ContactPointEditorPage.tsx.
- Proof: spec `ALERTS-31 ...`, run 52969603735, 2 of 2.

#### ALERTS-32: A contact point opens with old values from the list

- Where: /alerting/contact-points > one of them; ui/src/features/alerting/ContactPointEditorPage.tsx:329-331
- Steps: Leave the list open, a colleague renames a contact point, click it.
  Expected: The form shows what is stored.
  Actual: The title says the new name, the form holds the old one, and the first save is refused (ALERTS-31).
- Severity: medium
- Cause: The form is filled once from the cached list, the fresh answer comes later.
  Proposed fix: Wait for the fresh answer, or start the form over while nothing is changed. Files: ContactPointEditorPage.tsx.
- Proof: spec `ALERTS-32 ...`, run 52969603735, 2 of 2.

#### ALERTS-33: What is typed while a contact point is being saved is lost

- Where: /alerting/contact-points/:id; ui/src/features/alerting/ContactPointEditorPage.tsx:377
- Steps: As ALERTS-4, with the URL.
  Expected: The new URL stays as an unsaved change.
  Actual: The field shows the old URL again.
- Severity: medium
- Cause: `setDraft(next)` after the answer.
  Proposed fix: As ALERTS-4. Files: ContactPointEditorPage.tsx.
- Proof: spec `ALERTS-33 ...`, run 52969603735, 2 of 2.

#### ALERTS-34: Backspace does nothing after a comma in "group by"

- Where: /alerting/policies/:id; ui/src/features/alerting/PolicyEditorPage.tsx:623-627
- Steps: Type "team," and press Backspace, several times.
  Expected: The comma goes, then the letters.
  Actual: The text stays "team, " however often Backspace is pressed.
- Severity: low
- Cause: The value is split and joined with ", " on every key: the deleted blank comes back at once.
  Proposed fix: Keep the typed text and split it on blur or save. Files: PolicyEditorPage.tsx.
- Proof: spec `ALERTS-34 ...`, run 52969603735, 2 of 2.

#### ALERTS-35: After a policy conflict, "Load the saved version" leads to the next conflict

- Where: /alerting/policies/:id; ui/src/features/alerting/PolicyEditorPage.tsx:300, 422
- Steps: As ALERTS-2, with a policy.
  Expected: The save goes through.
  Actual: Refused again.
- Severity: medium
- Cause: Only the draft is replaced; the save sends `node.policy.version`.
  Proposed fix: Take over the loaded version (read the tree again). Files: PolicyEditorPage.tsx.
- Proof: spec `ALERTS-35 ...`, run 52969603735, 2 of 2.

#### ALERTS-36: A colleague's save and a short loss of the connection throw away the typed changes of a policy

- Where: /alerting/policies/:id; ui/src/features/alerting/PolicyEditorPage.tsx:191
- Steps: As ALERTS-1, with a policy's name.
  Expected: The typed name stays.
  Actual: It is gone without a word.
- Severity: high (typed work lost silently)
- Cause: Keyed by `id:version`.
  Proposed fix: As ALERTS-1. Files: PolicyEditorPage.tsx.
- Proof: spec `ALERTS-36 ...`, run 52969603735, 2 of 2.

#### ALERTS-40: Changes kept across a report's tabs overwrite a colleague's save

- Where: /reports/:id, /runs, /preview; ui/src/features/reports/ReportEditorPage.tsx:194-200, reportPage.tsx:44
- Steps: Change a report's description, look at Runs. A colleague renames the report. Go back to Details and save.
  Expected: A conflict.
  Actual: Saved; the colleague's name is silently back to the old one.
- Severity: high (someone else's work overwritten)
- Cause: The kept draft holds the old fields but not their version; the form takes the version of the report just read.
  Proposed fix: Keep the version with the draft. Files: reportPage.tsx, ReportEditorPage.tsx.
- Proof: spec `ALERTS-40 ...`, run 52969603735, 2 of 2.

#### ALERTS-41: Saving a report whose dashboard did not load turns several values into one

- Where: /reports/:id; ui/src/features/reports/ReportEditorPage.tsx:230, 262, model.ts:85, 154-166
- Steps: Report with two values of a multi-value variable from a query. The dashboard's request fails. Change the description, save.
  Expected: The values stay.
  Actual: `["Nord", "West"]` is stored as the one text `"Nord, West"`: the report runs on with a value that matches nothing. For a variable with fixed options the save is refused with "'Nord, Süd' is not one of the values" (first run).
- Severity: high (stored data damaged silently)
- Cause: Which variables take several values comes from the dashboard; without it the joined text is sent as it stands.
  Proposed fix: Send values nobody changed as they were stored; hold Save back while the dashboard is missing. Files: ReportEditorPage.tsx, model.ts.
- Proof: spec `ALERTS-41 ...`, run 52971627318, 2 of 2. The failed dashboard request was made in the browser.

#### ALERTS-42: A report with a value that contains a comma can no longer be saved

- Where: /reports/:id; ui/src/features/reports/model.ts:85, 166
- Steps: Report with the value "Berlin, Mitte" of a multi-value variable. Change only the description, save.
  Expected: Saved.
  Actual: "'Berlin' is not one of the values of gebiet." Nothing in the form shows what to change.
- Severity: medium
- Cause: Values are joined and split at commas.
  Proposed fix: Keep values as a list (choice of the options), or send untouched ones as stored. Files: model.ts, ReportEditorPage.tsx.
- Proof: spec `ALERTS-42 ...`, run 52971627318, 2 of 2.

#### ALERTS-43: What is typed while a report is being saved is lost

- Where: /reports/:id; ui/src/features/reports/ReportEditorPage.tsx:135, 276
- Steps: As ALERTS-4, with the description.
  Expected: The text stays as an unsaved change.
  Actual: The field is empty again.
- Severity: medium
- Cause: `onReload` mounts the form anew after the save.
  Proposed fix: As ALERTS-4. Files: ReportEditorPage.tsx.
- Proof: spec `ALERTS-43 ...`, run 52969603735, 2 of 2.

### Checked and fine

- Random series with a recorded seed, page against server after every step: rule editor (seeds 21, 22, 23; 45 steps, run 52972530296), policy editor (31, 32; 35 steps, run 52969603735), report editor (11, 12, 13; 45 steps, with schedule, time zone and the runs shown before and after the save, run 52971627318). All 2 of 2.
- Double click on Create or Save makes one rule, one contact point, one silence, one report.
- A contact point in use says why it cannot be deleted. A policy is deleted from its page and leaves the tree.
- An ended session while editing a rule leads to sign in with a reason.
- "Until" in the silence dialog uses the person's time zone (Asia/Tokyo).
- A rule from files is read only in its editor; pausing it from the list works.
- Read only, no fault found: schedule texts and next runs against the server's (weekdays, month ends, clock change), policy tree (add, move), report list, Grafana import, provisioning page.

### Not proven

- ALERTS-11, a save without connection says nothing: the test was green, but its search text was broad, so this is no proof that the page does say it. ALERTS-10 covers the harm.
- ALERTS-14, Back straight after leaving a changed rule shows the overview instead of the editor: seen in 3 of 6 random series of run 52971627318, which went back within milliseconds. A test of its own was green with and without a pause (run 52972530296), so no finding.
- Grafana import without data sources may keep the first report after going back and changing constants: only read, not tried.

### Not covered

- Send now and real delivery (the test server has no mail server); taking over a report (existing specs have it).
- Clock change dates in the browser (compared by reading only).
- Rules on live MongoDB, Neo4j, Memgraph or OpenSearch; the document cases use a source that does not answer.
- Moving policies in random series, editing contact points of the kinds mail, Slack and Teams, phone widths, German, Firefox and WebKit.

## Administration, account, sign-in

Branch `check/bughunt-admin`, specs `ui/e2e/hunt/admin-*.hunt.ts`. Lines are at feebb6ac0.
Runs: R1 52969557334, R2 52970239262, R3 52971840270, R4 52972755267, R7 52974202248.
Every finding was red 2 of 2 in the run named, for the reason given. "Slow" means that the spec held
the save back for 0.5 to 2 s, as a slow line or a busy server does; the rest needs no delay.

### High

#### ADMIN-1: After a failed save, a settings field never saves that value again
- Where: every server and organization settings page with a text or number field; `ui/src/features/settings/rows.tsx:717-746`
- Steps: Verwaltung > Server > Sharing, type a new longest expiry, Enter; the server answers 503. Then Enter again, or leave the field, once the server works.
- Expected: the second Enter saves. / Actual: nothing is sent; the field keeps showing a value the server does not have.
- Severity: high (action silently not done)
- Cause: `committed.current` remembers the text of the failed save and is only cleared by typing.
- Proposed fix: clear `committed` when the save failed (or drop the ref and compare with the queue). Files: `rows.tsx`, `admin/components/Settings.tsx`.
- Proof: "ADMIN-1 a settings field saves again after a save that failed", R2, 2 of 2

#### ADMIN-4: Undo after a double click on a settings switch changes nothing
- Where: every settings switch; seen on /admin/server/cors; `ui/src/features/admin/components/Settings.tsx:80-260` (`apply`, `previous`)
- Steps: double click "CORS with session" (slow), then Undo.
- Expected: off again, as before. / Actual: both clicks save "on"; Undo of the second save stores "on" again. The change stays, although the toast offered to take it back.
- Severity: high (undo does not undo)
- Cause: the second click's value is worked out from the old stored value, so it equals the first; the second save's `previous` is then the new value.
- Proposed fix: compare a queued change with the stored value when it is sent and drop it if equal; let controls show and build on the value that is waiting. Files: `Settings.tsx`, `rows.tsx`.
- Proof: "ADMIN-4 undo after a double click on a switch ...", R2, 2 of 2

#### ADMIN-5: A refused settings value is lost without a word when the page is left
- Where: every settings page with fields; `Settings.tsx` (`setRejected`), `rows.tsx` (`onBlur`)
- Steps: /admin/server/sharing, type 999999999 as longest expiry, click "CORS" in the section list (slow).
- Expected: a message that the value was refused. / Actual: the save goes out on leaving, the server refuses it, the next page says nothing.
- Severity: high (action silently not done)
- Cause: the reason goes into the state of a row that is gone.
- Proposed fix: when the page is no longer mounted, show the refusal as an error toast with the setting's name. File: `Settings.tsx`.
- Proof: "ADMIN-5 a refused settings value is not lost silently ...", R2, 2 of 2

#### ADMIN-6: Of two list entries or boxes changed quickly, only the last is stored
- Where: (a) CORS origins and headers, registration domains: `ui/src/features/settings/serverRows.tsx:114-128`; (b) CORS methods: `ui/src/features/settings/CorsSection.tsx:123-130`
- Steps: (a) type origin one, Enter, origin two, Enter (slow). (b) untick or tick two methods one after the other (slow).
- Expected: both. / Actual: (a) only the second origin is stored, the first is gone. (b) the first box goes back.
- Severity: high (data lost)
- Cause: each change sends the whole list built from the stored one; the first change is not in it yet. "Add" is blocked while a save runs, Enter is not.
- Proposed fix: build the list from the value that is waiting or being saved. Files: `serverRows.tsx`, `CorsSection.tsx`, `Settings.tsx`.
- Proof: "ADMIN-6 two allowed origins ...", "ADMIN-6b two CORS methods ...", R2, 2 of 2 each

#### ADMIN-11: Saving a role's name wipes the description being typed
- Where: /admin/org/roles/$roleId; `ui/src/features/admin/org/RoleEditorPage.tsx:307-312`
- Steps: change the name, Tab, type a new description at once (slow).
- Expected: the text stays and is saved on leaving. / Actual: when the name is saved, the field jumps back to the old description.
- Severity: high (typed text lost)
- Cause: name and description are reset together when either stored value changes.
- Proposed fix: reset each field only when its own stored value changed. File: `RoleEditorPage.tsx`.
- Proof: "ADMIN-11 saving a role's name keeps the description being typed", R1 and R2, 2 of 2 each

#### ADMIN-13: Text entered while the field before it is being saved is not saved
- Where: (a) own name, `ui/src/features/admin/account/AccountPage.tsx:131`; (b) a team's settings, `ui/src/features/admin/org/TeamSettings.tsx:211`; (c) quotas, `ui/src/features/admin/components/OrgLimits.tsx:320`
- Steps (all slow): (a) save a name with a typing mistake, correct it, Enter. (b) team name, Tab, contact address, Tab. (c) quota for members, Tab, quota for dashboards, Tab.
- Expected: both are saved. / Actual: (a) the field jumps back to the mistake. (b) the address stays in the field, but the server has none. (c) the second quota is not stored. No message in any case.
- Severity: high (action silently not done)
- Cause: `commit` returns without a trace while a save is pending.
- Proposed fix: queue the last value per field, as the role editor does (`queued`). Files: the three above.
- Proof: "ADMIN-13a" R2, "ADMIN-13b" and "ADMIN-13c" R1 and R2, 2 of 2 each

### Medium

#### ADMIN-3: Keys typed in the next settings field are swallowed while a save runs
- Where: every settings page; `rows.tsx:754` and `:805`
- Steps: change one number, Tab, type into another field at once (slow).
- Expected: the text arrives. / Actual: none of the six digits arrives; the field is read-only for all rows until the save is over.
- Severity: medium
- Cause: `readOnly={pending}` takes the pending state of any setting on the page.
- Proposed fix: no read-only state; changes are queued already. File: `rows.tsx`.
- Proof: "ADMIN-3 typing in the next settings field ...", R2, 2 of 2

#### ADMIN-8: After a version conflict, the form replaces what was typed and does not say why
- Where: /admin/server/email `ui/src/features/settings/MailSection.tsx:146-152, 176-180`; /admin/server/network `AcmeSection.tsx:139-143, 156-161`; the same code by reading in `MapSection.tsx:172, 197`
- Steps: open the form, change a field; another admin saves meanwhile; Save.
- Expected: the message written for this ("Someone else saved ...") stays. / Actual: the form shows the other values, the own ones are gone, and there is no message.
- Severity: medium
- Cause: the message is set, then the reread changes `version`, and that branch clears the message.
- Proposed fix: keep a conflict's message when the version changes; better, keep the typed values too. Files: the three sections.
- Proof: "ADMIN-8 the mail form ..." (mail answers simulated, the runner has no mail server), "ADMIN-8b the certificate form ..." (real server), R1, 2 of 2 each

#### ADMIN-9: A wrong mail port is replaced silently by the usual one
- Where: /admin/server/email; `MailSection.tsx:83-87`, `server/src/mail/settings.rs:95`
- Steps: port "99999" or "smtp", Send test mail.
- Expected: the port field says it is wrong. / Actual: 0 is sent, for which the server takes 587, 465 or 25; the field still shows the wrong text.
- Severity: medium
- Cause: `fromDraft` turns anything unreadable into 0, which means "the usual port".
- Proposed fix: only an empty field means the usual port; otherwise a field error before sending. File: `MailSection.tsx`.
- Proof: "ADMIN-9 the mail port "99999" ...", "... "smtp" ...", R1, 2 of 2 each

#### ADMIN-10: Mail settings changed while the test runs count as tested
- Where: /admin/server/email; `MailSection.tsx:199`; the same pattern by reading in `OutboundSection.tsx:528` and `MapSection.tsx:216`
- Steps: Send test mail, change the host while it runs, Save.
- Expected: Save asks for a new test. / Actual: "Test mail accepted." and Save stores a host no test went to.
- Severity: medium (the server checks the connection again on a real save, so a dead host is still refused there)
- Cause: `onSuccess` notes the values of the latest render, not those that were sent.
- Proposed fix: pass the tested values as the mutation's variables, as `BackupsSection.tsx:453` does.
- Proof: "ADMIN-10 values typed while the test mail runs ...", R1, 2 of 2 (answers simulated)

#### ADMIN-12: Choices made while a save runs are ignored
- Where: (a) role permissions, `RoleEditorPage.tsx:585`; (b) language and region, `ui/src/preferences/PreferencesSection.tsx:119`. By reading also: theme (`ThemeChoice.tsx`), team roles (`TeamPage.tsx`), team start dashboard and time zone (`TeamSettings.tsx:142, 169`), member role (`shared.tsx`, `RoleSelect`)
- Steps (slow): (a) tick two permissions one after the other. (b) choose a time zone, then a regional format; the list opens and takes the click.
- Expected: both are saved. / Actual: the second is dropped without a message.
- Severity: medium
- Cause: `if (!pending)` around the change.
- Proposed fix: queue as in the settings pages; the role editor's own queue is never reached because its boxes refuse first.
- Proof: "ADMIN-12a two permissions ...", "ADMIN-12b time zone and ...", R2, 2 of 2 each

#### ADMIN-18: Copying a new token gives no sign that it worked
- Where: /admin/org/service-accounts, "Token created"; `ui/src/features/admin/org/ServiceAccountsPage.tsx:885-930`; by reading the same for the SCIM address, `:1010-1080`
- Steps: create a token, Copy.
- Expected: a visible "Copied". / Actual: only screen readers are told. A failed copy (HTTP without TLS) says nothing to anyone, by reading, for a token that is shown only once.
- Severity: medium
- Cause: the text stands in a `visually-hidden` paragraph; the `catch` is silent.
- Proposed fix: use the button's label or the sign-in form's visible hint; on failure say to select the text. File: `ServiceAccountsPage.tsx`.
- Proof: "ADMIN-18 copying a new token says so ...", R3, 2 of 2 (control: the hidden text was there)

#### ADMIN-19: A failed removal of an expired invitation says nothing
- Where: /admin/org/members, Invitations; `ui/src/features/admin/org/Invitations.tsx:136, 232`
- Steps: Remove on an expired invitation while the server answers 503.
- Expected: an error message. / Actual: nothing happens at all.
- Severity: medium
- Cause: the error is shown only in the confirmation dialog, which this button does not open.
- Proposed fix: show an error toast when no dialog is open. File: `Invitations.tsx`.
- Proof: "ADMIN-19 a failed removal of an expired invitation says so", R1 and R2, 2 of 2 each

#### ADMIN-20: Teams with more than 50 members: search misses people, "Add" offers people already in
- Where: /admin/org/teams/$teamId; `ui/src/features/admin/org/TeamPage.tsx:109-119` and `:520`
- Steps: a team of 56 (or 53). (a) "Add…" and open the list. (b) Search for a member who joined first.
- Expected: (a) only people not in the team. (b) the member is found. / Actual: (a) the members beyond the first 50 are offered. (b) the list is empty.
- Severity: medium. By reading: "adding" such a person sends their team role anew, so a team admin beyond the first page would become a plain member (not run).
- Cause: both work on the loaded page only.
- Proposed fix: search on the server, and use the team's candidates (the call Team-Admins already use) for everyone. Files: `TeamPage.tsx`, `admin/api.ts`, `server/src/routes/teams.rs`.
- Proof: "ADMIN-20 adding to a big team ...", "ADMIN-20b the search of a big team ...", R3, 2 of 2 each

#### ADMIN-21: A new role that is filled in is lost on Back without a question
- Where: /admin/org/roles/new; `RoleEditorPage.tsx:173`
- Steps: name, five permissions, browser Back.
- Expected: the question the settings forms ask. / Actual: the page is left, all is gone.
- Severity: medium
- Cause: no `useLeaveGuard`; by reading the outbound profile editor has none either.
- Proposed fix: `useLeaveGuard` while something is filled in. Files: `RoleEditorPage.tsx`, `OutboundSection.tsx`.
- Proof: "ADMIN-21 a role being created ...", R1 and R2, 2 of 2 each

#### ADMIN-23: The sign-in page's text cannot be saved after someone else saved it
- Where: /admin/server/appearance, Sign-in page > Edit; `ui/src/features/settings/AppearanceSection.tsx:345-387`
- Steps: open the dialog; another admin saves the welcome text; Save, then Save again.
- Expected: a way to go on. / Actual: every Save fails with "Reload to see it, then make your change again."; the typed texts have to be copied away by hand.
- Severity: medium
- Cause: a failure does not read the settings again, so the old version is sent for ever.
- Proposed fix: on `version_conflict` read again and offer keep or overwrite, as the settings rows do. File: `AppearanceSection.tsx`.
- Proof: "ADMIN-23 the sign-in page dialog can save ...", R2, 2 of 2

#### ADMIN-24: The backup target cannot be saved after a version conflict until the page is reloaded
- Where: /admin/server/backups; `ui/src/features/settings/BackupsSection.tsx:443-471`
- Steps: open the form; another admin saves the target; test, Save; again; then Cancel, open the form again, test, Save.
- Expected: the later tries go through. / Actual: all three send the old version and fail, headed "Test failed, nothing saved." although the test passed.
- Severity: medium
- Cause: `fail` never reads the backups again.
- Proposed fix: read again on `version_conflict` and say what happened. File: `BackupsSection.tsx`.
- Proof: "ADMIN-24 the backup target can be saved ...", R4, 2 of 2 (answers simulated with the server's version rule)

#### ADMIN-27: A choice taken back while it is being saved is stored anyway
- Where: settings with side-by-side choices; seen on /admin/server/appearance (light variant); `rows.tsx:810-845`, `Settings.tsx`
- Steps: choose "Paper", then "Light" again at once (slow).
- Expected: Light stays. / Actual: Paper is stored; the second click does nothing.
- Severity: medium
- Cause: the control still shows the old value as chosen until the save is over, so choosing it is no change.
- Proposed fix: show the waiting value at once (same change as ADMIN-4). Files: `Settings.tsx`, `rows.tsx`.
- Proof: "ADMIN-27 a choice taken back ...", R7, 2 of 2 (before under the title ADMIN-24b, run 52973831660, 2 of 2)

### Low

#### ADMIN-2: "Keep saved value" leaves the refused value in the field
- Where: every settings field; `Settings.tsx:249`, `rows.tsx:707-716`
- Steps: another admin changes a value and changes it back; type another value, Enter, "Keep saved value".
- Expected: the saved value (500). / Actual: the field shows the own value (77), the server has 500.
- Severity: low (needs a stored value equal to the one shown before)
- Cause: the field follows only a changed stored value.
- Proposed fix: `keepStored` also discards the draft. Files: `Settings.tsx`, `rows.tsx`.
- Proof: "ADMIN-2 keeping the saved value ...", R2, 2 of 2

#### ADMIN-7: An origin or domain whose save failed is gone from the field
- Where: CORS and registration lists; `serverRows.tsx:127`
- Steps: type an origin, Enter; the server answers 503.
- Expected: the text stays for another try. / Actual: the field is empty.
- Severity: low
- Cause: `setDraft("")` before the answer.
- Proposed fix: clear it once it is stored. File: `serverRows.tsx`.
- Proof: "ADMIN-7 an origin whose save failed ...", R2, 2 of 2

#### ADMIN-14: A quota whose save failed is gone from its field
- Where: organization > Quotas; `OrgLimits.tsx:319-325`
- Steps: type 41, Enter; the server answers 503. / Expected: 41 stays. / Actual: the field is empty again.
- Severity: low
- Cause: `setDraft(null)` before the answer. / Proposed fix: clear it on success. File: `OrgLimits.tsx`.
- Proof: "ADMIN-14 a quota whose save failed ...", R1 and R2, 2 of 2 each

#### ADMIN-16: "Change your own role" opens with the error of an earlier change
- Where: /admin/org/members; `ui/src/features/admin/org/MembersPage.tsx:447, 773`
- Steps: a role change for someone else fails; then choose another role for yourself.
- Expected: the plain question. / Actual: it opens with "The server is busy right now. ..." before anything was sent.
- Severity: low
- Cause: no `changeRole.reset()` on opening, which the page's other dialogs do. / Proposed fix: add it. File: `MembersPage.tsx`.
- Proof: "ADMIN-16 the own-role question ...", R4, 2 of 2

#### ADMIN-22: Audit log: a double click on "Older" makes "Newer" need two clicks
- Where: /admin/org/audit, /admin/server/audit; `ui/src/features/admin/components/AuditLog.tsx:298-306`
- Steps: double click "Older" (slow), then "Newer" once.
- Expected: the first page. / Actual: the same page again; only the second click goes back.
- Severity: low
- Cause: the old page stays while the next loads, and its cursor is added twice.
- Proposed fix: do not add a cursor that is the last one already, or block while placeholder data shows. File: `AuditLog.tsx`.
- Proof: "ADMIN-22 Newer leads back at once ...", R1 and R2, 2 of 2 each

#### ADMIN-25: A session that ended is not named when a link in the app finds it out
- Where: every page; `ui/src/app/baseRoutes.tsx:287-294`
- Steps: the session ends; click another section.
- Expected: "Your session has expired. After signing in you continue where you left off." / Actual: the plain sign-in page. The way back works.
- Severity: low
- Cause: only `app.tsx` (a failed request) sets `expired`; the route guard does not.
- Proposed fix: set `expired` in the guard when a person was signed in in this window. File: `baseRoutes.tsx`.
- Proof: "ADMIN-25 a session that ended is named ...", R3 and R4, 2 of 2 each

### Same cause as another area
- A change without a connection is neither done nor refused, and is sent once the connection is back: SHELL-1. Also red here for a server setting and the own name ("ADMIN-26", "ADMIN-26b", run 52973380112, 2 of 2 each).

### Checked and fine
- Every setting the sweep could operate, changed, undone and compared with the server before and after a reload: server 100 settings (appearance, general, CORS, sharing, registration, data sources, graph, AI, alerting, reports, storage, updates, email), organization 13 (general, sharing, alerting, reports, AI). One pass each.
- Two pages change the same setting: the conflict question, and overwriting.
- Bad links to invite, reset and confirm pages, broken encoding included.
- Session ended on teams, new role, profile and audit log: back to the same address after signing in.
- Own password: wrong, not repeated, changed, sign-in with the new one. The last owner cannot step down.
- A double click creates one team. Switching the organization over an unsaved form asks, then switches.
- User search and Back. OpenID Connect form: missing fields, unreachable issuer, Save stays off.
- 20 random choices of time zone and regional format (seed 20261231), 2 of 2.
- By reading: LDAP, OpenID Connect and backup forms name the values a test ran with and keep stored secrets.

### Not proven
- 30 random quick changes of alerting limits (seed 92026, "ADMIN-R2"): red once, one limit ended on the value before the last; green 2 of 2 in the next run. Fits ADMIN-27 (a value typed back before the save shows), but does not repeat.
- "With removed" on the members page is silent when its list fails (`MembersPage.tsx:217-222`): by reading only.
- Organization or own name changed by a server admin stays old in the shell until the next page change: by reading only.

### Not covered
- Settings that would shut the test out, need a second factor or are fixed on the test server: network, sessions and security, sign-in rules, two-factor rules, public sharing, registration on or off, and those set in the environment.
- Changing every setting twice quickly: done for the kinds of control (ADMIN-3, 4, 6, 27), not for each key.
- The organization's own AI limits (behind "Own value"), graph limits and password sign-in: the sweep did not reach their fields.
- Reused invitation, reset and confirmation links and self-registration: they need a public address and a mail server, which the test server has not.
- LDAP, SAML and a real mail server; passkeys and two-factor beyond the existing tests; service accounts apart from creating and copying a token; the German texts of these flows; phones.

## Shell, connection, kit

Base: feebb6ac0 (line numbers are of that commit). Branch: check/bughunt-shell, specs in `ui/e2e/hunt/shell-*.hunt.ts`.
Runs (Chromium, Linux): R1 = 52969191994, R2 = 52971010505, R3 = 52972249095, R4 = 52972613242. "2 of 2" = red in both repeats of one run, for the same reason.
Ids are those of the spec titles; gaps are suspicions that turned out fine.

### Findings

#### SHELL-1: Without a connection a change says nothing, blocks the controls, and is sent later, even after Cancel
- Where: every page; ui/src/app/app.tsx:83 (`defaultOptions`: no `networkMode`); seen on /account and in the "New folder" dialog (ui/src/features/dashboards/DashboardsPage.tsx:1207)
- Steps: (a) On /account lose the connection, choose another first day of the week, wait 12 s. (b) The same, then the connection comes back. (c) On /dashboards open "New folder", type a name, lose the connection, Save, wait 8 s, Cancel, connection back, reload.
- Expected: after a moment "The server cannot be reached"; nothing is sent after Cancel.
- Actual: (a) no message, the page's other selects stay `aria-disabled`. (b) The PATCH goes out by itself once the connection is back. (c) The cancelled folder exists.
- Severity: high
- Cause: TanStack Query's default `networkMode: "online"` pauses reads and changes while the browser says it is offline and resumes them later. No code in ui/src looks at the paused state. It also hits a server on the same machine or in the intranet, which could still be reached.
- Proposed fix: `networkMode: "always"` for queries and mutations in ui/src/app/app.tsx, so a request fails with `errors.network` through the existing messages; check that the retries (ui/src/api/retry.ts) end soon.
- Proof: "SHELL-1 ...", "SHELL-1b ..." R1 and R2, 2 of 2 each; "SHELL-1c ..." R2, 2 of 2

#### SHELL-24: Switching the organization in one tab switches the other tabs, without a word
- Where: every page; ui/src/org/useOrg.ts:34 (`currentOrgOf`) and :71 (`switchOrg`)
- Steps: a member of two organizations has two tabs open in the first one. (a) In tab 2 switch to the second organization, in tab 1 click "Data sources". (b) In tab 1 edit a dashboard (unsaved title), switch in tab 2, move the time range in tab 1.
- Expected: tab 1 stays in its organization, or says that it changed.
- Actual: (a) tab 1 is in the second organization, no message; what is made next is made there. (b) "Dashboard not found. It may have been deleted", the edited dashboard is gone from the screen.
- Severity: high
- Cause: the organization is read from localStorage on each render instead of once per page load, although `switchOrg` relies on a full load for a switch.
- Proposed fix: read the choice once per page load (module state, or sessionStorage per tab with localStorage as the start value for new tabs) in ui/src/org/useOrg.ts.
- Proof: "SHELL-24 ..." R2 and R3, 2 of 2 each; "SHELL-25 ..." R3, 2 of 2 (control: moving the range before the switch keeps the change). Saving at once in tab 1, without another step, still goes to the right organization (SHELL-8, green).

#### SHELL-2: A page opened without a connection never says so; the old page stays under the new address
- Where: every navigation; ui/src/app/baseRoutes.tsx:81-85 (`currentUser`)
- Steps: on /dashboards lose the connection, click "Reports", wait 15 s.
- Expected: a message that the server cannot be reached, with "Try again".
- Actual: "Reports" is marked in the navigation and the address is /reports, the page still shows the dashboards list; no message.
- Severity: medium
- Cause: each navigation waits for `GET /api/me`; offline this read is paused, not failed (see SHELL-1), so the route neither opens nor fails.
- Proposed fix: with SHELL-1 the read fails; then keep the page and show the error (see SHELL-4).
- Proof: "SHELL-2 ..." R2, 2 of 2. In R1 it was red once and green once: that version searched the whole page for words such as "connection", so R1 does not count.

#### SHELL-3: Without a connection the search says "Nothing found. Try fewer letters."
- Where: Ctrl+K; ui/src/shell/CommandPalette.tsx:421
- Steps: find a dashboard through the search, close it, lose the connection, search for the same name without its last letter, wait 10 s.
- Expected: a message that the search does not work now.
- Actual: "Nothing found. Try fewer letters." for a dashboard that exists.
- Severity: medium
- Cause: `searching` is `isFetching && data === undefined`; a paused read is not fetching and has no error, so the text falls through to "no results".
- Proposed fix: SHELL-1, and take "no results" only from an answer (`results.isSuccess`).
- Proof: "SHELL-3 ..." R1 and R2, 2 of 2 each

#### SHELL-4: A short failure of the server replaces a dashboard being edited with an error page
- Where: every navigation, also a change of the address's search only; ui/src/app/baseRoutes.tsx:81-85 and 283-304, error page in ui/src/pages/StatusPages.tsx
- Steps: edit a dashboard (unsaved title); `/api/me` answers 503 for a few seconds (a restart); move the time range.
- Expected: the dashboard stays, a message tells of the failure.
- Actual: the whole app, sidebar included, gives way to "Kalzit could not load". After "Try again" the dashboard and the unsaved title are back.
- Severity: medium
- Cause: the session is read anew on each navigation, a new time range included, and a failure is thrown to the root error page although the account is already known.
- Proposed fix: in `currentUser`, when the read fails with a network or 5xx error and an account is cached, go on with the cached one (a 401 still leads to sign-in); do not ask when only the search changed.
- Proof: "SHELL-4 ..." R2, 2 of 2 (R1: mistake in the spec)

#### SHELL-6: Unsaved dashboard changes are dropped when the session ends, though the same person signs in again
- Where: /dashboards/:id; ui/src/app/app.tsx:46, ui/src/api/auth.ts:302, ui/src/features/dashboards/draftStore.ts
- Steps: change a dashboard, let the session end, Save. "Leave without saving?" appears over the save dialog; choose Leave, sign in as the same person.
- Expected: the sign-in page promises "After signing in you continue where you left off", so the change is there, as after a reload.
- Actual: the dashboard opens as last saved; the change is gone.
- Severity: medium (the question warns; signing in in a second tab is a way around)
- Cause: a 401 runs `forgetAccountData`, which deletes all drafts, although each draft carries its account's id and is only read for that account.
- Proposed fix: on an ended session keep the drafts and drop them at sign-in when another account signs in (LoginPage.tsx:200); no leave question for this navigation when the draft is kept.
- Proof: "SHELL-6 ..." R2, 2 of 2 (control: the draft survives a reload)

#### SHELL-21: The search does not find "Alerting" and "Reports"
- Where: Ctrl+K; ui/src/shell/CommandPalette.tsx:166, ui/src/features/alerting/nav.ts:91, ui/src/features/reports/nav.ts:28
- Steps: as an admin who sees Alerting and Reports in the navigation, press Ctrl+K and type "Alerting" (or "Reports").
- Expected: the page is offered, as "Data sources" is.
- Actual: "Nothing found. Try fewer letters."
- Severity: medium
- Cause: these entries have `visible: () => false` and appear through the hook `useGranted`; the search only asks `visible`. "Ask" is built the same way (ui/src/features/ai/chat/nav.ts:30; read in the code, not run). The handbook's links into the app use the same rule (ui/src/handbook/appLinks.ts:35), but no page links there today.
- Proposed fix: one hook that lists the navigation entries a person sees, `useGranted` included, used by the sidebar and the search.
- Proof: "SHELL-21 ... Alerting", "SHELL-21 ... Reports" R2, 2 of 2 each (control "Data sources" green)

#### SHELL-12: Enter right after typing in the search opens something else
- Where: Ctrl+K; ui/src/shell/CommandPalette.tsx:122 and :370
- Steps: open a dashboard, go to Reports, press Ctrl+K, type "Data sources" quickly and press Enter at once.
- Expected: Data sources opens (it does after a pause).
- Actual: the most recently opened dashboard opens.
- Severity: medium
- Cause: the list follows the text 150 ms late; Enter runs the first entry of the list for the empty field.
- Proposed fix: pass `waiting: text.trim() !== query` to `useCombobox` (it has this option) and run the entry once the list fits, or filter the local entries without the delay.
- Proof: "SHELL-12 ..." R2, 2 of 2 (control with a pause works; R1 used "Alerting" and ran into SHELL-21)

#### SHELL-16: The time range picker shows other times than the ones entered when it opens again
- Where: /dashboards/:id; ui/src/features/dashboards/RangePopover.tsx:92 (state), :54 (stored form)
- Steps: time zone Europe/Berlin; enter From 2026-12-10 08:00, To 2026-12-10 18:00, apply, open the picker again.
- Expected: 2026-12-10 08:00 and 18:00.
- Actual: `2026-12-10T07:00:00.000Z` and `2026-12-10T17:00:00.000Z`: an hour off and in a form nobody typed, above a note "Times in Europe/Berlin".
- Severity: medium
- Cause: the fields start from the stored UTC text.
- Proposed fix: start the fields with the wall time in the zone in effect for absolute values (`wallOf`), relative ones as they are; do not store an unchanged field again.
- Proof: "SHELL-16 ..." R2, 2 of 2 (R1 ran in UTC and does not count)

#### SHELL-14: Two quick theme changes: the first one comes back
- Where: account menu; ui/src/preferences/preferences.ts:237 (`usePreferenceChange`, `onSuccess`)
- Steps: choose Dark, half a second later Light, while the answer to the first change takes 3 s.
- Expected: Light stays.
- Actual: Light shows, then the page turns dark when the first answer arrives.
- Severity: medium
- Cause: every answer is applied, also when a newer change is on its way. The language and the other preferences use the same code (theme shown).
- Proposed fix: a mutation `scope` for the account, so changes go one after the other, and apply an answer only when no newer change waits (`isMutating` is 1).
- Proof: "SHELL-14 ..." R1 and R2, 2 of 2 each (the first answer is held back by the test)

#### SHELL-18: Picking a day with the keyboard throws the focus out of the time range picker
- Where: time range picker; ui/src/features/dashboards/RangePopover.tsx:266 (`key={calendar}`) and `pick`
- Steps: open the calendar for the start with the keyboard, choose a day with an arrow key and Enter; do the same for the end.
- Expected: the focus goes to the calendar for the end, then to the field or its button.
- Actual: both times the focus falls to the page itself; a keyboard or screen reader user starts again.
- Severity: medium
- Cause: the calendar is mounted anew for the end and removed after it; nothing takes the focus.
- Proposed fix: in `pick`, focus the new calendar's day, and after the end the end's calendar button, as `DateField` does.
- Proof: "SHELL-18 ..." R1 and R2, 2 of 2 each

#### SHELL-22: A team switch that fails says nothing
- Where: organization menu; ui/src/org/teamContext.ts:129 (`useChooseTeam`)
- Steps: choose another team in the organization menu while the server answers 500.
- Expected: an error message.
- Actual: the menu closes, the old team stays, no message.
- Severity: medium
- Cause: the mutation has no `onError`, and its caller (ui/src/shell/OrgSwitcher.tsx) reads no error.
- Proposed fix: `onError` with `showErrorToast` in `useChooseTeam`.
- Proof: "SHELL-22 ..." R2, 2 of 2

#### SHELL-10: With storage refused or full, switching the organization does nothing and says nothing
- Where: organization menu; ui/src/org/useOrg.ts:71, ui/src/lib/storage.ts (`writePreference`)
- Steps: the browser refuses to write to localStorage (full); choose the other organization.
- Expected: the other organization opens, or a message says why not.
- Actual: the app loads anew in the old organization, no message; the other one cannot be reached.
- Severity: medium (rare)
- Cause: the choice only travels through localStorage, and a failed write is swallowed.
- Proposed fix: let `writePreference` answer whether it worked; fall back to sessionStorage, else show a message instead of loading anew.
- Proof: "SHELL-10 ..." R1 and R2, 2 of 2 each

#### SHELL-13: Typing on a long select loses the first letter
- Where: selects with 12 or more options; ui/src/components/Select.tsx:267 and the control's key handler; seen on the time zone on /account
- Steps: focus the closed time zone select, type "Lisbon".
- Expected: the list opens with "Lisbon" in its search.
- Actual: the search holds "isbon".
- Severity: low
- Cause: the first key opens the list as type-ahead; the search field then takes the focus and gets only the rest.
- Proposed fix: in a select with a search, open with the typed letter as the search text.
- Proof: "SHELL-13 ..." R1 and R2, 2 of 2 each

#### SHELL-17: A time with 99 seconds is accepted and moved
- Where: time range picker; ui/src/features/dashboards/timeRange.ts:160
- Steps: enter From 2026-12-10 10:00:99 and apply.
- Expected: "The start is not a time", as for 10:99.
- Actual: the range starts at 10:01:39.
- Severity: low
- Cause: the check for a real time compares month, day and hour after normalizing, not minute and second.
- Proposed fix: compare minute and second as well; a unit test in timeRange.test.ts.
- Proof: "SHELL-17 ..." R1 and R2, 2 of 2 each (control 10:99 is refused)

#### SHELL-19: An open calendar does not follow a typed date
- Where: time range picker and the date field of the audit log; ui/src/components/Calendar.tsx:84
- Steps: open the calendar, type a day in another month into the field beside it.
- Expected: the calendar shows that month with the day marked.
- Actual: it stays on the old month, where no chosen day is to be seen.
- Severity: low
- Cause: the shown month is state set once when the calendar opens.
- Proposed fix: move the shown month when `start` changes from outside.
- Proof: "SHELL-19 ..." (time range) R1 and R2, "SHELL-23 ..." (audit log) R3, 2 of 2 each

### Checked and fine

In the browser, green 2 of 2 (R1 to R4):
- Connection lost while /, /dashboards, /data-sources, /explore, /alerting and /reports load, then back: content or a way to load it, nothing stays busy.
- Back and forward through ten pages show the right page and heading; Back to a long list returns to the scroll position.
- Back under the open search on a changed settings page closes the search first.
- Session ended while reading: sign-in leads back to the same address with its time range. "Cancel" on an edited dashboard after the session ended keeps the change and says that the session ended.
- Saving in one tab right after a switch of the organization in another goes to the right organization.
- Undo from another page, double-clicked, takes the change back once.
- Double click with 80 ms between, and Enter twice, make one folder, one team, one dashboard. (Two clicks with no time between them, as only a program does, make two folders and two dashboards: the button is disabled only with the next drawing.)
- Quick clicks on the star: shown and stored state agree.
- Escape: list in a dialog, then the dialog; menu in the phone's drawer, then the drawer; focus returns to the opener. Home and End in the account menu.
- Reversed, future and very long ranges (now-9999y): a message or a working page.
- A late answer to an earlier search on /dashboards does not replace the newer one.
- A dialog keeps text and focus while the system's theme changes.
- A query typed in Explore survives a failing `/api/me`.
- 21 pages at 320 px and at 640 x 400 px (200 % zoom of 1280 x 800): neither page nor main area scrolls sideways.
- 15 pages open with localStorage and sessionStorage refused, no uncaught error.
- Random steps (links, back, forward, search, menus, help, sidebar, window sizes, three fast clicks), seeds 11, 29 and 47, 70 steps each: no uncaught error, no error page, no layer left open.

Read to the end in the code, no fault found: clock-change arithmetic (zonedTime.ts, timeRange.ts), Undo closures of settings pages after leaving, back-guard stacking, tag input, number stepper.

### Not proven

- The day the clock changes (2026-10-25, Berlin) through the picker: the line shows 00:00:00 to 23:59:59 as it should, but the spec stopped at its own wrong expectation of a German date format (the default follows the browser, here American), so the resulting address was not checked.
- Reordering pins and the "Pin dashboard" dialog during slow answers: nothing found in the code, not run.

### Not covered

- The language switched while a dialog is open (no way to do it through the interface was found; only the system theme was tried).
- Two tabs with different languages.
- Every kit component by keyboard: only dialog, select, menu, drawer, calendar and search were driven; tabs, multi-select, tag input, segmented control, sliders, table and tree were read or left out.
- 12 h clock input and German date input beyond reading; typing in the phone's own keyboard.
- An update of the server's version (existing specs cover it); the shortcuts help, handbook and sign-in pages beyond a short read.
- Firefox, WebKit and Windows.

## Crawler

Runs: the whole crawl 52989839610 (15 jobs), panels with their sheets 52987903584 and 53001670753, pictures of each kind 53001670753, confirmations 53004191826. The crawler opened 164 kinds of page in 32 combinations of role, language, theme and width (4,696 openings), used about 37,000 controls in ten of them and opened about 8,000 menus, lists and dialogs. No uncaught exception, no error of our own in the console, no missing translation key, no focus lost after Escape and no layer that Escape does not close.

A test of the crawler passes also when the walk through its page breaks off or the page does not become ready: both are written into the report (`broke`, `notReady`), so "all passed" says only that the pages were opened. The runs above did not count these pages; the run now prints both numbers at its end.

#### CRAWL-1: The time range cannot be changed while a playlist plays
- Where: `/dashboards/playlists/{id}/play`; `ui/src/features/dashboards/PlaylistPlayer.tsx:80-86`
- Steps: play a playlist; choose "Last hour", or press the buttons to go back, forward or zoom out
- Expected: the dashboard shows the chosen range
- Actual: nothing happens; the range stays "Last 6 hours". Desktop and phone, every role
- Severity: medium
- Cause: `onDisplay` takes only `viewPanel` and `mode`; `from` and `to` are dropped (by reading, `editPanel` and `edit` too: "Edit" in a panel's menu)
- Proposed fix: keep `from` and `to` in the player's state (for the dashboard shown, or for the whole playlist) and pass them in `display`; leave out what the player cannot do. File: `PlaylistPlayer.tsx`
- Proof: "the time controls work while a playlist plays", "the time range chosen while a playlist plays is used", run 53004191826, 2 of 2 each; the crawler in every "use" variant that reached the page

#### CRAWL-2: "Previous" and "Next" do nothing in a playlist with one dashboard
- Where: the same page; `PlaylistPlayer.tsx:97-101`
- Steps: play a playlist with one entry, press Next
- Expected: the buttons are not offered, or are disabled
- Actual: both look usable and do nothing
- Severity: low
- Cause: the step counts modulo one
- Proposed fix: hide or disable them for fewer than two entries. File: `PlaylistPlayer.tsx`
- Proof: crawler, dead-control, each tried twice, runs 52989839610 and 53001670753

#### CRAWL-3: A long label makes the policies page wider than a phone
- Where: `/alerting/policies` at 390 px, "Check way"; `ui/src/features/alerting/PolicyTree.tsx:385-456`, `ui/src/components/tag.css:18`
- Steps: choose a rule with a long name in "Rule or labels"
- Expected: the labels wrap or are shortened inside the card
- Actual: the label with the rule's name reaches 422 px; the page scrolls sideways and the top bar is wider than the window
- Severity: medium
- Cause: `.tag` has `white-space: nowrap` and no greatest width, so `overflow-wrap: anywhere` of the box around it has no effect
- Proposed fix: in the kit, `max-width: 100%` and an ellipsis with the whole text as tooltip, or wrapping for labels. File: `tag.css`
- Proof: crawler, overflow, runs 53001670753 and 53004191826 (4 openings, German dark and English light)

#### CRAWL-4: 78 scroll boxes let hidden texts stretch the box around them
- Where: 78 of the 106 classes with `overflow: auto` or `scroll` have no `position` (70 once `fix/kit-joint-run` is in). Outside the kit among others: `.panel-card .graph` with its parts `.graph-table`, `.graph__state`, `.paths`, `.graph-timebar`, `.graph-held-table`, `.graph-filterbar__groups`; `.ask__messages` (`chat.css:1007`), `.ask-result__scroll`; `.logs__list` (`logs.css:288`); `.trace`, `.trace-list`, `.trace-grid` (`trace.css:20, 275, 593`); `.doc-tree__list`, `.doc-card`, `.dist` (`documents.css:88, 316, 227`); `.vt` (`panels.css:613`), `.ts__legend`, `.viz-legend`, `.map-table`, `.map-legend`, `.text-panel`; `.hb-nav`, `.hb-toc__list`, `.hb-table` (`handbook.css:73, 140, 332`); `.time-picker__presets`, `.dash-inspector` (`toolbar.css:470, 365`); `.explore-history__list`, `.explore-schema__list`; `.settings-nav__list`; `.help-panel__list`, `.shortcuts-help__nav`, `.shortcuts-help__list`, `.pin-picker`; `.plugin-log`, `.plugin-manifest`; `.steps__table`
- Steps: put an element with `.visually-hidden` (position absolute) far down in such a box, as rows with a control for screen readers have
- Expected: only that box scrolls
- Actual: the text is placed against the next positioned box outside, which then scrolls into nothing. This was the empty graph panel; the crawler found no second case that reaches 32 px outside the graph panel in the seeded data, so for the others this is a cause waiting for content, found by reading the style sheets
- Severity: medium
- Cause: nothing asks for `position: relative` on a box that scrolls
- Proposed fix: one guard, not 78 single finds. A test `ui/src/styles/scrollBoxes.test.ts` with the reader in `ui/src/test/cssCascade.ts` (`readSheets`, `subjectOf`): each class that sets `overflow`, `overflow-x` or `overflow-y` to `auto` or `scroll` must have a `position` other than `static` in some rule for the same class; exceptions stand in a list with a reason (code blocks that hold plain text). Then add `position: relative` where the test is red. Check two things while doing so: popovers and menus placed inside such a box, and sticky heads. A test fits better than a stylelint rule: the project has no stylelint, and the position often stands in another rule or sheet than the overflow. The crawler's `empty-scroll` rule stays as the check in the browser
- Proof: count of the style sheets of feebb6ac0 and of `fix/kit-joint-run`; not a browser proof

#### CRAWL-5: A copy that fails says nothing
- Where: span details of a trace, "Copy" (`ui/src/panels/trace/SpanDetail.tsx:245`); SCIM address (`ServiceAccountsPage.tsx:1013-1021`); by reading also the redirect address of a sign-in provider (`ProviderDialog.tsx:554`, `SamlDialog.tsx:532`), the pattern's text (`PatternBuilder.tsx:516`) and code in the handbook (`Article.tsx:269`)
- Steps: open Kalzit where the browser refuses the clipboard, as on `http://` with a host name; press Copy
- Expected: a message that copying is not possible here, as links of dashboards and analyses give it
- Actual: nothing; the person pastes what was in the clipboard before
- Severity: medium
- Cause: `writeClipboard` answers `false` and the callers show something only for `true`
- Proposed fix: one helper that copies and shows both messages, used by every caller. Files: `ui/src/lib/clipboard.ts` and the callers. Belongs with ADMIN-18
- Proof: crawler, dead-control, each tried twice, in four variants (trace) and three (SCIM)

#### CRAWL-6: "1 Zeilen", "1 Reihen", "its 1 instances"
- Where: history in Explore (`HistoryPanel.tsx:198`), preview of an alert rule (`RulePreview.tsx:154, 161`), dialog to delete a rule (`RulesPage.tsx:138`, `RuleOverviewPage.tsx:389`); by reading also `analyses.export.missing` (`DashboardPage.tsx:2020`)
- Steps: run a query with one row and open the history; evaluate a rule with one series; delete a rule with one instance
- Expected: singular
- Actual: "1 Zeilen", "1 rows", "1 Reihen", "The rule and its 1 instances are removed"
- Severity: low
- Cause: one text for every count
- Proposed fix: `.one` and `.other` as elsewhere, in both languages. A check that a text with `{count}` before a noun has a singular form would find the rest. Files: the ones above and the catalogs `alerting.json`, `explore.json`, `analyses.json`
- Proof: crawler, text rule "plural", in four variants each (history: two)

#### CRAWL-7: "Send confirmation" with an empty address does nothing
- Where: `/admin/server/users/{id}`, "Change…"; `ui/src/features/admin/server/AccountDialogs.tsx:56-61`
- Steps: open the dialog, press "Send confirmation" without an address
- Expected: the field says that it needs an address
- Actual: nothing
- Severity: low
- Cause: `submit` returns without a word when the field is empty
- Proposed fix: set the field's error. File: `AccountDialogs.tsx`
- Proof: crawler, dead-control, each tried twice, in four variants

#### CRAWL-8: Turning off the tips fails without a word
- Where: a tip in Explore, "Turn off tips" and "Close tip"; `ui/src/help/tips.ts:84`
- Steps: press "Turn off tips" while the server answers with an error
- Expected: a message; the tips are still on
- Actual: the tip closes, nothing is said, and the tips come back later
- Severity: low
- Cause: `usePreferenceChange(userId, {})` without `onFailed`
- Proposed fix: show the usual message for "Turn off tips"; "Close tip" may stay quiet. File: `tips.ts`
- Proof: crawler, silent-refusal, each tried twice, runs 52989839610 and 53001670753

#### CRAWL-9: In a narrow trace panel the bars have no room
- Where: trace panel, 6 columns wide on a desktop; `ui/src/panels/trace/trace.css:602`
- Steps: make a trace panel 6 columns wide
- Expected: bars that can be compared, or the list without them
- Actual: about 10 px for the bars; both ends of the time axis lie on each other, and the panel scrolls sideways
- Severity: low
- Cause: the narrow form is chosen for every panel, not by its width
- Proposed fix: a container rule for small widths, as on the trace list. File: `trace.css`
- Proof: crawler with sheets, empty-scroll sideways, 6x5 and 6x10, runs 52987903584 and 53001670753 (3 of 3)

#### CRAWL-10: The period list of the audit log lies on the window's edge
- Where: audit log at 1280 px, "Period"; the popover of the filter
- Steps: open the list
- Expected: the usual distance to the edge
- Actual: it reaches the edge, over the scroll bar's room
- Severity: low
- Cause: not looked up; the placement seems to count the window's width without the scroll bar's gutter
- Proposed fix: clamp to the width beside the gutter in the shared placement
- Proof: crawler, overflow, seven openings in three variants

#### CRAWL-11: On a phone "Refresh" covers the time range in a playlist
- Where: a playlist at 390 px, after "View … alone" in a panel's menu; `ui/src/features/dashboards/toolbar.css:162`
- Steps: play a playlist, open a panel's menu, "View … alone"
- Expected: the two buttons stand beside each other
- Actual: they share 9 px
- Severity: low
- Cause: not looked up; the phone's toolbar holds the player as well
- Proposed fix: let the time range shrink or wrap there. File: `toolbar.css`
- Proof: crawler, overlap, two variants (server admin and editor, English)

### Looked at and no fault
- Two scroll bars side by side in small graph and trace panels: deliberate (`data-scroll-nested` says why); the sheet scrolls inside a panel that is lower than its least height. With the graph sheet's fix applied in the test page, no graph, map, table or documents panel scrolls into nothing in five sizes and two widths.
- The room at the lower edge of editors belongs to the save bar.
- "Overlaps" of links in the handbook on a phone are the finger room of links in running text.

### Not covered
- 512 controls in 73 openings were not reached within the time of a test; menus were followed one level deep.
- What a control does after the server accepts it: the crawler refuses every change. The other areas drive those.
- Pages a role may not see count as opened, with only the refusal on them.
