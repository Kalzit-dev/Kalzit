import arangodb from "../assets/logos/arangodb.svg?raw";
import clickhouse from "../assets/logos/clickhouse.svg?raw";
import couchbase from "../assets/logos/couchbase.svg?raw";
import databricks from "../assets/logos/databricks.svg?raw";
import elasticsearch from "../assets/logos/elasticsearch.svg?raw";
import googlebigquery from "../assets/logos/googlebigquery.svg?raw";
import influxdb from "../assets/logos/influxdb.svg?raw";
import jaeger from "../assets/logos/jaeger.svg?raw";
import jira from "../assets/logos/jira.svg?raw";
import mariadb from "../assets/logos/mariadb.svg?raw";
import mongodb from "../assets/logos/mongodb.svg?raw";
import mysql from "../assets/logos/mysql.svg?raw";
import neo4j from "../assets/logos/neo4j.svg?raw";
import opensearch from "../assets/logos/opensearch.svg?raw";
import postgresql from "../assets/logos/postgresql.svg?raw";
import prometheus from "../assets/logos/prometheus.svg?raw";
import redis from "../assets/logos/redis.svg?raw";
import snowflake from "../assets/logos/snowflake.svg?raw";
import sqlite from "../assets/logos/sqlite.svg?raw";
import { isPluginKind, type KindFamily, kindFamily, kindMonogram } from "../lib/sourceKinds";
import { Icon, type IconName } from "./Icon";
import "./sourceMark.css";

/**
 * How a data source kind is shown: the product's logo where there is one (Simple Icons files in
 * ui/src/assets/logos, see NOTICE.md there), used only to identify the data source, next to the
 * product name; otherwise a neutral line glyph for its family of data (lib/sourceKinds.ts). A kind
 * added later only needs an entry in KIND_FAMILIES and, with a logo, in KIND_LOGOS; one without an
 * entry gets the generic glyph.
 */

/** The files as bundled: one filled path each on a 24 px box, read once at load. */
const LOGO_FILES = {
  arangodb,
  clickhouse,
  couchbase,
  databricks,
  elasticsearch,
  googlebigquery,
  influxdb,
  jaeger,
  jira,
  mariadb,
  mongodb,
  mysql,
  neo4j,
  opensearch,
  postgresql,
  prometheus,
  redis,
  snowflake,
  sqlite,
} as const;

export type LogoName = keyof typeof LOGO_FILES;

function pathOf(svg: string): string {
  return /<path d="([^"]+)"/.exec(svg)?.[1] ?? "";
}

export const LOGO_PATHS = Object.fromEntries(
  Object.entries(LOGO_FILES).map(([name, svg]) => [name, pathOf(svg)]),
) as Record<LogoName, string>;

/**
 * The logos per kind. A kind that serves two products (MySQL and MariaDB, Elasticsearch and
 * OpenSearch) shows both. SQL Server, Loki, Memgraph and TigerGraph have no file their owners allow to
 * be copied into another product, and Simple Icons' "Graphite" is another product than the metrics
 * store, so they keep the glyph (NOTICE.md).
 */
export const KIND_LOGOS: Readonly<Record<string, readonly LogoName[]>> = {
  postgres: ["postgresql"],
  mysql: ["mysql", "mariadb"],
  sqlite: ["sqlite"],
  clickhouse: ["clickhouse"],
  clickhouse_native: ["clickhouse"],
  prometheus: ["prometheus"],
  influxdb: ["influxdb"],
  mongodb: ["mongodb"],
  elasticsearch: ["elasticsearch", "opensearch"],
  opensearch: ["opensearch"],
  neo4j: ["neo4j"],
  bigquery: ["googlebigquery"],
  snowflake: ["snowflake"],
  databricks: ["databricks"],
  jaeger: ["jaeger"],
  redis: ["redis"],
  arangodb: ["arangodb"],
  couchbase: ["couchbase"],
  jira: ["jira"],
};

export function kindLogos(kind: string): readonly LogoName[] {
  return Object.hasOwn(KIND_LOGOS, kind) ? (KIND_LOGOS[kind] ?? []) : [];
}

/**
 * The glyph per family: icons of the one icon set (components/Icon.tsx), so they share its grid,
 * stroke and size with every other icon.
 */
const FAMILY_ICONS: Record<KindFamily, IconName> = {
  sql: "table",
  sqlFile: "fileTable",
  metrics: "activity",
  documents: "documents",
  search: "searchIndex",
  file: "file",
  http: "globe",
  graph: "network",
  issues: "checklist",
  plugin: "plugin",
  // A database cylinder, for kinds this UI does not know yet.
  generic: "dataSources",
};

export interface SourceMarkProps {
  /** The type of the source ("postgres", "neo4j", a plugin's id). */
  type: string;
  /** `small` next to a name in a list or a button, `medium` (default) in a card. */
  size?: "small" | "medium";
  /**
   * The mark stands alone and is read out as this name. Left out, it is decorative: the source's
   * or its type's name stands next to it.
   */
  label?: string | undefined;
  /** A plugin type's name: its letters stand in the tile, where a built-in type has its logo. */
  name?: string | undefined;
}

/**
 * The logo of a data source's type, or its glyph, in a tile. Logos keep their brand color on a
 * light tile in every scheme (several are dark blue and would vanish on dark); the contrast theme
 * draws them in the text color. Glyphs follow the text color.
 */
export function SourceMark({ type, size = "medium", label, name = label }: SourceMarkProps) {
  const small = size === "small";
  const logos = kindLogos(type);
  const letters = name !== undefined && isPluginKind(type) ? kindMonogram(name) : undefined;
  const logo = letters === undefined && logos.length > 0;
  const classes = ["kind-mark", logo ? "kind-mark--logo" : null, small ? "kind-mark--small" : null]
    .filter((part) => part !== null)
    .join(" ");
  return (
    <span
      className={classes}
      {...(logo ? { "data-logos": logos.length } : { "data-family": kindFamily(type) })}
      {...(label === undefined ? { "aria-hidden": true } : { role: "img", "aria-label": label })}
    >
      {letters !== undefined ? (
        <span className="kind-mark__letters">{letters}</span>
      ) : logo ? (
        logos.map((one) => (
          <svg
            key={one}
            className="kind-logo"
            data-logo={one}
            viewBox="0 0 24 24"
            fill="currentColor"
            aria-hidden="true"
            focusable="false"
          >
            <path d={LOGO_PATHS[one]} />
          </svg>
        ))
      ) : (
        // Glyph and logo tiles look about equally full side by side: 24 px, 16 px when small.
        <Icon name={FAMILY_ICONS[kindFamily(type)]} size={small ? undefined : "xl"} />
      )}
    </span>
  );
}
