# Kubernetes as a data source (concept, M9)

Status: approved by the owner on 2026-12-15 with all recommendations ("alle Empfehlungen"), D1 to
D20, including the exception in D15 (the two review requests of the connection test). Nothing is
built yet. The board is `docs/design/blueprint/Kubernetes.dc.html`; its last frame lists the
decisions D1 to D20 as taken, the same list as "Decisions" at the end of this page.

The owner decided on 2026-12-15 that Kubernetes becomes a built-in, first-class data source kind
like Neo4j or Prometheus (Rust in `server/src/datasources`, native query editor in the UI), planned
for M9. It is not a plugin. It shows what Kalzit does best: the cluster as a `graph`, its objects
as `documents`, counts, states and usage as `frame`, each in its native shape, and conversions only
as visible steps.

## 1. What it is

- **Kind `kubernetes`**, name "Kubernetes", in the data source picker next to Prometheus and Loki.
  One source is one cluster (D5).
- **Read-only by construction.** The client can only send `GET` requests (get, list and, for live
  updates, watch) to a fixed list of API paths built from the query form; the form has no path,
  method or body of its own. The one exception are the two review requests of the connection test
  (`SelfSubjectAccessReview`, `SelfSubjectRulesReview`), which the API server answers without
  storing anything (D15).
- **Offline.** Kalzit talks only to the cluster's API server (and, through it, to metrics-server
  when present). No outside service, no telemetry, no download.
- **Through Kalzit's own HTTP client** (`crate::http`), so the network profiles (board
  `Network086.dc.html`), the trusted certificate pin, the CA certificate and the opt-in "Zertifikat
  nicht prüfen" work as for every HTTP kind (D1, D14). The kind joins `NETWORK_PROFILE_KINDS`.
- **Address guard.** The API server address goes through the same target check as every source
  (`targets::is_always_blocked` and the target rules): Kalzit's own data and the cloud metadata
  addresses are always refused. Redirects are not followed.

## 2. Connection and settings form

| Field | Type | Notes |
|---|---|---|
| API server address | string, target, required | `https://…`; plain `http` is allowed for any host, as for the other sources, with a warning on the form and in the list that the token then travels in clear text. |
| Sign-in | select, target | "ServiceAccount-Token" (default). Client certificates come later (D2). |
| Token | secret | Kept in the encrypted secret store; never logged, never part of an error. |
| CA certificate (PEM) | text, target | The recommended way for a cluster's own CA. |
| Trusted certificate | common field | SHA-256 pin, as for every kind. |
| Don't verify certificate | bool, target, off | Owner decision 2026-12-08: opt-in, warning on the form and in the list, audited. Only with `https`. |
| Connection via | common field | Network profile. |
| Namespaces | list, optional | Restricts the source to these namespaces (for namespaced roles); empty setting: the whole cluster. |
| Objects per query | number | Default 5,000, at most 50,000 (D13). |
| Show values (ConfigMaps, environment, commands) | bool, off | Off: the masked set of section 4 is masked (D10). |

**Kubeconfig import.** "Kubeconfig einlesen" opens a dialog in the browser: paste or drop the file,
pick a context, and Kalzit fills address, CA and token from it. The file itself is never sent to
or stored by the server, only the filled fields. Contexts with `exec` or `auth-provider` sign-in
(cloud CLIs) cannot be used, because Kalzit never starts programs and works offline; the dialog
says so as a warning on the selected context, and nothing is carried over; it points to the
ServiceAccount below (D2). A kubeconfig's `insecure-skip-tls-verify` and `proxy-url` are never
carried over; the form's "Zertifikat nicht prüfen" and "Verbindung über" are the only ways to get
that behaviour.

**Ready-made access.** The form and the guide carry a copyable manifest: a `ServiceAccount`
`kalzit-reader` in namespace `kalzit`, a `ClusterRole` `kalzit-read` with only `get`, `list` and
`watch` on the kinds below (no `secrets`, D3), the `ClusterRoleBinding`, a long-lived token
`Secret` of type `kubernetes.io/service-account-token`, and the `kubectl` lines to read the token
and CA. A namespaced variant (`Role` and `RoleBinding` per namespace) is next to it.

