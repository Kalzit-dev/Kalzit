import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { GALLERY_NOW } from "./datacenter";

/**
 * The traces of the gallery: a stand-in for the HTTP query API of Jaeger (the one its own UI
 * reads, and the only one Kalzit's Jaeger source asks), serving invented traces of the operations
 * portal of "Site Basalt". The run starts no Jaeger: the stand-in answers the services, the
 * operations, a search and a trace by id, from traces computed here, so a rerun draws the same
 * waterfall. Kalzit reads it as it reads a real Jaeger; nothing here changes how the UI draws.
 */

/** The trace the gallery opens: an operator looks up rack B2-06 in the operations portal. */
export const RACK_TRACE_ID = "4bf92f3577b34da6a3ce929d0e0e4736";

interface SpanSpec {
  id: string;
  parent?: string;
  service: string;
  operation: string;
  kind: "server" | "client" | "internal" | "producer" | "consumer";
  /** Start after the trace's start and duration, in microseconds. */
  at: number;
  took: number;
  tags?: Record<string, string | number | boolean>;
  error?: string;
}

/**
 * The rack lookup: the portal asks the gateway, which checks the session and then fans out to
 * the asset, telemetry and power services; the power service's first read of the building
 * management system times out and its retry succeeds, the one red bar of the waterfall.
 */
function rackLookup(): SpanSpec[] {
  return [
    {
      id: "a1",
      service: "ops-portal",
      operation: "GET /racks/B2-06",
      kind: "server",
      at: 0,
      took: 412_800,
      tags: { "http.method": "GET", "http.route": "/racks/:rack", "http.status_code": 200 },
    },
    {
      id: "a2",
      parent: "a1",
      service: "ops-portal",
      operation: "render rack page",
      kind: "internal",
      at: 386_100,
      took: 24_900,
    },
    {
      id: "b1",
      parent: "a1",
      service: "api-gateway",
      operation: "GET /v2/racks/{rack}",
      kind: "server",
      at: 3_400,
      took: 379_600,
      tags: { "http.method": "GET", "http.status_code": 200, "net.peer.name": "ops-portal" },
    },
    {
      id: "c1",
      parent: "b1",
      service: "auth-service",
      operation: "verify session",
      kind: "server",
      at: 5_100,
      took: 8_700,
      tags: { "enduser.role": "operator" },
    },
    {
      id: "c2",
      parent: "c1",
      service: "auth-service",
      operation: "redis GET session",
      kind: "client",
      at: 6_000,
      took: 1_300,
      tags: { "db.system": "redis", "db.operation": "GET" },
    },
    {
      id: "d1",
      parent: "b1",
      service: "asset-service",
      operation: "GetRack",
      kind: "server",
      at: 15_400,
      took: 61_200,
      tags: { "rpc.system": "grpc", rack: "B2-06" },
    },
    {
      id: "d2",
      parent: "d1",
      service: "asset-service",
      operation: "assets.find",
      kind: "client",
      at: 17_800,
      took: 38_400,
      tags: { "db.system": "mongodb", "db.name": "inventory", "db.mongodb.collection": "assets" },
    },
    {
      id: "d3",
      parent: "d1",
      service: "asset-service",
      operation: "redis GET rack-layout",
      kind: "client",
      at: 57_900,
      took: 1_900,
      tags: { "db.system": "redis", "db.operation": "GET" },
    },
    {
      id: "e1",
      parent: "b1",
      service: "telemetry-service",
      operation: "GetRackSeries",
      kind: "server",
      at: 15_900,
      took: 142_300,
      tags: { "rpc.system": "grpc", rack: "B2-06", window: "24h" },
    },
    {
      id: "e2",
      parent: "e1",
      service: "telemetry-service",
      operation: "query inlet_c",
      kind: "client",
      at: 18_200,
      took: 96_500,
      tags: { "db.system": "postgresql", "db.name": "metrics" },
    },
    {
      id: "e3",
      parent: "e1",
      service: "telemetry-service",
      operation: "query power_w",
      kind: "client",
      at: 19_100,
      took: 71_800,
      tags: { "db.system": "postgresql", "db.name": "metrics" },
    },
    {
      id: "e4",
      parent: "e1",
      service: "telemetry-service",
      operation: "downsample 5m",
      kind: "internal",
      at: 116_300,
      took: 39_700,
    },
    {
      id: "f1",
      parent: "b1",
      service: "power-service",
      operation: "GetFeeds",
      kind: "server",
      at: 16_300,
      took: 348_100,
      tags: { "rpc.system": "grpc", rack: "B2-06" },
    },
    {
      id: "f2",
      parent: "f1",
      service: "power-service",
      operation: "read PDU B2-A",
      kind: "client",
      at: 18_900,
      took: 250_000,
      error: "deadline exceeded after 250 ms",
    },
    {
      id: "g1",
      parent: "f2",
      service: "bms-adapter",
      operation: "BACnet ReadPropertyMultiple",
      kind: "server",
      at: 21_400,
      took: 247_100,
      error: "no answer from device 2604",
    },
    {
      id: "f3",
      parent: "f1",
      service: "power-service",
      operation: "read PDU B2-A (retry)",
      kind: "client",
      at: 270_600,
      took: 58_300,
      tags: { attempt: 2 },
    },
    {
      id: "g2",
      parent: "f3",
      service: "bms-adapter",
      operation: "BACnet ReadPropertyMultiple",
      kind: "server",
      at: 272_100,
      took: 54_800,
      tags: { "bacnet.device": 2604, objects: 18 },
    },
    {
      id: "f4",
      parent: "f1",
      service: "power-service",
      operation: "read PDU B2-B",
      kind: "client",
      at: 270_900,
      took: 61_700,
    },
    {
      id: "g3",
      parent: "f4",
      service: "bms-adapter",
      operation: "BACnet ReadPropertyMultiple",
      kind: "server",
      at: 272_600,
      took: 57_900,
      tags: { "bacnet.device": 2605, objects: 18 },
    },
    {
      id: "f5",
      parent: "f1",
      service: "power-service",
      operation: "redis SET feeds",
      kind: "client",
      at: 333_800,
      took: 2_100,
      tags: { "db.system": "redis", "db.operation": "SET" },
    },
    {
      id: "h1",
      parent: "b1",
      service: "api-gateway",
      operation: "merge rack view",
      kind: "internal",
      at: 366_000,
      took: 14_300,
    },
    {
      id: "h2",
      parent: "b1",
      service: "audit-log",
      operation: "publish rack.viewed",
      kind: "producer",
      at: 380_200,
      took: 1_600,
      tags: { "messaging.system": "nats" },
    },
  ];
}

