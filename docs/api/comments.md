# Comments API

Comments on dashboards and their panels: threads with replies, mentions of people and teams, marking
as done. They belong to the dashboard, not to one of its versions, so writing one saves no version,
and a dashboard managed from files can be commented on too.

Server side: `server/src/comments.rs` (rules, limits, clean-up) and `server/src/routes/comments.rs`.

## Switches

| Setting | Where | Default | |
|---|---|---|---|
| `collaboration.comments_enabled` | server | `false` | Off, comments are kept and every route answers `comments.off`. |
| `collaboration.comments_keep_resolved_days` | server | `0` | Threads are deleted this many days after they were marked as done; `0` keeps them. |
| `collaboration.comments_from_default` | server | `view` | What `comments_from` starts with in a new organization. Existing organizations keep theirs; resetting `comments_from` in one leads back to this value. |
| `collaboration.org_comments_enabled` | organization | `true` | An organization can only turn comments off for itself. |
| `collaboration.comments_from` | organization | `view` | `view`: whoever may read a dashboard may comment on it. `edit`: only who may edit that dashboard. |

## Who may do what

| | Needs |
|---|---|
| Read | read access to the dashboard (`dashboards:read`, by role or grant) |
| Write, answer, change one's own, mark as done, open again, look for someone to mention | read access, `comments:write`, and with `comments_from` = `edit` write access to the dashboard |
| Delete one's own | read access |
| Delete someone else's | write access to the dashboard |

- `comments:write` is an organization-wide permission every built-in role has. `comments_from` counts in
  addition to it and for every role, custom ones included.
- Custom roles that exist when Kalzit is updated do not get `comments:write`: people with such a role read
  comments and write none until someone adds the permission. Nothing is added silently. Giving
  and taking roles counts it as held by whoever reads dashboards, so managing members with such a role
  works as before. Adding it to a custom role, in the API or a provisioning file, needs the permission
  itself.
- A dashboard one may not read answers `404 not_found`, like one that does not exist. API tokens are
  refused (`403`).
- In the trash, whoever may restore the dashboard (`dashboards:delete` on it) reads its comments and
  nobody writes any; everyone else gets `404`. They come back with the dashboard and are deleted with
  it.
- Comments are no part of the dashboard: its model, versions and export, public links, snapshots,
  reports, provisioning files and the AI contain none of them.

## Routes

Below `/api/orgs/{orgId}/dashboards/{dashboardId}`:

| Method and path | Answer |
|---|---|
| `GET /comments?state=open\|resolved\|all&panelId=&limit=&cursor=` | `200 CommentList`, newest thread first; `state` is `open` unless given |
| `POST /comments` | `201 ThreadAnswer` |
| `GET /comments/{threadId}` | `200 ThreadAnswer` |
| `PATCH /comments/{commentId}` `{ "text" }` | `200 ThreadAnswer` |
| `DELETE /comments/{commentId}` | `200 ThreadAnswer` |
| `POST /comments/{threadId}/resolve`, `POST /comments/{threadId}/reopen` | `200 ThreadAnswer`; a thread that is so already stays as it is |
| `GET /mentionable?q=` | `200 { "people": Mentionable[], "teams": { id, name, members }[] }` |

```ts
interface CommentList {
  items: Thread[];
  nextCursor: string | null;
  counts: Counts;
  mayWrite: boolean;
  readOnly: "permission" | "organization" | "trash" | null;  // why not
  mayModerate: boolean;                                      // may delete those of others
}
interface ThreadAnswer { thread: Thread | null; counts: Counts }  // null: the thread is gone
interface Counts { open: number; resolved: number; panels: Record<string, number> }  // open ones by panel
interface Thread {
  id: string;                       // of the comment that opened it
  panelId: string | null;           // null: about the whole dashboard
  panelTitle: string | null;        // as in the last version that had the panel
  timeRange: { from: number; to: number } | null;
  resolvedAt: number | null;
  resolvedBy: Person | null;
  comments: Comment[];              // the one that opened it, then the answers, oldest first
}
interface Comment {
  id: string;
  author: Person | null;            // null: the account was deleted
  text: string;
  mentions: { kind: "user" | "team"; id: string; name: string | null }[];
  createdAt: number;
  editedAt: number | null;
  own: boolean;
  deletedAt: number | null;         // set: a line without text, kept for its answers
  deletedBy: Person | null;
}
interface Person { id: string; name: string }
interface Mentionable { id: string; name: string; job: string; picture: string | null }
```