**Connection test.** Reads `/version`, runs discovery, checks per kind whether it may list it, finds
metrics-server (`metrics.k8s.io`), and asks the API server what the account may do. Saving is
refused when the account may create, update, patch or delete anything, or may read Secrets
(`check_on_save`, D15), with a sentence that names the verbs and kinds and the manifest to use.

## 3. The query editor in Explore

A builder, not a language: **result kind** (one of seven), **kinds** (from discovery, CRDs included),
**namespaces**, **label selector** (with completion of keys and values from the result so far),
**field selector**, and for the graph a **start object** with depth and direction. The stored query
is JSON and is shown below the builder, as for every kind:

```json
{ "result": "graph", "kinds": ["Ingress", "Service", "Deployment", "ReplicaSet", "Pod", "Node"],
  "namespaces": ["shop"], "labelSelector": "app.kubernetes.io/part-of=shop",
  "around": { "kind": "Service", "namespace": "shop", "name": "api", "direction": "in", "depth": 3 } }
```

Variables go in only as values of these fields (namespaces, selector values), never as text that
builds a path. Selectors are parsed and checked before any request.

**Namespaces in a query.** An empty `namespaces` in a query means the source's namespaces setting
(when it is set), never the whole cluster; a namespace outside that list is refused before the
first request. On a namespace-restricted source Kalzit lists no cluster-scoped objects: Node nodes
come only as names from `spec.nodeName` of the pods, Namespace nodes only from the source's list,
both without a fetched object; a notice on the result says so.

## 4. Results in their native shapes

| Result kind | Shape | Content |
|---|---|---|
| Graph | `graph` | Nodes for Namespace, Deployment, StatefulSet, DaemonSet, ReplicaSet, Job, CronJob, Pod, Service, EndpointSlice (folded into the Service edge by default), Ingress, ConfigMap, Secret (name only), PersistentVolumeClaim and Node, plus CRD objects found through owner references. Edges `OWNS` (owner references), `SELECTS` (Service to Pod by selector and EndpointSlices), `ROUTES_TO` (Ingress to Service, with host and path), `MOUNTS` (Pod to ConfigMap, Secret, PVC), `REFERENCES` (env and envFrom), `RUNS_ON` (Pod to Node). Node id `Kind/namespace/name`, properties `uid`, `namespace`, labels, `health`, `problem`, `since`. |
| Objects | `documents` | The objects as the API returns them, without `managedFields` and the last-applied annotation; the masked set below is masked unless the source allows it; Secrets never (they are not read). |
| Counts | `frame` | Kind, namespace, phase or state, count. |
| Pods | `frame` | Namespace, pod, phase, ready, restarts, reason, last termination, node, age. |
| Problems | `frame` | Object, problem (CrashLoopBackOff, ImagePullBackOff, OOMKilled, Pending, Unschedulable, NotReady, unavailable replicas, Service without endpoints, PVC pending), since, detail. |
| Events | `frame` | Time, type, reason, object, message, count; the cluster keeps events for about an hour. |
| Usage | `frame` | CPU and memory per pod or node now, from metrics-server; empty with a notice when it is missing. History comes from a Prometheus source (D6). |

**Masked set (D10).** Every `env[].value`, `command` and `args` (in all containers, init and
ephemeral containers, pod templates of workloads included), and ConfigMap `data` and `binaryData`.
Masking happens on the server, before results become documents, snapshots or public links. Graph
node properties never carry these values, whatever the switch says.

Health (`ok`, `warn`, `error`, `unknown`) and `problem` are worked out by the source with fixed,
documented rules (D9), so the canvas, tables and alert rules all see the same words.

## 5. On the graph canvas

Nothing new in the canvas: the source delivers properties and a style preset uses what is there.

