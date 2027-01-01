#!/usr/bin/env node
/**
 * Makes the state of one release for the upgrade tests (server/tests/upgrades.rs): what a released
 * Kalzit leaves in its database. README.md here says when and how to run it.
 *
 * The released program does the work: it creates the database, takes the records through its API,
 * starts again on the finished database and answers as every person. Only what needs a second
 * system (an identity provider, a plugin, a mail server) goes into its tables directly (rows.mjs),
 * before that second start. With `--postgres` the release then copies its database into PostgreSQL
 * (`kalzit db copy`), and must hold the same rows and give the same answers there. With `--back`
 * the release before starts on the finished databases and must answer the same, and take and run
 * every record of forms.mjs: an update can then go back to it without restoring a backup.
 *
 * All data is made up. The secrets key is 32 bytes of the value 7 and protects nothing.
 *
 *   node make.mjs --binary FILE --version X.Y.Z --out DIR [--postgres URL] [--back FILE]
 */

import { spawn, spawnSync } from "node:child_process";
import { createDecipheriv, createHmac } from "node:crypto";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { isDeepStrictEqual, parseArgs } from "node:util";
import { FORMS, lastHour } from "./forms.mjs";
import { aad, ENCRYPTED, KEY, keyId, MAY_BE_EMPTY, rows } from "./rows.mjs";

const { values: options } = parseArgs({
  options: {
    binary: { type: "string" },
    version: { type: "string" },
    out: { type: "string" },
    postgres: { type: "string" },
    back: { type: "string" },
  },
});
for (const name of ["binary", "version", "out"]) {
  if (options[name] === undefined) throw new Error(`--${name} is missing`);
}
const BINARY = resolve(options.binary);
const VERSION = options.version;

/** The address in links, the same in upgrades.rs. */
const PUBLIC_URL = "http://kalzit.example.test";
const PASSWORD = "Grün und sicher 2026";
/** The year 2100. */
const LATE = 4_102_444_800_000;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** Whether the release (or the program of version `of`) is this version or a later one. */
function since(version, of = VERSION) {
  const parts = (text) => text.split(".").map(Number);
  const [a, b] = [parts(of), parts(version)];
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return true;
}

// --- The released server ---

async function freePort() {
  const server = createServer();
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  const { port } = server.address();
  await new Promise((done) => server.close(done));
  return port;
}

/**
 * Takes the greeting of a mail server on this machine while `work` runs with its port: Kalzit
 * saves its mail settings only after a check, which sends no mail.
 */
