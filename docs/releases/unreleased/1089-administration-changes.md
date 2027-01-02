## Improved

- Teams: the members of a team are searched over the whole team, not only over the part shown, and
  "Add member" finds everyone in the organization who can be added.
- Service accounts: copying a new token says for everyone to see whether it worked.

## Fixed

- Administration and account: two changes made quickly one after the other are both saved (settings,
  allowed origins and methods, permissions of a role, roles of members and teams, quotas, time zone
  and regional format), and what you type while an earlier change is being saved stays.
- Settings: a value whose save failed can be sent again with Enter, "Keep saved value" shows the
  saved value, and a value refused after you left the page is reported instead of lost.
- Mail server, certificates, map images and backup target: if someone else saved in the meantime,
  the form keeps what you typed, says so, and can be saved or removed.
- Administration: forms let go of typed values once they are done.
- Mail server: a port outside 1 to 65535 is refused at its field instead of being replaced, and a
  change made while the test runs no longer counts as tested.
- Network profiles and new roles: leaving the page asks first when something is not saved.
- Members: the question about your own role no longer shows the error of an earlier change, and an
  expired invitation that could not be removed says so.
- Audit log: a double click on "Older" skips no page.