/** A few more traces for the search list, around the gallery moment. */
const OTHER_TRACES = [
  {
    id: "7c1e4a0b9d2f4e6a8b3c5d7e9f1a2b3c",
    minutesAgo: 3,
    route: "GET /halls/B",
    took: 188_400,
    error: false,
  },
  {
    id: "1f2e3d4c5b6a49788796a5b4c3d2e1f0",
    minutesAgo: 6,
    route: "GET /racks/A1-04",
    took: 141_900,
    error: false,
  },
  {
    id: "9a8b7c6d5e4f40312a3b4c5d6e7f8091",
    minutesAgo: 11,
    route: "POST /maintenance",
    took: 296_300,
    error: false,
  },
  {
    id: "0d1c2b3a4f5e46d7c8b9a0f1e2d3c4b5",
    minutesAgo: 17,
    route: "GET /racks/C3-02",
    took: 504_700,
    error: true,
  },
];

function hex16(id: string, traceId: string): string {
  let hash = 2166136261;
  for (const char of `${traceId}:${id}`) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  const low = (hash >>> 0).toString(16).padStart(8, "0");
  let hash2 = 5381;
  for (const char of `${id}:${traceId}`) hash2 = Math.imul(hash2, 33) ^ char.charCodeAt(0);
  return `${low}${(hash2 >>> 0).toString(16).padStart(8, "0")}`;
}

function tagList(tags: Record<string, string | number | boolean>) {
  return Object.entries(tags).map(([key, value]) => ({
    key,
    type: typeof value === "number" ? "int64" : typeof value === "boolean" ? "bool" : "string",
    value,
  }));
}

/** One trace in Jaeger's JSON form (`{"traceID", "spans", "processes"}`). */
function jaegerTrace(traceId: string, startUs: number, specs: SpanSpec[]) {
  const services = [...new Set(specs.map((spec) => spec.service))];
  const processes = Object.fromEntries(
    services.map((service, i) => [
      `p${i + 1}`,
      {
        serviceName: service,
        tags: tagList({
          "service.version": service === "bms-adapter" ? "1.4.2" : "2.11.0",
          "host.name": `${service}-${i % 2 === 0 ? "7f9c" : "5d21"}`,
          "deployment.environment": "production",
        }),
      },
    ]),
  );
  const processOf = (service: string) => `p${services.indexOf(service) + 1}`;
  return {
    traceID: traceId,
    spans: specs.map((spec) => ({
      traceID: traceId,
      spanID: hex16(spec.id, traceId),
      operationName: spec.operation,
      references:
        spec.parent === undefined
          ? []
          : [{ refType: "CHILD_OF", traceID: traceId, spanID: hex16(spec.parent, traceId) }],
      startTime: startUs + spec.at,
      duration: spec.took,
      tags: tagList({
        "span.kind": spec.kind,
        ...(spec.tags ?? {}),
        ...(spec.error === undefined ? {} : { error: true, "otel.status_code": "ERROR" }),
      }),
      logs:
        spec.error === undefined
          ? []
          : [
              {
                timestamp: startUs + spec.at + spec.took,
                fields: tagList({ event: "exception", "exception.message": spec.error }),
              },
            ],
      processID: processOf(spec.service),
      warnings: null,
      flags: 1,
    })),
    processes,
    warnings: null,
  };
}