- **Health colouring:** style rules on `health` fill a node with the danger or warning tint and a
  dot; healthy nodes stay neutral. Selection stays a neutral tint with bold text, never an accent
  border or glow.
- **Grouping by namespace:** "Gruppieren" (Graph087) on `namespace`; Nodes stay outside the groups.
- **"Was hängt davon ab?":** on a Service, the start object with direction "in" and depth 3, or the
  canvas step "Erreichbar in n Schritten" against the edge direction.
- **Path Ingress to Service to Pod to Node:** "Kürzester Pfad" (Graph082) between the Ingress and
  the Node, shown in the stronger neutral line.
- **Problems:** a side list "Probleme" with the problem nodes; clicking one centres it.

## 6. Overview dashboard

"Übersicht anlegen" on the source page after a passed test (and in Explore's "Hier anfangen")
creates the dashboard "Kubernetes: Übersicht" from a template in the binary, in a folder the person
chooses; it needs `dashboards:write` there (D11). Rows: stat tiles (nodes ready, pods running,
pods with problems, restarts in 1 h), the problems table, the namespace graph with the style
preset, pods per phase, events, and CPU and memory. The usage row uses the Kubernetes source for
"now"; when a Prometheus source is chosen in the variable `$prometheus`, it shows history from
kube-state-metrics and cAdvisor series. A data source variable `$cluster` switches clusters (D5).

## 7. Alerting

Rules work on frame results as for every source (rule = stored query, explicit reduce, condition).
The dashboard offers four templates the person may create, none is created by itself (D12):
pods in CrashLoopBackOff for 5 minutes, a Node not ready, a Deployment with unavailable replicas
for 10 minutes, a PVC pending for 15 minutes. Each template's filter is an explicit, visible
step of the rule's query (for example "Filtern: reason = CrashLoopBackOff"), followed by the
reduce and the condition; no hidden query option filters. Graph rules (Graph088) work on the graph result too;
no Kubernetes-specific rule logic.

## 8. Rights

- Kalzit: free queries need `datasources:query` on the source (editor and up); viewers run only
  stored queries of dashboards they may read; creating and changing the source needs
  `datasources:write`; the token is only in the secret store, never sent to the browser.
- The cluster: the ServiceAccount's RBAC is the upper bound of what anyone sees through the source.
  Kalzit does not map Kalzit people to Kubernetes users. A `403` for one kind leaves that kind out
  and says so in a notice; it does not fail the whole query.
- Every query is checked on the server against the source's namespaces setting.
- Helper endpoints, all checked on the server: discovery with CRDs and the suggestions for labels
  and namespaces need `datasources:query` and obey the source's namespaces and the masking; the
  `$namespace` variable query of a viewer must be the stored variable query of a dashboard they
  may read (own variable queries need `datasources:query`); "Übersicht anlegen" needs
  `dashboards:write` in the folder; the connection test with its two review requests needs
  `datasources:write`.
- Audit: creating, changing and deleting the source, the TLS switch and the pin, as for every kind.

## 9. Errors in plain language

Unreachable (DNS, refused, timeout, network profile), certificate not trusted, token rejected
(`401`), no rights for a kind (`403`, named), account may write (refused at save), exec sign-in in
the kubeconfig (a warning on the selected context), a namespace outside the source's list
(refused) and Nodes and Namespaces as names only on a namespace-restricted source, metrics-server
missing, too many objects (cut with a notice and the limit),
watch expired (`410 Gone`, Kalzit lists again by itself).

## 10. Tests

- Recorded API responses (JSON fixtures recorded from a kind cluster with a sample shop, scrubbed
  of tokens and uids) for every result kind, the health rules, paging with `continue`, `403` per
  kind, `410` on watch, and the connection test.
- An optional run against kind in WSL (`tools/local-ci`, a flag of the full run on main, not the
  fast gate), on the newest and the oldest supported Kubernetes minor version (D16).
- Playwright: the form with kubeconfig import, the builder, the graph with the preset, the
  dashboard template; against recorded responses through a fake API server.

## 11. Proposed PR split

1. Source core: kind, settings, client on `crate::http`, connection test and `check_on_save`,
   Objects and Counts, recorded-response tests, guide page with the RBAC manifest.
2. Graph result with owner references, selectors, mounts and scheduling; health rules; Problems.
3. Pods, Events and Usage (metrics-server).
4. Explore builder and kubeconfig import (UI), i18n de/en.
5. Live updates through `watch` (resourceVersion, bookmarks, `410`).
6. Overview dashboard template, style preset and alert templates.
7. Optional kind run in `tools/local-ci`.

Each PR with its release-note fragment; the kind stays hidden behind a server switch until PR 4
lands, so a half-built kind never shows up in the picker.

## 12. Decisions

All taken as recommended (owner, 2026-12-15): the first option of each is decided, the others
are not chosen. The board's last frame has the same list.

1. **D1 HTTP client:** Kalzit's own HTTP client with small hand-written structs for the fields
   Kalzit reads / `kube-rs` client / Kalzit's client with the `k8s-openapi` types.
2. **D2 Sign-in:** ServiceAccount token plus a kubeconfig import that fills the fields in the
   browser; client certificates in a later PR / store the whole kubeconfig / tokens, client
   certificates and exec plugins at once.
3. **D3 Secrets:** no rights on Secrets; Secret nodes come from references in Pod specs / list
   Secrets as metadata only (the role could still read values) / no Secret nodes.
4. **D4 Watch or polling:** each query lists; live updates watch with bookmarks and fall back to a
   fresh list on `410` / polling only / a permanent cache that watches everything.
5. **D5 Several clusters:** one source per cluster, a data source variable in the dashboard / one
   source with several clusters / a merged graph across clusters.
6. **D6 Metrics:** metrics-server for "now", history from a Prometheus source chosen in the
   dashboard / the source queries Prometheus itself / metrics-server only / Kalzit samples and
   stores history.
7. **D7 Query form:** builder with seven result kinds and CRDs from discovery / plus a free
   read-only API path / a text language like kubectl.
8. **D8 Kinds in the graph:** the list in section 4 (with StatefulSet, DaemonSet, Job, CronJob,
   EndpointSlice) / only the kinds the owner named / everything discovery finds.
9. **D9 Health:** rules in the source as `health` and `problem` / only style rules on raw fields /
   a Kubernetes view in the canvas.
10. **D10 Values in documents:** ConfigMap data and env values masked, a switch per source shows
    them / always shown / never read.
11. **D11 Overview dashboard:** "Übersicht anlegen" from a template in the binary / a JSON file to
    import / created with the source.
12. **D12 Alerting:** four templates on the dashboard, created only on request / no templates /
    created with the dashboard.
13. **D13 Limits:** 5,000 objects per query by default, at most 50,000, pages of 500; large graphs
    through Graph087 grouping / 1,000 / no own limit beyond the row limit.
14. **D14 Network and TLS:** like every HTTP kind (profile, CA, pin, opt-in "Zertifikat nicht
    prüfen") / no TLS skip for this kind / no network profile.
15. **D15 Write rights of the account:** refuse saving when it may write or read Secrets, checked
    with the two review requests / only a warning / no check.
16. **D16 Tests:** recorded responses plus an optional kind run in WSL on main / k3d instead of kind
    / recorded responses only.
17. **D17 Kubernetes versions:** the minor versions Kubernetes supports at release plus one older /
    only the newest / everything from 1.25.
18. **D18 Name and logo:** "Kubernetes", kind `kubernetes`, the Simple Icons logo like the other
    sources / "Kubernetes Explorer" as the kind's name / no logo, a neutral monogram.
19. **D19 Release:** the first M9 release, built in parallel to the plugin platform / a later M9
    release / M11 next to full Zabbix.
20. **D20 PR split:** the seven PRs of section 11 behind a server switch / one large PR / three PRs.
