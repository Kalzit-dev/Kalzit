# Sign-in page

How the pages before sign-in look and what they say: picture, colors, layout, footer links,
announcement, texts per language and the sign-in methods on the page. **Everything here is public
the moment it is saved.** The public answers hold only what the page shows: never who changed it, the
name of an uploaded file, a method that is not shown, or an announcement outside its time.

Two rules hold whatever is set, and the server checks both:

- The page stays readable. Text and fields stand on a surface of the design, never on the picture,
  and an accent color without enough contrast is refused.
- The page keeps a way in. The last way cannot be taken off it, and `/anmelden/lokal` always exists,
  in the standard look.

## Settings

Server settings (`GET /admin/settings`, `PATCH /admin/settings/{key}`,
[settings](settings-dashboards.md)); they apply at once.

| Key | Default | Accepts |
|---|---|---|
| `signin.layout` | `"split"` | `"split"` (a picture area next to the form), `"full"` (the picture behind it), `"none"` |
| `signin.form_side` | `"left"` | `"left"`, `"center"` (not with `split`), `"right"` |
| `signin.picture_focus` | `{"x": 50, "y": 50}` | whole percentages 0 to 100: the point that stays visible when the picture is cropped |
| `signin.picture_dim` | `30` | 0 to 80 percent of the surface's color over the picture (dimmed in dark themes, lightened in light ones) |
| `signin.scheme` | `"visitor"` | `"visitor"`, `"light"`, `"dark"` |
| `signin.accent` | `""` | empty (the server's), a name of `appearance.accent` or `#rrggbb` |
| `signin.logo_size` | `"small"` | `"small"`, `"medium"`, `"large"` (24, 40, 64 pixels high; over a picture at most as high as the bar with language and theme) |
| `signin.logo_position` | `"form"` | `"form"`, `"corner"`, `"panel"` (in the picture area; above the form where there is none) |
| `signin.links` | `{}` | `{imprint, privacy, support: {target, shown}, own: [{label: {de, en}, target, shown}], hintHidden}`, at most two of your own |
| `signin.banner` | `{}` | `{text: {de, en}, kind: "note" or "warning", from, until}`; one line of up to 300 characters; `until` is required and at most 90 days ahead (Unix milliseconds) |
| `signin.texts` | `{}` | `{welcome, notice, organization, serverName}`, each `{de, en}` with the limits of the setting of the same name |
| `signin.methods` | `[]` | read-only here, see "Methods on the page" |

An accent is checked on every surface it can stand on: light and dark while the visitor chooses,
else only the chosen one. It needs 3:1 against the surface and 4.5:1 for the label on the main
button. Settings that only fit together go into one `POST /admin/settings/batch`, which checks the
values as they are after all of its changes.

A link target is an `http://` or `https://` address without user name and password, a `mailto:`
address, or a path on this server (`/seite/imprint` for an own page). `javascript:`, `data:` and
every other scheme are refused.

A text in the language of the page comes first, then the server's default language
(`appearance.default_language`), then the other one. The settings with one text for all languages
(`signin.welcome`, `signin.notice`, `signin.organization`, `signin.server_name`) stay: the settings
page writes them along, so 0.9.1 still shows a text after going back. Where such a setting says
something else than both languages, it was changed on its own and counts.

## `GET /branding`

Public; `?lang=de` or `?lang=en` asks for the texts of one language (else the default language). `signIn`
holds, next to the fields in [settings](settings-dashboards.md#get-branding):

```json
{
  "layout": "full", "formSide": "center",
  "picture": { "contentType": "image/jpeg", "sha256": "9f2c...", "x": 70, "y": 35, "dim": 30 },
  "scheme": "dark", "accent": "#e0a14a", "logoSize": "medium", "logoPosition": "form",
  "links": [{ "kind": "imprint", "label": "", "target": "/seite/imprint" }],
  "banner": { "text": "Maintenance on Saturday", "kind": "warning" }
}
```

`picture`, `accent` and `banner` are `null` without one. A link without a target, one not shown and
one to an own page that does not exist are left out. Only links of the kind `own` have a `label`.

## The picture

- `GET /branding/sign-in-picture`: public, the file. `ETag`; with `?v=` and the start of the current
  hash it is cached for good, else checked every time. `404` without a picture.
- `GET /admin/branding/sign-in-picture`: `{current, previous}`, each
  `{contentType, sha256, width, height, bytes, fileName, updatedAt, updatedBy}` or `null`. The
  routes below answer the same.
- `PUT /admin/branding/sign-in-picture`: `{"data": "<base64>", "fileName": "harbor.jpg"}`. PNG, JPEG or
  WebP up to 2 MB and 4,096 pixels per edge.
- `DELETE /admin/branding/sign-in-picture`: takes it out of use and keeps it as the previous one.
- `POST /admin/branding/sign-in-picture/restore`: current and previous change places.

The type is read from the content, not from the name. The server writes the file again from the parts
that make the picture; EXIF (place, camera), comments, thumbnails, color profiles and anything after
the end are left behind. Only the turn a camera noted stays. SVG files, moving pictures and JPEGs in
print colors (CMYK) are refused. The picture is stored in Kalzit's database; a web address cannot be
set.

## Own pages

Up to five text pages (imprint, privacy) at `/seite/<slug>`, for a server without a website of its
own. They are public.

- `GET /pages/{slug}?lang=en`: public, `{slug, title, text}` in one language.
- `GET /admin/pages`: `{items: [{slug, title: {de, en}, text: {de, en}, version, updatedAt}]}`.
- `PUT /admin/pages/{slug}`: `{title, text, version}` with version 0 for a new page. A title up to 80
  characters, a text up to 50,000 with the Markdown marks of the notice plus headings and lists;
  never HTML.
- `DELETE /admin/pages/{slug}`: `204`.

## Methods on the page

Which methods the page shows, in what order and with which label. The first one shown is the main
button.

### Hiding is not turning off

A method that is not shown stays set up. Whoever knows its address (`/anmelden?weg=<slug>`,
`weg=passkey`, `weg=password`) signs in with it as before, and so does everyone who has an account
there. It is no protection and no secret. To end a method, pause the provider or turn password
sign-in off ([single sign-on](sso.md)). An older version of Kalzit does not know this setting and
shows every method again.

- `GET /admin/sign-in/methods`: `{methods: [{id, kind, slug, name, enabled, label: {de, en}, shown}],
  arranged, passwordForm, localSignIn, directories, version, readOnly, ignored}`. `id` is `passkey`,
  `password` or the provider's id; `label` is empty for "Sign in with {name}". `directories` names the
  LDAP directories: they have no button, their accounts use the password form.
  `enabled` is `false` for a paused provider, and for `passkey` where this address cannot use passkeys
  (an IP address instead of a host name) or where they or password sign-in are off.
- `PUT /admin/sign-in/methods`: `{methods: [{id, label, shown}], passwordForm, version, arranged?}`. An
  empty list goes back to the order without a choice. `arranged: false` does the same and puts the
  providers in the order of the list, without labels and with every method shown; that is how the
  settings undo the first change. `version` counts the methods and the local sign-in together, as in
  `GET /admin/sign-in/local`; when either has changed since, the answer is `409 version_conflict`
  with the `current` state. The order is also written to the providers' own list
  (`PUT /admin/sign-in/order`), and an order set there is taken over here.

A change after which the page has no way in is refused with `sign_in_page.last_method`, here and in
`PUT /admin/sign-in/local`: a way in is a provider's button, or the password form while password
sign-in is on or a directory is connected. A passkey alone is none, since not everyone has one. When
the last shown provider is paused or deleted later, the page shows whatever is left.

`GET /auth/providers?lang=&way=` ([single sign-on](sso.md)) is the public list.

## When nobody gets in

1. `/anmelden/lokal` is the password form for local accounts and the break-glass admin. It never has
   the picture, colors, layout, announcement or labels set here, and it cannot be hidden.
2. `kalzit signin-page reset` on the server puts every setting of this page back to its default. It
   needs no sign-in, and the server may run; it follows within 30 seconds. The picture is kept as the
   previous one, own pages stay.
3. `KALZIT_SIGNIN_PAGE=default` in the server's environment ignores the settings as long as it is set
   and keeps them.

The audit log records both as `signin_page.reset` and `signin_page.ignored`.

Other actions: `branding.sign_in_picture_updated`, `branding.sign_in_picture_removed`,
`branding.sign_in_picture_restored`, `branding.page_saved`, `branding.page_deleted`,
`sso.methods_changed`.

## Reasons

| Reason | Params | When |
|---|---|---|
| `sign_in_page.split_centered` | | `422`: a centered form with the split layout |
| `sign_in_page.accent_contrast` | `color`, `surface`, `ratio` | `422`: the accent has too little contrast; `surface` is `light`, `dark` or `label` |
| `sign_in_page.banner_end` | | `422`: the announcement ends more than 90 days ahead |
| `sign_in_page.last_method` | | `409 conflict`: the page would have no way in |
| `sign_in_page.picture_type` | | `422` on `data`: not a PNG, JPEG or WebP picture |
| `sign_in_page.picture_damaged` | | `422` on `data`: the file ends early or contradicts itself |
| `sign_in_page.picture_animated` | | `422` on `data`: a moving picture |
| `sign_in_page.picture_cmyk` | | `422` on `data`: a JPEG in print colors |
| `sign_in_page.picture_pixels` | `width`, `height`, `max` | `422` on `data`: an edge is too long |
| `sign_in_page.picture_bytes` | | `422` on `data`: larger than 2 MB |
| `sign_in_page.slug_invalid` | | `422` on `slug`: not 1 to 40 of `a-z`, `0-9`, `-` |
| `sign_in_page.page_limit` | `max` | `409 conflict`: there are five own pages |