/** A shorter trace of the same services, for the search list. */
function smallTrace(entry: (typeof OTHER_TRACES)[number]) {
  const specs: SpanSpec[] = [
    {
      id: "r",
      service: "ops-portal",
      operation: entry.route,
      kind: "server",
      at: 0,
      took: entry.took,
    },
    {
      id: "g",
      parent: "r",
      service: "api-gateway",
      operation: entry.route.replace(" /", " /v2/"),
      kind: "server",
      at: 2_800,
      took: entry.took - 9_000,
    },
    {
      id: "a",
      parent: "g",
      service: "auth-service",
      operation: "verify session",
      kind: "server",
      at: 4_100,
      took: 7_900,
    },
    {
      id: "s",
      parent: "g",
      service: "asset-service",
      operation: "GetRack",
      kind: "server",
      at: 14_000,
      took: Math.round(entry.took * 0.3),
    },
    {
      id: "t",
      parent: "g",
      service: "telemetry-service",
      operation: "GetRackSeries",
      kind: "server",
      at: 14_600,
      took: Math.round(entry.took * 0.55),
      ...(entry.error ? { error: "metrics query cancelled" } : {}),
    },
  ];
  return jaegerTrace(entry.id, (GALLERY_NOW - entry.minutesAgo * 60_000) * 1000, specs);
}

function allTraces() {
  return [
    jaegerTrace(RACK_TRACE_ID, (GALLERY_NOW - 60_000) * 1000, rackLookup()),
    ...OTHER_TRACES.map(smallTrace),
  ];
}

export interface TraceServer {
  baseUrl: string;
  close(): Promise<void>;
}

/** Starts the stand-in on a free port of the loopback address. */
export async function startTraceServer(): Promise<TraceServer> {
  const traces = allTraces();
  const services = [
    ...new Set(traces.flatMap((trace) => Object.values(trace.processes).map((p) => p.serviceName))),
  ].sort();
  const server: Server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    const send = (status: number, body: unknown) => {
      response.writeHead(status, { "content-type": "application/json" });
      response.end(JSON.stringify(body));
    };
    if (request.method !== "GET") return send(405, { errors: [{ msg: "read only" }] });
    const parts = url.pathname.split("/").filter((part) => part !== "");
    if (parts[0] !== "api") return send(404, { errors: [{ code: 404, msg: "not found" }] });
    if (parts[1] === "services" && parts.length === 2) {
      return send(200, { data: services, total: services.length });
    }
    const operationsOf = (service: string) => {
      const names = new Map<string, string>();
      for (const trace of traces) {
        for (const span of trace.spans) {
          const process = trace.processes[span.processID as keyof typeof trace.processes];
          if (process?.serviceName !== service) continue;
          const kind = span.tags.find((tag) => tag.key === "span.kind")?.value;
          names.set(span.operationName, String(kind ?? ""));
        }
      }
      return [...names].map(([name, spanKind]) => ({ name, spanKind }));
    };
    if (parts[1] === "services" && parts[3] === "operations") {
      const list = operationsOf(decodeURIComponent(parts[2] ?? "")).map((op) => op.name);
      return send(200, { data: list, total: list.length });
    }
    if (parts[1] === "operations") {
      const list = operationsOf(url.searchParams.get("service") ?? "");
      return send(200, { data: list, total: list.length });
    }
    if (parts[1] === "traces" && parts.length === 3) {
      const trace = traces.find((item) => item.traceID === parts[2]);
      if (trace === undefined)
        return send(404, { errors: [{ code: 404, msg: "trace not found" }] });
      return send(200, { data: [trace], total: 1 });
    }
    if (parts[1] === "traces") {
      const service = url.searchParams.get("service") ?? "";
      const list = traces.filter((trace) =>
        Object.values(trace.processes).some((process) => process.serviceName === service),
      );
      return send(200, { data: list, total: list.length });
    }
    return send(404, { errors: [{ code: 404, msg: "not found" }] });
  });
  // Jaeger's own query port when it is free, else any; a new worker moves the source to it.
  const listen = (port: number) =>
    new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(port, "127.0.0.1", () => {
        server.off("error", reject);
        resolve();
      });
    });
  try {
    await listen(16686);
  } catch {
    await listen(0);
  }
  const { port } = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}
