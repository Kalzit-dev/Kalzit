## Improved

- API: comments on dashboards and panels, with answers, mentions and marking as done
  (docs/api/comments.md). They are off until a server admin turns them on; an organization can turn
  them off for itself or let only those comment who may edit the dashboard. A server
  setting says what new organizations start with.
- Roles: the new permission `comments:write`. The built-in roles have it. Custom roles that exist
  already do not: people with such a role read comments and write none until someone adds the
  permission. After going back to 0.9.1, saving a custom role there removes it again.
