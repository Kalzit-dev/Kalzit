# Compressing what Kalzit sends

For PERF-U4 ([sources-and-timeouts.md](sources-and-timeouts.md)). Written on 2026-12-28 from the
code and the documents. It is a list of what to settle before a build, not a security review.

**Decided on 2026-12-28:** 0.9.0 sends the UI's own files in gzip, packed when they are
built. Answers of the API are not compressed; that comes later, after a measurement and a
security review.

## The UI's own files

`npm run build` leaves the text files of the bundle in gzip only (`ui/scripts/pack.mjs`), the
binary holds them that way, and `server/src/web.rs` sends them as they are. A client that takes no
gzip gets them unpacked; each file is unpacked once and kept, up to 32 MiB in all. None of the questions below arises: the files are the same for everybody,
hold no secret, and nothing is packed while the server answers.

- `Vary: Accept-Encoding` on every packed file, so a cache in between keeps the two forms apart.
- These files have no ETag, before and after: `assets/` is immutable by its hashed names, the
  others are asked for again each time. An ETag, if one is added, needs a value per form.
- `HEAD` answers like `GET`, without the body.
- `index.html` is written per request (the sub-path) and stays as it is. Pictures and fonts are
  packed by their own formats. An organization's logo and the files of plugins go their own ways
  and are not touched.

## Answers of the API

What has to be settled first:

| Question | What it means here |
|---|---|
| A secret beside text somebody else chose, in one compressed answer | The size of a compressed answer depends on both, so size alone can say something about the secret, also through TLS. Answers of sign-in, account, token, link and contact point routes are never compressed. |
| Query answers | They can hold a value of a variable beside data of the source. The review has to say whether that is acceptable, for signed-in people and for public links. |
| Streams | AI answers, graph streams, held results and NDJSON exports send piece by piece; compressing must not hold a piece back. Left out. |
| Downloads | Excel, PDF and ZIP files are compressed by their format; update files name their length. Left out. |
| Ranges | The server answers none today. A compressed answer must not start to offer them. |
| ETag and caches | A form of its own needs an ETag of its own, and `Vary: Accept-Encoding` is added to `Vary: Origin`, not put in its place. |
| A proxy that compresses too | It normally passes on what is compressed already. Whoever wants the proxy to do the work needs a switch in the server. |
| Public pages | The same rule as for query answers. Anybody with the link can cause the work, so it has to count against the link's limits. |
| Cost | It takes processor time for every answer, and many large ones at once compete with the queries. It needs a smallest size, a fast level and a limit on how many are compressed at once. |

A measurement from the other direction shows the cost (#857, answers of data sources in gzip): on
the same machine an answer of 2.9 MB took 48 ms instead of 19 ms, at 1 Gbit/s 45 ms instead of
33 ms, and at 100 Mbit/s 71 ms instead of 246 ms. So it helps on slow lines and can cost time on
fast ones.

**Proposal for later:** no layer over everything. A mark per route in the route table, off unless
set, and set only for `POST /query`, its public counterpart, and reads of dashboards and schemas.
A reverse proxy can compress already today, under the same questions.
