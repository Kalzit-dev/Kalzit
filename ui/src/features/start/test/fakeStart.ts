import type {
  StartBlock,
  StartBlockType,
  StartPage,
  StartView,
} from "../../../api/generated/shapes";
import { type FakeArea, type FakeRequest, json } from "../../../test/fakeServer";

/**
 * Fake `GET /start`, written from docs/api/start.md: the person's own view once a test sets one,
 * else Kalzit's default without the blocks the person may not use, the others moved up.
 */
export interface FakeStartState {
  /** The person's own view: its blocks; `null` follows the default. */
  own: StartBlock[] | null;
  narrowOrder: string[];
  /** Read rights the person holds on something single, through a grant or a team. */
  somewhere: string[];
  /** `false`: a later version saved the view. */
  readable: boolean;
}

const LIMITS = { views: 8, blocks: 24, queryBlocks: 6, bytes: 65_536 };

const PARTS: Record<string, readonly [part: string, permission: string][]> = {
  favorites: [
    ["dashboards", "dashboards:read"],
    ["analyses", "analyses:read"],
  ],
  recents: [
    ["dashboards", "dashboards:read"],
    ["analyses", "analyses:read"],
    ["queries", "datasources:query"],
  ],
  quickActions: [
    ["dashboard", "dashboards:write"],
    ["explore", "datasources:query"],
    ["datasource", "datasources:write"],
    ["analysis", "analyses:write"],
    ["alertRule", "alerts:write"],
    ["report", "reports:write"],
  ],
};

function typesFor(permissions: ReadonlySet<string>): StartBlockType[] {
  return Object.entries(PARTS).flatMap(([type, needs]): StartBlockType[] => {
    const parts = needs.filter(([, right]) => permissions.has(right)).map(([part]) => part);
    return parts.length === 0
      ? []
      : [
          {
            type: type as StartBlockType["type"],
            minW: 6,
            minH: 3,
            w: 8,
            h: 7,
            multiple: false,
            queries: false,
            parts,
          },
        ];
  });
}

/** A block of a view, available and with its defaults unless said otherwise. */
export function startBlock(
  type: string,
  grid: [x: number, y: number, w: number, h: number],
  more: Partial<StartBlock> = {},
): StartBlock {
  const [x, y, w, h] = grid;
  return { id: type, type, grid: { x, y, w, h }, available: true, settings: {}, ...more };
}

export function startFake(): FakeArea<FakeStartState> {
  const state: FakeStartState = { own: null, narrowOrder: [], somewhere: [], readable: true };

  function handle({ method, route, permissions }: FakeRequest): Response | undefined {
    if (method !== "GET" || !/^\/api\/orgs\/[^/]+\/start$/.test(route)) {
      return undefined;
    }
    const blockTypes = typesFor(new Set([...permissions, ...state.somewhere]));
    const own = state.own !== null;
    const standard = [
      startBlock("favorites", [0, 0, 8, 7]),
      startBlock("recents", [8, 0, 8, 7]),
    ].filter((block) => blockTypes.some((one) => one.type === block.type));
    const view: StartView = {
      id: own ? "v1" : null,
      name: own ? "My start" : null,
      version: own ? 1 : null,
      basedOn: own ? "builtin" : null,
      updatedAt: null,
      readable: state.readable,
      doc: {
        schema: 1,
        blocks: state.readable ? (state.own ?? standard) : [],
        narrowOrder: state.narrowOrder,
      },
    };
    const page: StartPage = {
      origin: own ? "own" : "builtin",
      views: [view],
      blockTypes,
      limits: LIMITS,
    };
    return json(200, page);
  }

  return { state, handle };
}
