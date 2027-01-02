import type {
  StartBlock,
  StartBlockType,
  StartDefault,
  StartPage,
  StartView,
} from "../../../api/generated/shapes";
import { error, type FakeArea, type FakeRequest, json } from "../../../test/fakeServer";

/**
 * Fake Start page of one view at most, written from docs/api/start.md: the person's own view once a test sets one,
 * else Kalzit's default without the blocks the person may not use, the others moved up.
 */
export interface FakeStartState {
  /** The person's own view: its blocks; `null` follows the default. */
  own: StartBlock[] | null;
  narrowOrder: string[];
  /** Counts the saves of the own view. */
  version: number;
  /** Whose default the person follows. */
  default: StartDefault;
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
  const state: FakeStartState = {
    own: null,
    narrowOrder: [],
    version: 1,
    default: { origin: "builtin", name: null },
    somewhere: [],
    readable: true,
  };

  function handle({ method, route, body, permissions }: FakeRequest): Response | undefined {
    const at = /^\/api\/orgs\/[^/]+\/start(\/.*)?$/.exec(route);
    if (at === null) {
      return undefined;
    }
    const what = `${method} ${at[1] ?? ""}`.trim();
    const answer = () => pageFor(permissions);
    switch (what) {
      case "GET":
        return json(200, answer());
      case "POST /views":
        store(body.doc);
        state.version = 1;
        return json(201, answer().views[0]);
      case "PUT /views/v1":
        if (body.version !== state.version) {
          return json(409, {
            error: { code: "version_conflict", message: "the view was changed" },
            current: answer().views[0],
          });
        }
        store(body.doc);
        state.version += 1;
        return json(200, answer().views[0]);
      case "POST /views/v1/reset":
        state.own = null;
        state.narrowOrder = [];
        return json(200, answer());
      default:
        return error(404, "not_found");
    }
  }

  /** A block without settings keeps the ones it has, and stays as unavailable as it was. */
  function store(doc: unknown) {
    const sent = doc as { blocks: Omit<StartBlock, "available">[]; narrowOrder: string[] };
    state.own = sent.blocks.map((block) => {
      const before = state.own?.find((one) => one.id === block.id && one.type === block.type);
      return { ...block, available: block.settings !== undefined || before?.available !== false };
    });
    state.narrowOrder = sent.narrowOrder;
  }

  function pageFor(permissions: ReadonlySet<string>): StartPage {
    const blockTypes = typesFor(new Set([...permissions, ...state.somewhere]));
    const own = state.own !== null;
    const standard = [
      startBlock("favorites", [0, 0, 8, 7]),
      startBlock("recents", [8, 0, 8, 7]),
    ].filter((block) => blockTypes.some((one) => one.type === block.type));
    const view: StartView = {
      id: own ? "v1" : null,
      name: own ? "My start" : null,
      version: own ? state.version : null,
      basedOn: own ? "builtin" : null,
      updatedAt: null,
      readable: state.readable,
      doc: {
        schema: 1,
        blocks: state.readable ? (state.own ?? standard) : [],
        narrowOrder: state.narrowOrder,
      },
    };
    return {
      origin: own ? "own" : state.default.origin,
      default: state.default,
      views: [view],
      blockTypes,
      limits: LIMITS,
    };
  }

  return { state, handle };
}
