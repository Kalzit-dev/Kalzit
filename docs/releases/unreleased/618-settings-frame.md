## Improved

- Settings and administration are two places now: Account (Konto) for your own settings (profile and language, sign-in and security, keyboard shortcuts, your shares) and Administration (Verwaltung) for the organization and the server. The main navigation has one entry, Administration, in place of Members, Settings and Administration; Account opens from the account menu.
- Administration has one section list with a switch between the organization and the server, the sections in small groups (people and permissions, settings, operations; on the server people, access, basics, features, operations), and the trail on top names the level and the section.
- Every section has a new address, such as `/admin/org/members`, `/admin/server/network` or `/account/profile`. Old bookmarks and links to `/settings/…` and `/admin/…` lead to the new addresses, a setting's anchor included.
- Each section sits in one column in the middle of the page: narrower for settings, wider for lists.
- About Kalzit opens from the Help menu for everyone.

## Fixed

- When the server does not answer for the organization (an error, or a refusal), the settings pages no longer ask for it again without end: the account, transfer and own-shares pages sent up to some 1,500 requests in 15 seconds.
- The quota and delete cards in the organization's settings wait for the settings card, so the page no longer jumps when it arrives.

## Checklist for Windows (manual)

- Open an old bookmark such as `/settings/network`: it opens Administration > Server > Network and HTTPS.
- In Administration, switch between Organization and Server: the list changes, and switching back opens the section used last.
- Sign in as a viewer: the sidebar shows no Administration; Account opens from the account menu.