async function greeting(work) {
  const server = createServer((socket) => {
    socket.on("error", () => {});
    socket.write("220 mail.example.test\r\n");
    let open = "";
    socket.setEncoding("utf8").on("data", (text) => {
      const lines = (open + text).split("\r\n");
      open = lines.pop();
      for (const line of lines) {
        if (line === "QUIT") socket.end("221 bye\r\n");
        else socket.write(line.startsWith("EHLO ") ? "250 mail.example.test\r\n" : "502 not known\r\n");
      }
    });
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  try {
    return await work(server.address().port);
  } finally {
    await new Promise((done) => server.close(done));
  }
}

/** A data directory with the secrets key and a configuration on `url` (none: SQLite). */
async function installation(work, name, url) {
  const dir = join(work, name);
  mkdirSync(dir, { mode: 0o700 });
  writeFileSync(join(dir, "secrets.key"), KEY.toString("base64"), { mode: 0o600 });
  const port = await freePort();
  const config = join(work, `${name}.toml`);
  const database = url === undefined ? "" : `[database]\nurl = ${JSON.stringify(url)}\n`;
  writeFileSync(
    config,
    `[server]\nhttp_addr = "127.0.0.1:${port}"\npublic_url = "${PUBLIC_URL}"\n[paths]\ndata_dir = ${JSON.stringify(dir)}\n${database}`,
  );
  chmodSync(config, 0o600);
  return { dir, config, base: `http://127.0.0.1:${port}`, database: join(dir, "kalzit.db") };
}

const SETUP_CODE = "upgrade-state-0123456789";

/** Runs `work` while the release serves `at`; it is stopped the way a service is. */
async function serving(at, work, binary = BINARY) {
  const log = [];
  const child = spawn(binary, ["--config", at.config], {
    env: { ...process.env, KALZIT_SETUP_TOKEN: SETUP_CODE },
    stdio: ["ignore", "pipe", "pipe"],
  });
  for (const stream of [child.stdout, child.stderr]) stream.on("data", (data) => log.push(data));
  const ended = new Promise((done) => child.once("exit", done));
  try {
    for (let i = 0; ; i++) {
      const ready = await fetch(`${at.base}/readyz`).then((r) => r.ok, () => false);
      if (ready) break;
      if (child.exitCode !== null || i > 600) throw new Error("the release did not start");
      await new Promise((done) => setTimeout(done, 100));
    }
    return await work();
  } catch (error) {
    console.error(Buffer.concat(log).toString("utf8").slice(-20_000));
    throw error;
  } finally {
    child.kill("SIGTERM");
    await ended;
  }
}

// --- Its API ---

/** A person of the installation; `cookie` is set by `signIn`. */
class Person {
  constructor(at, email) {
    this.at = at;
    this.email = email;
  }

  async send(method, path, body) {
    const headers = {};
    if (this.cookie !== undefined) headers.cookie = this.cookie;
    if (this.token !== undefined) headers.authorization = `Bearer ${this.token}`;
    if (body !== undefined) headers["content-type"] = "application/json";
    const answer = await fetch(`${this.at.base}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    // The session, or before the second factor the pending sign-in; an ended one is empty.
    const session = answer.headers.getSetCookie().find((c) => /^kalzit_(session|pending)=[^;]/.test(c));
    if (session !== undefined) this.cookie = session.split(";")[0];
    const text = await answer.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      // Not every answer has a body.
    }
    return { status: answer.status, json, text };
  }

  async ask(method, path, body) {
    const answer = await this.send(method, path, body);
    if (answer.status >= 300) {
      throw new Error(`${method} ${path}: HTTP ${answer.status} ${answer.text.slice(0, 600)}`);
    }
    return answer.json;
  }

  get = (path) => this.ask("GET", path);
  post = (path, body = {}) => this.ask("POST", path, body);
  put = (path, body = {}) => this.ask("PUT", path, body);
  patch = (path, body = {}) => this.ask("PATCH", path, body);

  async signIn(totpSecret) {
    this.cookie = undefined;
    await this.post("/api/auth/login", { email: this.email, password: PASSWORD });
    if (totpSecret === undefined) return this;
    // Each code works once, and the server takes the next one early: use that until it is used too.
    const step = Math.max(Math.floor(Date.now() / STEP_MS), (usedSteps.get(this.email) ?? 0) + 1);
    usedSteps.set(this.email, step);
    await new Promise((done) => setTimeout(done, Math.max(0, (step - 1) * STEP_MS + 1_000 - Date.now())));
    await this.post("/api/auth/second-factor", { method: "totp", code: totp(totpSecret, step) });
    return this;
  }
}

const STEP_MS = 30_000;
/** The last step of the authenticator app each person used. */
const usedSteps = new Map();

function base32(text) {
  const bits = [...text.replaceAll(" ", "")]
    .map((c) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c).toString(2).padStart(5, "0"))
    .join("");
  return Buffer.from(bits.match(/.{8}/g).map((b) => Number.parseInt(b, 2)));
}

/** The code of an authenticator app for a 30 second `step` (RFC 6238: SHA-1, 6 digits). */
function totp(secret, step) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac("sha1", base32(secret)).update(counter).digest();
  const at = mac[19] & 0xf;
  return String((mac.readUInt32BE(at) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

// --- What people made with it ---

/** Runs one part of the seed and keeps its error, so one run shows every part that fails. */
const problems = [];
async function part(name, from, work) {
  if (!since(from)) return undefined;
  try {
    return await work();
  } catch (error) {
    problems.push(`${name}: ${error.message}`);
    return undefined;
  }
}

const SQL =
  "SELECT ts AS time, region, amount FROM sales WHERE region <> 'O''Neill' ORDER BY ts LIMIT 50";

function dashboardModel(title, source, more = {}) {
  return {
    schemaVersion: 2,
    title,
    tags: ["Vertrieb", "Übersicht"],
    timeRange: { from: "now-6h", to: "now" },
    panels: [
      {
        id: "p1",
        type: "timeseries",
        title: "Umsatz je Region",
        description: "Zeile 1\nZeile 2: \"Zitat\", 100 % & <b>kein HTML</b>",
        grid: { x: 0, y: 0, w: 12, h: 8 },
        targets: [{ refId: "A", datasourceId: source, query: { sql: SQL } }],
      },
      {
        id: "p2",
        type: "table",
        title: "日本語 und Ελληνικά",
        grid: { x: 12, y: 0, w: 12, h: 8 },
        targets: [{ refId: "A", datasourceId: source, query: { sql: "SELECT 1 AS eins" } }],
      },
    ],
    ...more,
  };
}

/** Small data the seeded source reads, so snapshots and rules have results. */
function writeSales(file) {
  const db = new DatabaseSync(file);
  db.exec("CREATE TABLE sales (ts INTEGER NOT NULL, region TEXT NOT NULL, amount REAL NOT NULL)");
  const insert = db.prepare("INSERT INTO sales VALUES (?, ?, ?)");
  const now = Date.now();
  for (let i = 0; i < 24; i++) insert.run(now - i * 900_000, i % 2 ? "Nord" : "Süd", 100 + i / 4);
  db.close();
}

async function setting(who, path, key, value) {
  const { items } = await who.get(path);
  const version = items.find((item) => item.key === key)?.version ?? 0;
  await who.patch(`${path}/${key}`, { value, version });
}

/** Fills the running server; answers the ids and secrets the facts and the rows name. */
async function seed(at, work) {
  const made = {};
  const owner = new Person(at, "joerg@example.test");
  const me = await owner.post("/api/setup", {
    token: SETUP_CODE,
    orgName: "Müller & Söhne \"Nord\"",
    name: "Jörg Müller",
    email: owner.email,
    password: PASSWORD,
  });
  made.owner = me.id;
  made.org = me.orgs[0].id;
  const org = `/api/orgs/${made.org}`;
  const people = { owner };

  // People: one per built-in role, one with a role of the organization, one with a second
  // factor, one switched off and one who is in the second organization only.
  for (const [key, name, role] of [
    ["admin", "Ada Admin", "admin"],
    ["editor", "Emil Editor", "editor"],
    ["viewer", "Vera Viewer", "viewer"],
    ["custom", "Kim O'Neill", "viewer"],
    ["factor", "Tom Zweifaktor", "editor"],
    ["disabled", "Dirk Gesperrt", "viewer"],
    ["other", "Olga Anderswo", undefined],
  ]) {
    const email = `${key}@example.test`;
    const user = await owner.post("/api/admin/users", { name, email, password: PASSWORD });
    made[key] = user.id;
    people[key] = new Person(at, email);
    if (role !== undefined) await owner.post(`${org}/members`, { email, role });
  }
  await owner.patch(`/api/admin/users/${made.disabled}`, { disabled: true });
  made.otherOrg = (await owner.post("/api/admin/orgs", { name: "Zweite GmbH", ownerUserId: made.other })).id;
  for (const key of ["admin", "editor", "viewer", "custom", "factor", "other"]) await people[key].signIn();

  // Rights: a role, teams, a restricted folder and grants.
  made.role = (
    await owner.post(`${org}/roles`, {
      name: "Prüfer",
      description: "Liest das Audit-Log",
      permissions: ["audit:read", "dashboards:read", "datasources:read"],
    })
  ).id;
  await owner.patch(`${org}/members/${made.custom}`, { role: made.role });
  made.team = (await owner.post(`${org}/teams`, { name: "Vertrieb Süd" })).id;
  await owner.put(`${org}/teams/${made.team}/members/${made.editor}`, { role: "maintainer" });
  await owner.put(`${org}/teams/${made.team}/members/${made.viewer}`, { role: "member" });
  await owner.put(`${org}/teams/${made.team}/roles`, { roles: [made.role] });
  made.folder = (await owner.post(`${org}/folders`, { name: "Vertrieb" })).id;
  made.subfolder = (await owner.post(`${org}/folders`, { name: "Löhne", parentId: made.folder })).id;
  await owner.patch(`${org}/folders/${made.subfolder}`, { restricted: true, version: 1 });
  made.teamFolder = (await owner.post(`${org}/folders`, { name: "Team", ownerTeamId: made.team })).id;
  await owner.post(`${org}/grants`, {
    subjectType: "user",
    subjectId: made.custom,
    resourceType: "folder",
    resourceId: made.subfolder,
    level: "view",
  });

  // Settings of the server and the organization.
  await part("server settings", "0.6.0", async () => {
    await setting(owner, "/api/admin/settings", "audit.retention_days", 3650);
    await setting(owner, "/api/admin/settings", "appearance.product_name", "Müller Messwerte");
    await setting(owner, "/api/admin/settings", "datasources.sqlite_dirs", [work]);
    await setting(owner, `${org}/settings`, "appearance.density", "compact");
  });
  await part("logo", "0.6.0", () => {
    const png = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489", "hex");
    return owner.put("/api/admin/branding/logo", { contentType: "image/png", data: png.toString("base64") });
  });
  await part("sign-in page", "0.9.2", async () => {
    const data =
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
    await owner.put("/api/admin/branding/sign-in-picture", { data, fileName: "hafen.png" });
    await owner.put("/api/admin/pages/impressum", {
      title: { de: "Impressum", en: "Imprint" },
      text: { de: "# Angaben\n\nMüller Messwerte GmbH", en: "" },
      version: 0,
    });
  });

  // Data sources: one that answers, one with a password.
  const sales = join(work, "sales.db");
  writeSales(sales);
  made.source = (
    await owner.post(`${org}/datasources`, {
      name: "Lager",
      kind: "sqlite",
      settings: { path: sales },
      secrets: {},
    })
  ).id;
  made.secretSource = (
    await owner.post(`${org}/datasources`, {
      name: "Buchhaltung",
      kind: "postgres",
      settings: { host: "db.example.test", port: 5432, database: "fibu", user: "kalzit" },
      secrets: { password: "geheim \"1\" äöü" },
    })
  ).id;
  await part("source health", "0.6.0", () => owner.post(`${org}/datasources/${made.source}/health`));

  // Dashboards with versions, and what people keep about them.
  made.dashboard = (
    await owner.post(`${org}/dashboards`, {
      folderId: made.folder,
      model: dashboardModel("Umsatz 'Q3' – Übersicht", made.source),
    })
  ).id;
  await owner.put(`${org}/dashboards/${made.dashboard}`, {
    model: dashboardModel("Umsatz 'Q3' – Übersicht", made.source, { timeRange: { from: "now-24h", to: "now" } }),
    version: 1,
    folderId: made.folder,
    message: "Zeitraum größer",
  });
  made.secretDashboard = (
    await owner.post(`${org}/dashboards`, {
      folderId: made.subfolder,
      model: dashboardModel("Löhne", made.source),
    })
  ).id;
  made.teamDashboard = (
    await owner.post(`${org}/dashboards`, {
      folderId: made.teamFolder,
      model: dashboardModel("Äpfel", made.source),
    })
  ).id;
  made.deletedDashboard = (
    await owner.post(`${org}/dashboards`, { model: dashboardModel("Im Papierkorb", made.source) })
  ).id;
  await owner.ask("DELETE", `${org}/dashboards/${made.deletedDashboard}`);
  const viewer = people.viewer;
  await part("dashboard extras", "0.6.0", async () => {
    await viewer.put(`${org}/dashboards/${made.dashboard}/star`);
    await viewer.put(`${org}/dashboards/${made.dashboard}/pin`);
    await viewer.post(`${org}/dashboards/${made.dashboard}/views`);
    await owner.post(`${org}/dashboards/${made.dashboard}/annotations`, {
      time: Date.now() - HOUR,
      text: "Neue Preise ab 12:00",
      tags: ["Preis"],
    });
  });
  await part("panel state", "0.6.0", () =>
    viewer.put(`${org}/dashboards/${made.dashboard}/panels/p1/view-state`, { pinned: ["Nord"] }),
  );
  await part("library panel", "0.6.0", async () => {
    made.libraryPanel = (
      await owner.post(`${org}/library-panels`, {
        name: "Umsatz als Vorlage",
        model: {
          schemaVersion: 2,
          type: "timeseries",
          title: "Umsatz",
          targets: [{ refId: "A", datasourceId: made.source, query: { sql: SQL } }],
        },
      })
    ).id;
    const panel = { id: "lp", type: "timeseries", grid: { x: 0, y: 0, w: 12, h: 8 } };
    await owner.post(`${org}/dashboards`, {
      model: dashboardModel("Mit Vorlage", made.source, {
        panels: [{ ...panel, libraryPanelId: made.libraryPanel }],
      }),
    });
  });
  await part("playlist", "0.6.0", () =>
    owner.post(`${org}/playlists`, {
      name: "Wandbildschirm",
      intervalSeconds: 60,
      items: [{ type: "dashboard", dashboardId: made.dashboard }],
    }),
  );
  await part("analysis", "0.6.0", async () => {
    const model = {
      schemaVersion: 1,
      title: "Umsatz je Region",
      description: "Für die Wochenrunde",
      timeRange: { from: "now-6h", to: "now" },
      targets: [{ refId: "A", datasourceId: made.source, query: { sql: SQL } }],
      steps: [],
      visualization: { type: "table", options: {} },
    };
    made.analysis = (await owner.post(`${org}/analyses`, { model })).id;
    await viewer.post(`${org}/analyses/${made.analysis}/opens`);
    if (since("0.9.2")) await viewer.put(`${org}/analyses/${made.analysis}/star`);
  });
  await part("start views", "0.9.2", async () => {
    const block = (id, type, x, settings) => ({ id, type, grid: { x, y: 0, w: 8, h: 7 }, settings });
    const doc = {
      schema: 1,
      blocks: [
        block("ordner", "folder", 0, { folderId: made.folder, title: "Täglich" }),
        block("panel", "panel", 8, { dashboardId: made.dashboard, panelId: "p1", range: "7d", vars: { region: "Nord" } }),
        block("notiz", "note", 16, { title: "Übergabe", text: "- Preise prüfen\n- Müller anrufen" }),
      ],
      narrowOrder: ["notiz", "panel", "ordner"],
    };
    await people.editor.post(`${org}/start/views`, { name: "Schicht", from: "default", doc });
    await people.editor.post(`${org}/start/views`, { name: "Leer", from: "empty" });
  });
  await part("selection", "0.9.2", async () => {
    // Its settings are rows (rows.mjs): the API takes them only while a setting is on that the
    // release before does not list.
    const model = dashboardModel("Auswahl", made.source);
    made.selection = (await owner.post(`${org}/dashboards`, { folderId: made.folder, model })).id;
  });
  await part("explore", "0.6.0", () =>
    people.editor.post(`${org}/query`, {
      explore: true,
      timeRange: { from: Date.now() - 6 * HOUR, to: Date.now() },
      queries: [{ refId: "A", datasourceId: made.source, query: { sql: SQL } }],
    }),
  );
  await part("preferences", "0.6.0", () =>
    viewer.patch("/api/me/preferences", { language: "de", theme: "dark", timeZone: "Europe/Berlin" }),
  );
  await part("team context", "0.6.0", () => viewer.put(`${org}/team-context`, { teamId: made.team }));
  await part("invitation", "0.6.0", () =>
    owner.post(`${org}/invitations`, { emails: ["neu@example.test"], role: "viewer" }),
  );
  await part("service account", "0.6.0", async () => {
    made.serviceAccount = (await owner.post(`${org}/service-accounts`, { name: "export", role: "admin" })).id;
    const token = await owner.post(`${org}/service-accounts/${made.serviceAccount}/tokens`, { name: "ci" });
    made.token = token.token;
  });
  await part("SCIM", "0.6.0", () => owner.post(`${org}/scim-token`));
  await part("AI provider", "0.6.0", async () => {
    made.aiProvider = (
      await owner.post("/api/admin/ai/providers", {
        name: "Lokal",
        kind: "openai",
        baseUrl: "http://127.0.0.1:9/v1",
        model: "modell-1",
        apiKey: "ai-schluessel-äöü",
        isDefault: true,
        verify: false,
      })
    ).id;
    await owner.put(`${org}/datasources/${made.source}/ai-access`, {
      readable: true,
      excludedFields: ["amount"],
    });
  });
  await part("second factor", "0.6.0", async () => {
    const tom = people.factor;
    await tom.post("/api/me/security/confirm/password", { password: PASSWORD });
    const { secret } = await tom.post("/api/me/security/totp/setup");
    const step = Math.floor(Date.now() / STEP_MS);
    usedSteps.set(tom.email, step);
    await tom.post("/api/me/security/totp", { code: totp(secret, step) });
    made.totp = secret.replaceAll(" ", "");
  });

  // Alerting: rules that name a contact point themselves and one that does not.
  await part("alerting", "0.7.0", async () => {
    await owner.put(`${org}/datasources/${made.source}/alerting`, { enabled: true });
    const hook = await owner.post(`${org}/alerting/contact-points`, {
      name: "Bereitschaft Lager",
      kind: "webhook",
      url: "http://127.0.0.1:9/kalzit",
    });
    made.contactPoint = hook.id;
    const rule = (name, more) => ({
      name,
      datasourceId: made.source,
      query: { query: { sql: "SELECT region, amount FROM sales" } },
      reduce: { shape: "frame", function: "max" },
      condition: { op: "gt", value: 12.5 },
      intervalSecs: 3600,
      dashboardId: made.dashboard,
      panelId: "p1",
      labels: { team: "lager" },
      ...more,
    });
    const direct = since("0.7.2") ? { routing: "direct" } : {};
    made.directRule = (
      await owner.post(
        `${org}/alerting/rules`,
        rule("Umsatz zu hoch", { ...direct, contactPointIds: [made.contactPoint] }),
      )
    ).id;
    made.rule = (await owner.post(`${org}/alerting/rules`, rule("Umsatz \"hoch\" je Region"))).id;
    // Paused, else they run whenever they like, also between the answers and the stop.
    for (const id of [made.directRule, made.rule]) await owner.post(`${org}/alerting/rules/${id}/pause`);
    await owner.post(`${org}/alerting/silences`, {
      matchers: [{ label: "team", op: "=", value: "lager" }],
      endsAt: Date.now() + 20 * DAY,
      comment: "Wartung am Lagerrechner",
    });
  });
  await part("notification policy", "0.7.2", async () => {
    const { items } = await owner.get(`${org}/alerting/policies`);
    made.rootPolicy = items.find((item) => item.isRoot).id;
    await owner.post(`${org}/alerting/policies`, {
      parentId: made.rootPolicy,
      name: "Lager",
      matchers: [{ label: "team", op: "=", value: "lager" }],
      contactPointIds: [made.contactPoint],
      escalations: [{ level: 1, waitSecs: 900, contactPointIds: [made.contactPoint] }],
    });
  });

  // Sharing, reports, provisioning and the Grafana import.
  await part("sharing", "0.7.4", async () => {
    await setting(owner, "/api/admin/settings", "sharing.public_enabled", true);
    const link = await owner.post(`${org}/dashboards/${made.dashboard}/public-links`, {
      maxWindowMs: 7 * DAY,
      timeRange: { from: "now-6h", to: "now" },
      variables: {},
    });
    made.publicToken = link.token;
    for (const isPublic of [true, false]) {
      const snapshot = await owner.post(`${org}/dashboards/${made.dashboard}/snapshots`, {
        title: isPublic ? "Stand für die Filialen" : "Stand intern",
        public: isPublic,
        variables: {},
        timeRange: { from: Date.now() - 6 * HOUR, to: Date.now() },
      });
      if (isPublic) made.snapshotToken = snapshot.token;
      else made.snapshot = snapshot.snapshot.id;
    }
  });
  await part("report", "0.7.4", async () => {
    made.report = (
      await owner.post(`${org}/reports`, {
        name: "Wochenbericht",
        dashboardId: made.dashboard,
        schedule: { kind: "weekly", time: "07:00", weekdays: ["mon", "fri"] },
        timeZone: "Europe/Berlin",
        // The release before does not know the option: it reads the report as one with CSV files.
        ...(since("0.9.2") ? { formats: ["pdf", "csv"], csvOneFile: true } : { formats: ["pdf"] }),
        language: "de",
        recipients: [{ userId: made.owner }],
      })
    ).id;
  });
  await part("provisioning", "0.7.4", async () => {
    const token = new Person(at);
    token.token = made.token;
    const files = [
      {
        path: "roles/revision.yaml",
        content:
          "kind: Role\nuid: revision\nspec:\n  name: Revision\n  description: aus Dateien\n  permissions: [audit:read]\n",
      },
      {
        path: "datasources/archiv.yaml",
        content: `apiVersion: kalzit/v1\nkind: DataSource\nuid: archiv\nspec:\n  name: Archiv\n  type: sqlite\n  settings:\n    path: ${JSON.stringify(sales)}\n`,
      },
    ];
    await token.post(`${org}/provisioning/apply`, { files });
  });
  await part("Grafana import", "0.7.4", () =>
    owner.post(`${org}/dashboards/import/grafana`, {
      dashboard: {
        title: "Lager aus Grafana",
        uid: "lager-uid-1",
        schemaVersion: 39,
        panels: [
          {
            id: 1,
            type: "timeseries",
            title: "Durchsatz",
            gridPos: { x: 0, y: 0, w: 12, h: 8 },
            datasource: { type: "frser-sqlite-datasource", uid: "lager-sqlite" },
            targets: [{ refId: "A", rawSql: SQL }],
            // Releases before the import took units over kept Grafana's name (`stored_units`).
            fieldConfig: { defaults: { unit: "currencyEUR" }, overrides: [] },
          },
        ],
      },
      datasources: { "lager-sqlite": made.source },
      dryRun: false,
    }),
  );
  await part("addresses outside", "0.9.0", async () => {
    await setting(owner, `${org}/settings`, "reports.allow_external_recipients", true);
    await setting(owner, `${org}/settings`, "reports.external_domains", ["example.org"]);
  });
  // A contact point by mail needs them.
  await part("mail settings", "0.9.0", () =>
    greeting((port) =>
      owner.send("PUT", "/api/admin/mail", {
        settings: {
          host: "127.0.0.1",
          port,
          security: "none",
          fromName: "Kalzit Nord",
          fromAddress: "kalzit@example.test",
          replyTo: "hilfe@example.test",
        },
        version: 0,
      }),
    ).then(({ status, text }) => {
      if (status !== 200) throw new Error(`HTTP ${status} ${text}`);
    }),
  );
  for (const form of FORMS) {
    await part(`stored form ${form.name}`, "0.9.0", async () => {
      made.forms ??= {};
      const { id } = await owner.post(`${org}/${form.path}`, form.body(made));
      made.forms[form.name] = id;
      if (form.then !== undefined) await owner.post(`${org}/${form.path}/${id}/${form.then}`);
    });
  }
  made.people = Object.fromEntries(Object.entries(people).map(([key, p]) => [key, p.email]));
  return made;
}

// --- What it answers ---

/**
 * The questions, per person: what each one sees, and what they may do (`/api/me`). `of` is the
 * version that is asked: the release before does not have every route.
 */
function questions(made, of = VERSION) {
  const org = `/api/orgs/${made.org}`;
  const list = [];
  const ask = (as, ...paths) => list.push(...paths.map((path) => ({ as, path })));
  for (const as of ["owner", "admin", "editor", "viewer", "custom", "factor", "other"]) {
    ask(as, "/api/me", "/api/me/preferences");
  }
  for (const as of ["owner", "editor", "viewer", "custom"]) {
    ask(as, `${org}/folders`, `${org}/dashboards`, `${org}/dashboards/${made.secretDashboard}`);
  }
  ask("service", `${org}/dashboards`, `${org}/datasources`);
  ask("other", `${org}/dashboards`, `/api/orgs/${made.otherOrg}/members`);
  ask(
    "owner",
    "/api/admin/users",
    "/api/admin/orgs",
    "/api/admin/settings",
    `${org}/settings`,
    `${org}/members`,
    `${org}/roles`,
    `${org}/teams`,
    `${org}/teams/${made.team}/members`,
    `${org}/grants?resourceType=folder&resourceId=${made.subfolder}`,
    `${org}/invitations`,
    `${org}/service-accounts`,
    `${org}/service-accounts/${made.serviceAccount}`,
    `${org}/datasources`,
    `${org}/datasources/${made.secretSource}`,
    `${org}/datasources/${made.source}/ai-access`,
    `${org}/dashboards/${made.dashboard}`,
    `${org}/dashboards/${made.dashboard}/versions`,
    `${org}/dashboards/${made.dashboard}/versions/1`,
    `${org}/library-panels`,
    `${org}/playlists`,
    `${org}/analyses`,
    `${org}/analyses/${made.analysis}`,
    "/api/admin/ai/providers",
    "/api/admin/audit?limit=200",
  );
  ask(
    "viewer",
    `${org}/stars`,
    `${org}/pins`,
    `${org}/recents`,
    `${org}/team-context`,
    `${org}/dashboards/${made.dashboard}/panels/p1/view-state`,
    `${org}/dashboards/${made.dashboard}/annotations?from=0&to=${LATE}`,
  );
  ask("editor", `${org}/explore/history`);
  if (since("0.7.0")) {
    ask("owner", `${org}/alerting/contact-points`, `${org}/alerting/silences`, `${org}/alerting/rules`);
    ask("viewer", `${org}/alerting/rules`, `${org}/alerting/history`);
  }
  if (since("0.9.2", of)) {
    ask("owner", "/api/admin/pages", "/api/admin/branding/sign-in-picture");
    ask("viewer", `${org}/analyses?starred=true`);
    ask("editor", `${org}/start`);
  }
  if (since("0.7.2")) ask("owner", `${org}/alerting/policies`);
  if (since("0.9.0")) ask("owner", "/api/admin/mail");
  if (since("0.7.4")) {
    ask(
      "owner",
      `${org}/public-links`,
      `${org}/snapshots`,
      `${org}/snapshots/${made.snapshot}`,
      `${org}/reports`,
      `${org}/reports/${made.report}`,
      `${org}/provisioning/resources`,
    );
    for (const { name, path } of FORMS) if (made.forms?.[name]) ask("owner", `${org}/${path}/${made.forms[name]}`);
    ask("visitor", `/api/public/dashboards/${made.publicToken}`, `/api/public/snapshots/${made.snapshotToken}`);
  }
  return list;
}

/**
 * Fields that move with every sign-in, visit or query (`latency`: the measured times of the last
 * 24 hours), the same in upgrades.rs.
 */
const MOVES = new Set([
  "lastSignInAt",
  "lastSeenAt",
  "lastUsedAt",
  "lastActiveAt",
  "lastViewedAt",
  "views",
  "now",
  "latency",
]);

async function answers(at, made, of = VERSION) {
  const people = { visitor: new Person(at), service: new Person(at) };
  people.service.token = made.token;
  for (const [key, email] of Object.entries(made.people)) {
    if (key === "disabled") continue;
    people[key] = await new Person(at, email).signIn(key === "factor" ? made.totp : undefined);
  }
  const list = [];
  for (const { as, path } of questions(made, of)) {
    const { status, json } = await people[as].send("GET", path);
    // Refusals of the others are answers too: they show what a person may not see.
    if (status >= 500 || (status >= 400 && ["owner", "visitor", "service"].includes(as))) {
      problems.push(`GET ${path} as ${as}: HTTP ${status} ${JSON.stringify(json)}`);
    }
    // Of the settings only the ones somebody set: the others are the release's own defaults.
    const body = /\/settings$/.test(path) ? { items: json.items.filter((item) => item.version > 0) } : json;
    list.push({ as, path, status, body });
  }
  return list;
}

// --- Its rows ---

const quoted = (name) => `"${name.replaceAll('"', '""')}"`;

function tablesOf(db) {
  const sql = "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name";
  return db.prepare(sql).all().map((row) => row.name);
}

/** Writes the rows of rows.mjs into the tables the API left empty; what fails is a problem. */
function fill(file, made) {
  const db = new DatabaseSync(file);
  db.exec("PRAGMA foreign_keys = ON");
  const tables = new Set(tablesOf(db));
  const newest = db.prepare("SELECT MAX(version) AS v FROM _sqlx_migrations").get().v >= 71;
  for (const [table, list] of rows({ ...made, now: Date.now() })) {
    if (!tables.has(table)) {
      if (newest) problems.push(`rows.mjs names the unknown table ${table}`);
      continue;
    }
    // A rule may have run once before it was paused; its made-up results come on top.
    const filled = db.prepare(`SELECT COUNT(*) AS n FROM ${quoted(table)}`).get().n > 0;
    if (filled && !table.startsWith("alert_")) continue;
    const columns = new Set(db.prepare("SELECT name FROM pragma_table_info(?)").all(table).map((c) => c.name));
    for (const row of list) {
      const known = Object.keys(row).filter((column) => columns.has(column));
      if (newest && known.length < Object.keys(row).length) {
        problems.push(`rows.mjs names unknown columns of ${table}: ${Object.keys(row).filter((c) => !columns.has(c))}`);
      }
      try {
        db.prepare(
          `INSERT INTO ${quoted(table)} (${known.map(quoted).join(", ")}) VALUES (${known.map(() => "?").join(", ")})`,
        ).run(...known.map((column) => row[column]));
      } catch (error) {
        problems.push(`filling ${table}: ${error.message}`);
      }
    }
  }
  db.close();
}

/** A value as JSON that keeps SQLite's storage class: 2.0 is a REAL, {"hex"} are bytes. */
function encoded(value) {
  if (typeof value === "bigint") return value.toString();
  if (typeof value === "number") return Number.isInteger(value) ? value.toFixed(1) : String(value);
  if (value instanceof Uint8Array) return JSON.stringify({ hex: Buffer.from(value).toString("hex") });
  return JSON.stringify(value);
}

/** Every table's rows, one JSON object per line: `{"table": ..., "row": {...}}`. */
function dump(file) {
  const db = new DatabaseSync(file, { readOnly: true });
  const lines = [];
  for (const table of tablesOf(db)) {
    const statement = db.prepare(`SELECT * FROM ${quoted(table)}`);
    statement.setReadBigInts(true);
    const list = statement.all();
    if (list.length === 0 && !MAY_BE_EMPTY.has(table)) problems.push(`${table} has no row`);
    for (const row of list) {
      const fields = Object.entries(row).map(([column, value]) => `${JSON.stringify(column)}:${encoded(value)}`);
      lines.push(`{"table":${JSON.stringify(table)},"row":{${fields.join(",")}}}`);
    }
  }
  db.close();
  return lines;
}

/** Every stored secret with its plain text, opened with the key as the server does. */
function secretsOf(file) {
  const db = new DatabaseSync(file, { readOnly: true });
  const tables = new Set(tablesOf(db));
  const list = [];
  for (const { table, id, field, prefix = "", columns: [key, nonce, text] } of ENCRYPTED) {
    if (!tables.has(table)) continue;
    for (const row of db.prepare(`SELECT * FROM ${quoted(table)}`).all()) {
      if (row[key] === null) continue;
      const name = field in row ? row[field] : field;
      const sealed = Buffer.from(row[text], "base64");
      const cipher = createDecipheriv("aes-256-gcm", KEY, Buffer.from(row[nonce], "base64"));
      cipher.setAAD(aad(`${prefix}${row[id]}`, name));
      cipher.setAuthTag(sealed.subarray(-16));
      const plain = Buffer.concat([cipher.update(sealed.subarray(0, -16)), cipher.final()]).toString("utf8");
      if (row[key] !== keyId()) problems.push(`${table}: another key id than the key's`);
      list.push({ table, id: row[id], idColumn: id, field: name, owner: `${prefix}${row[id]}`, plain });
    }
  }
  db.close();
  return list;
}

// --- The same release on PostgreSQL ---

function run(command, args) {
  const done = spawnSync(command, args, { encoding: "utf8", maxBuffer: 1 << 28 });
  if (done.status !== 0) throw new Error(`${command} ${args[0]}: ${done.stdout}${done.stderr}`);
  return done.stdout;
}

/** The rows of PostgreSQL in the form of `dump`, for the comparison. */
function postgresRows(url, table) {
  const text = run("psql", [url, "-qAtX", "-c", `SELECT row_to_json(t) FROM ${quoted(table)} t`]);
  return text.split("\n").filter((line) => line !== "").map((line) => JSON.parse(line));
}

/** The copy holds the rows of `lines`; numbers are compared as JSON reads them. */
function comparePostgres(url, lines) {
  const expected = new Map();
  for (const line of lines) {
    const { table, row } = JSON.parse(line);
    if (["_sqlx_migrations", "_kalzit_additions"].includes(table)) continue;
    for (const [column, value] of Object.entries(row)) {
      if (value !== null && typeof value === "object") row[column] = `\\x${value.hex}`;
      if (column.startsWith("sort_") && value === "") row[column] = "\\x";
    }
    expected.set(table, [...(expected.get(table) ?? []), row]);
  }
  const text = (row) => JSON.stringify(Object.entries(row).sort(([a], [b]) => (a < b ? -1 : 1)));
  for (const [table, list] of expected) {
    const [a, b] = [list.map(text).sort(), postgresRows(url, table).map(text).sort()];
    if (!isDeepStrictEqual(a, b)) problems.push(`${table} differs on PostgreSQL:\n${a}\n${b}`);
  }
}

// --- The release before, on the same databases ---

/** Where `now` does not hold what `before` says; what only `now` has is new, not lost. */
function lost(at, before, now, builtin = false) {
  if (before === null || typeof before !== "object" || now === null || typeof now !== "object") {
    return isDeepStrictEqual(before, now) ? [] : [`${at}: ${JSON.stringify(now)}, before ${JSON.stringify(before)}`];
  }
  // A built-in role may gain a permission the release before does not know; custom roles may not.
  if (Array.isArray(before) && at.endsWith(".permissions") && builtin) {
    const gone = before.filter((permission) => !now.includes(permission));
    return gone.map((permission) => `${at}: ${permission} is gone`);
  }
  if (Array.isArray(before) && before.length !== now.length) {
    return [`${at}: ${now.length} entries, before ${before.length}`];
  }
  const fields = Object.keys(before).filter((name) => !MOVES.has(name));
  return fields.flatMap((name) => lost(`${at}.${name}`, before[name], now[name], before.builtin === true));
}

/** What a query of a table came to: rows, none, or the reason of its error. */
function outcome({ error, result }) {
  if (error !== undefined) return error.reason ?? error.code;
  return result?.frame?.fields?.[0]?.values?.length > 0 ? "rows" : "no rows";
}

/**
 * The running program `version` answers every record of forms.mjs as it was sent, with `save` also
 * after taking it again, and runs its queries. A query it does not know yet is refused as unknown.
 */
async function checkForms(at, made, version, save) {
  if (made.forms === undefined) return;
  const org = `/api/orgs/${made.org}`;
  const owner = await new Person(at, made.people.owner).signIn();
  for (const form of FORMS) {
    const id = made.forms[form.name];
    const path = `${org}/${form.path}/${id}`;
    const sent = form.body(made);
    const shown = Object.fromEntries(Object.entries(sent).filter(([name]) => !form.hidden?.includes(name)));
    const read = async (when) => {
      const { status, json } = await owner.send("GET", path);
      if (status !== 200) problems.push(`${version}, ${form.name} ${when}: HTTP ${status} ${JSON.stringify(json)}`);
      else problems.push(...lost(`${version}, ${form.name} ${when}`, shown, json));
      return json;
    };
    const now = await read("as sent");
    if (save) {
      const { method, body } = form.change?.(sent, now) ?? { method: "PUT", body: { ...sent, version: now.version } };
      const { status, text } = await owner.send(method, path, body);
      if (status >= 300) problems.push(`${version} does not take the ${form.name} again: HTTP ${status} ${text}`);
      await read("saved again");
    }
    for (const { panel, since: from, unreachable } of form.runs ?? []) {
      const { status, json, text } = await owner.send("POST", `${path}/panels/${panel}/query`, { timeRange: lastHour() });
      if (status !== 200) problems.push(`${version}, ${form.name}, query of ${panel}: HTTP ${status} ${text}`);
      const got = Object.values(json?.results ?? {}).map(outcome);
      const known = from === undefined || since(from, version);
      const expected = !known ? "query.invalid_form" : unreachable ? "source.connect_refused" : "rows";
      if (got.length === 0 || got.some((one) => one !== expected)) {
        problems.push(`${version}, ${form.name}, query of ${panel}: ${got.join(", ") || "nothing"}, not ${expected}`);
      }
    }
  }
  console.log(`${version} read${save ? ", saved" : ""} and ran ${FORMS.length} stored forms`);
}

async function goBack(at, made, answered) {
  const program = resolve(options.back);
  const version = run(program, ["--version"]).trim().replace("kalzit ", "");
  const before = await serving(
    at,
    async () => {
      const list = await answers(at, made, version);
      await checkForms(at, made, version, true);
      return list;
    },
    program,
  );
  for (const answer of before) {
    // Each start and sign-in adds to the audit log.
    if (answer.path.includes("/audit")) continue;
    const now = answered.find(({ as, path }) => as === answer.as && path === answer.path);
    problems.push(...lost(`the release before, ${answer.path} as ${answer.as}`, answer, now));
  }
  console.log(`the release before gave ${before.length} answers`);
}

// --- All of it ---

const work = mkdtempSync(join(tmpdir(), "kalzit-upgrade-state-"));
try {
  const reported = run(BINARY, ["--version"]).trim();
  if (reported !== `kalzit ${VERSION}`) throw new Error(`the program is "${reported}", not ${VERSION}`);
  const at = await installation(work, "sqlite");
  const made = await serving(at, () => seed(at, work));
  fill(at.database, made);
  if (problems.length > 0) throw new Error("the state is not complete");
  const answered = await serving(at, async () => {
    await checkForms(at, made, VERSION, false);
    return answers(at, made);
  });
  const madeAt = Date.now();
  // Back into one file, as a stopped server leaves it.
  const db = new DatabaseSync(at.database);
  db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  const [broken] = db.prepare("PRAGMA foreign_key_check").all();
  if (broken !== undefined) problems.push(`a broken reference: ${JSON.stringify(broken)}`);
  db.close();
  const lines = dump(at.database);
  const facts = {
    version: VERSION,
    madeAt,
    password: PASSWORD,
    ids: made,
    secrets: secretsOf(at.database),
    answers: answered,
  };

  if (options.postgres !== undefined) {
    run(BINARY, ["--config", at.config, "db", "copy", "--to", options.postgres]);
    comparePostgres(options.postgres, lines);
    const pg = await installation(work, "postgres", options.postgres);
    const there = await serving(pg, () => answers(pg, made));
    // What each start, sign-in and visit adds or moves on is left out.
    const steady = (list) =>
      JSON.stringify(
        list.filter(({ path }) => !path.includes("/audit")),
        (key, value) => (MOVES.has(key) ? undefined : value),
      );
    if (steady(there) !== steady(answered)) {
      for (const [i, answer] of answered.entries()) {
        if (steady([there[i]]) === steady([answer])) continue;
        problems.push(`${answer.path} as ${answer.as} differs on PostgreSQL:\n${steady([answer])}\n${steady([there[i]])}`);
      }
    }
    if (options.back !== undefined) await goBack(pg, made, there);
  }

  // Last: the release before adds sessions and views to the database the copy above is made from.
  if (options.back !== undefined) await goBack(at, made, answered);

  const out = join(resolve(options.out), VERSION);
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "rows.jsonl"), `${lines.join("\n")}\n`);
  writeFileSync(join(out, "facts.json"), `${JSON.stringify(facts, null, 1)}\n`);
  console.log(`${VERSION}: ${lines.length} rows, ${answered.length} answers, ${facts.secrets.length} secrets`);
} finally {
  for (const problem of problems) console.error(`- ${problem}`);
  rmSync(work, { recursive: true, force: true });
}
if (problems.length > 0) process.exitCode = 1;
