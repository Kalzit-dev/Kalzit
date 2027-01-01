# Profiles API

A person's picture and task: what others see next to their name. The task ("Aufgabe") is changed
with `PATCH /me` (docs/api/access.md, "Self service").

## Switches

| Setting | Where | Default | |
|---|---|---|---|
| `collaboration.pictures_enabled` | server | `false` | Off, everyone is shown with their initials. Stored pictures are kept, not served, and nothing can be uploaded. |
| `collaboration.pictures_from_sign_in` | server | `false` | Take the picture from the person's sign-in service. |
| `collaboration.picture_max_bytes` | server | 5 MiB | The largest uploaded file, 100 KiB to 20 MiB. |
| `collaboration.org_pictures_enabled` | organization | `true` | An organization can only turn pictures off for its members. |

The task does not depend on the switches.

## Who sees what

Signed-in people see the picture and the task of everyone they share an organization with
(organizations in the trash do not count, nor those whose sign-in rules refuse the session,
docs/api/access.md), server admins those of everybody. A picture also needs one
shared organization that has pictures on; the person and server admins always see it. For everyone
else the answers are those for an unknown person. API tokens and public links see nothing.

Mails, reports and public pages never show a picture.

## Routes

| Method and path | Who | Answer |
|---|---|---|
| `GET /people?ids=a,b` | signed in | `200 { "items": Person[] }` |
| `GET /users/{userId}/picture?size=&v=` | signed in | `200` the picture, `304`, or `404` |
| `GET /me/picture` | signed in | `200 OwnPicture` |
| `PUT /me/picture?x=&y=&size=` | signed in | `200 OwnPicture` |
| `DELETE /me/picture` | signed in | `200 OwnPicture` |
| `DELETE /orgs/{orgId}/members/{userId}/picture` | `users:write`, no API tokens | `204` |
| `DELETE /admin/users/{userId}/picture` | server admin | `204` |

```ts
interface Person {
  userId: string;
  job: string;            // "" for nothing
  picture: string | null; // the version that shows; null: show initials
}

interface OwnPicture {
  enabled: boolean;          // false: pictures are off on this server
  picture: string | null;    // the version that shows
  origin: "own" | "provider" | null;
  removedAt: number | null;  // an administrator removed the last one (Unix ms); null after an upload
  maxBytes: number;
  maxUploadsPerHour: number;
  uploadsLeft: number;       // of these, now; refused files count too
}
```

**`GET /people`** takes up to 100 ids. People the caller may not read about are left out, without a
word about them.

**`GET /users/{userId}/picture`**: `size` is 64, 128 (the default) or 256. The answer is always
`image/jpeg`. Put `picture` of the routes above into `v`: the address then changes with every new
picture, so an open page shows it at once. The server ignores `v`; the browser keeps the answer and
asks each time whether it still may show it (`private, no-cache` with an `ETag`). The answer carries `Content-Security-Policy: default-src 'none'; sandbox`,
`X-Content-Type-Options: nosniff` and `Cross-Origin-Resource-Policy: same-origin`.

**`PUT /me/picture`**: the body is the file itself. `x`, `y` and `size` (all or none) name the square to
keep, in pixels of the picture as it is shown, that is after the turn its Exif block asks for; without
them it is the largest square in the middle. `size` is at least 64.

The kind is read from the content (PNG, JPEG or WebP, not animated); the file's name and the
`Content-Type` do not count. The sides are read before anything is unpacked: 64 to 10,000 pixels, at
most 40 megapixels. One picture is read at a time, with a memory limit; an upload that waits
longer than 10 seconds answers `503 busy`. Kalzit stores three copies of 64, 128 and 256 pixels, encoded
again as JPEG on white, without anything else of the file. The file itself is not kept, so a different
square needs the file again. To undo a change, send the 256 pixel copy of before;
that is an upload too, so with `uploadsLeft` at 0 a change cannot be undone.

**`DELETE /me/picture`** removes the person's own picture; the one of the sign-in service shows again.
Without an own one it removes the service's, until the service has a different one.

**An administrator** removes both. The same picture of the service does not come back either; the
person may upload one again.

Audit: `user.picture_uploaded`, `user.picture_removed`, `user.picture_removed_by_admin`,
`user.picture_from_sign_in`; never the picture.

## From the sign-in service

After a sign-in, in the background, never as a reason for a sign-in to wait or fail:

| Service | Where the picture is |
|---|---|
| OpenID Connect | the claim `picture`: an address, or a `data:` URL |
| SAML | the attribute `picture`, `thumbnailPhoto` or `jpegPhoto`: an address, or base64 |
| LDAP, Active Directory | `thumbnailPhoto` or `jpegPhoto` of the entry, read with the service account |

Some services let the person choose the address, so Kalzit does not trust it. At the address of an
OpenID Connect issuer (same scheme, host and port) it is asked like the issuer and may not lead
elsewhere. Any other address must be HTTPS and public, checked after the name is resolved and again after
every redirect. Requests go out through the network profile of the sign-in services
(docs/api/network.md); behind a proxy that resolves names itself only the issuer's own address is asked,
since Kalzit cannot check the others. No token and no cookie is sent. The limits of an upload apply. When
the service names no picture any more, the one taken from it goes. An account that a sign-in linked by
its address keeps its picture until the person has confirmed the link.

## Reasons

| Reason | Params | Code | When |
|---|---|---|---|
| `pictures.off` | | `409 conflict` | pictures are off on this server |
| `pictures.too_large` | `maxBytes`, `max` (for people: `5 MB`) | `413 payload_too_large` | the file is larger than allowed |
| `pictures.format` | | `422 validation` | not a PNG, JPEG or WebP file |
| `pictures.animated` | | `422 validation` | an animated picture |
| `pictures.dimensions` | `min`, `max`, `megapixels` | `422 validation` | sides or pixels outside the limits |
| `pictures.unreadable` | | `422 validation` | the file is damaged |
| `pictures.too_many` | `max` | `429 rate_limited` | more than ten uploads in an hour |
