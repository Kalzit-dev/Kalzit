import type { FakeArea } from "../../../test/fakeServer";
import type { OwnTextPage, PageMethod, PageMethods, Pictures } from "../signInPage/api";

/**
 * The administration's routes of the sign-in page for tests (docs/api/sign-in-page.md): picture,
 * own pages and methods. They keep what the tests arrange and refuse what the page shows words for.
 */
export interface FakeSignInPageState {
  pictures: Pictures;
  pages: OwnTextPage[];
  methods: PageMethods;
}

export const pageMethod = (values: Partial<PageMethod> & { id: string }): PageMethod => ({
  kind: "oidc",
  slug: values.id,
  name: values.id,
  enabled: true,
  label: { de: "", en: "" },
  shown: true,
  ...values,
});

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

const refusal = (status: number, code: string, reason?: string) =>
  json(status, {
    error: { code, message: "refused", ...(reason === undefined ? {} : { reason }) },
  });

export function signInPageFake(): FakeArea<FakeSignInPageState> {
  const state: FakeSignInPageState = {
    pictures: { current: null, previous: null },
    pages: [],
    methods: {
      methods: [
        pageMethod({ id: "passkey", kind: "passkey", name: "" }),
        pageMethod({ id: "password", kind: "password", name: "" }),
      ],
      arranged: false,
      passwordForm: "collapsed",
      localSignIn: true,
      directories: [],
      version: 0,
      readOnly: false,
      ignored: false,
    },
  };
  // Only server routes, below.
  return { state, handle: () => undefined };
}

export function handleSignInPageRoute(
  state: FakeSignInPageState,
  path: string,
  method: string,
  body: Record<string, unknown>,
): Response | undefined {
  const picture = "/api/admin/branding/sign-in-picture";
  if (path.startsWith(picture)) {
    const { current, previous } = state.pictures;
    if (method === "PUT") {
      state.pictures = {
        current: {
          sha256: "cd".repeat(32),
          width: 1920,
          height: 1080,
          bytes: 640_000,
          fileName: String(body.fileName),
          updatedAt: 1_800_000_000_000,
        },
        previous: current,
      };
    } else if (method === "DELETE") {
      state.pictures = { current: null, previous: current };
    } else if (method === "POST") {
      state.pictures = { current: previous, previous: current };
    }
    return json(200, state.pictures);
  }
  if (path === "/api/admin/pages" && method === "GET") {
    return json(200, { items: state.pages });
  }
  if (path.startsWith("/api/admin/pages/")) {
    const slug = path.slice("/api/admin/pages/".length);
    const others = state.pages.filter((page) => page.slug !== slug);
    if (method === "DELETE") {
      state.pages = others;
      return new Response(null, { status: 204 });
    }
    const page = { ...(body as unknown as OwnTextPage), slug, version: Number(body.version) + 1 };
    state.pages = [...others, page];
    return json(200, page);
  }
  if (path === "/api/admin/sign-in/methods") {
    if (method === "PUT") {
      const next = body as unknown as Pick<PageMethods, "methods" | "passwordForm" | "version"> & {
        arranged?: boolean;
      };
      if (next.version !== state.methods.version) {
        return refusal(409, "version_conflict");
      }
      const known = new Map(state.methods.methods.map((one) => [one.id, one]));
      const methods =
        next.methods.length === 0
          ? state.methods.methods
          : next.methods.map((one) => ({ ...(known.get(one.id) as PageMethod), ...one }));
      const wayIn =
        next.passwordForm !== "hidden" ||
        methods.some((one) => ["oidc", "saml"].includes(one.kind) && one.shown && one.enabled);
      if (!wayIn) {
        return refusal(409, "conflict", "sign_in_page.last_method");
      }
      state.methods = {
        ...state.methods,
        methods,
        arranged: next.arranged !== false && next.methods.length > 0,
        passwordForm: next.passwordForm,
        version: next.version + 1,
      };
    }
    return json(200, state.methods);
  }
  return undefined;
}