`POST /comments` takes `{ "text", "threadId" }` for an answer, or `{ "text", "panelId"?, "timeRange"? }` for a new
thread; `panelId` must be a panel of the saved dashboard. A panel that is gone keeps its threads: its
id is then in no panel of the dashboard, and `panelTitle` is its last title. When it comes back, they
are its threads again.

Deleting the comment that opened a thread leaves a line without text while it has answers; without
any, the thread goes. Deleting the last answer below such a line takes the line along.

`text` is Markdown and is stored as written. Whoever shows it uses Kalzit's safe Markdown, without
pictures and HTML.

## Mentions

A text names people and teams by id: `@[user:<id>]`, `@[team:<id>]`. Names are not stored, so none is
left when an account is deleted; `mentions` of the answer has the current names. An id of the text that
is not there belongs to someone who was deleted. A team's name is `null` for readers without
`teams:read`. Anything else that begins with `@` is ordinary text.

Only people and teams who may read the dashboard can be mentioned: a team when at least one of its
members may (of the first 50 looked at), and mentioning it reaches only those. Any other id is refused
with `comments.mention_unknown`, the same answer as for an id that does not exist. Mentions a comment
has already may stay when it is changed.

`GET /mentionable` finds at most 8 people and 8 teams whose name holds `q`, names that begin with it
first. Of a name that fits more than 200 people or teams only the first 200 are looked at, and a search
checks about 600 people at most, the members of teams included: a longer `q` finds the others. It
answers no mail address and leaves out the caller, disabled, service and technical accounts; teams need
`teams:read`.

## Live

On a live connection (docs/api/live.md):

```json
{ "type": "comments", "id": "c1", "dashboardId": "…" }
{ "type": "unsubscribe", "id": "c1" }
```

The server answers `{ "type": "comments", "id": "c1" }` once, and then
`{ "type": "comments", "id": "c1", "threadId": "…" }` whenever a thread of the dashboard changed or
went. Without `threadId`, any thread may have changed. No text is ever sent: the client asks for the
thread, and that request is checked like every other. Access is checked again as for any subscription;
an `error` with the `id` ends it, at once when comments are switched off (`comments.off`). A connection
follows the comments of a dashboard once and of at most 4 dashboards, and asks for 5 in a row, then
one a second (docs/api/live.md, "Limits").

## Limits

| Limit | |
|---|---|
| Text | 4,000 characters; a mention counts as one |
| Mentions in a comment | 20 |
| Comments written, changed or marked per person | 30 a minute |
| Searches for someone to mention per person | 60 a minute, one at a time: the next waits up to 5 seconds for the one before it |
| Open threads per dashboard | 500 |
| Answers in a thread | 200 |

## Audit

`comment.created`, `comment.updated`, `comment.deleted`, `comment.resolved` and `comment.reopened`, on the
dashboard, with `commentId` and `threadId`; never a text.

## Reasons

| Reason | Params | Code | When |
|---|---|---|---|
| `comments.off` | | `409 conflict` | comments are off on the server or in the organization |
| `comments.editors_only` | | `403 forbidden` | the organization lets only those comment who may edit the dashboard |
| `comments.not_yours` | | `403 forbidden` | changing, or without write access deleting, someone else's comment |
| `comments.too_long` | `max` | `422 validation` | the text is too long |
| `comments.too_many_mentions` | `max` | `422 validation` | the text mentions too many |
| `comments.mention_unknown` | | `422 validation` | the text mentions someone who may not read the dashboard or does not exist |
| `comments.resolved` | | `409 conflict` | an answer to a thread that is marked as done |
| `comments.thread_full` | `max` | `409 conflict` | the thread has too many answers |
| `comments.too_many_threads` | `max` | `409 conflict` | the dashboard has too many open threads |
| `comments.too_many` | `max` | `429 rate_limited` | too many comments in a minute |
| `comments.too_many_searches` | `max` | `429 rate_limited` | too many searches in a minute, or one before it still runs |
