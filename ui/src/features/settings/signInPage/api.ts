import { ApiError, expectShape, isApiError, isRecord, request } from "../../../api/client";
import { fileToBase64 } from "../api";

/**
 * Calls of Verwaltung > Anmeldeseite that are no setting of the registry
 * (docs/api/sign-in-page.md): the picture, the own text pages and the sign-in methods on the
 * page. Server admins only; every answer is checked.
 */

/** One text in both languages; an empty one falls back to the other. */
export interface Texts {
  de: string;
  en: string;
}

export function textsFrom(value: unknown): Texts {
  const texts = isRecord(value) ? value : {};
  return {
    de: typeof texts.de === "string" ? texts.de : "",
    en: typeof texts.en === "string" ? texts.en : "",
  };
}

export interface StoredPicture {
  sha256: string;
  width: number;
  height: number;
  bytes: number;
  fileName: string;
  updatedAt: number;
}

export interface Pictures {
  current: StoredPicture | null;
  previous: StoredPicture | null;
}

const PICTURE = "/api/admin/branding/sign-in-picture";
export const PICTURE_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;
export const MAX_PICTURE_BYTES = 2 * 1024 * 1024;
/** Below this a picture looks soft on a large screen. */
export const SMALL_PICTURE = { width: 1280, height: 720 };

function pictureFrom(value: unknown): StoredPicture | null {
  if (!isRecord(value) || typeof value.sha256 !== "string") {
    return null;
  }
  const number = (field: unknown) => (typeof field === "number" ? field : 0);
  return {
    sha256: value.sha256,
    width: number(value.width),
    height: number(value.height),
    bytes: number(value.bytes),
    fileName: typeof value.fileName === "string" ? value.fileName : "",
    updatedAt: number(value.updatedAt),
  };
}

function picturesFrom(answer: unknown): Pictures {
  const value = expectShape(answer, isRecord, "sign-in picture");
  return { current: pictureFrom(value.current), previous: pictureFrom(value.previous) };
}

export const getPictures = async () => picturesFrom(await request("GET", PICTURE));

export const uploadPicture = async (file: File) =>
  picturesFrom(
    await request("PUT", PICTURE, { data: await fileToBase64(file), fileName: file.name }),
  );

export async function removePicture(): Promise<void> {
  await request("DELETE", PICTURE);
}

/** Undo of an upload or a removal: the picture in use and the one before change places. */
export const restorePicture = async () =>
  picturesFrom(await request("POST", `${PICTURE}/restore`, {}));

export interface OwnTextPage {
  slug: string;
  title: Texts;
  text: Texts;
  version: number;
}

export const MAX_PAGES = 5;

export async function listPages(): Promise<OwnTextPage[]> {
  const value = expectShape(await request("GET", "/api/admin/pages"), isRecord, "own pages");
  const items = Array.isArray(value.items) ? value.items : [];
  return items.flatMap((item): OwnTextPage[] =>
    isRecord(item) && typeof item.slug === "string" && typeof item.version === "number"
      ? [
          {
            slug: item.slug,
            title: textsFrom(item.title),
            text: textsFrom(item.text),
            version: item.version,
          },
        ]
      : [],
  );
}

export async function savePage({ slug, title, text, version }: OwnTextPage): Promise<void> {
  await request("PUT", `/api/admin/pages/${encodeURIComponent(slug)}`, { title, text, version });
}

export async function deletePage(slug: string): Promise<void> {
  await request("DELETE", `/api/admin/pages/${encodeURIComponent(slug)}`);
}

export type PasswordForm = "expanded" | "collapsed" | "hidden";
export const PASSWORD_FORMS: readonly PasswordForm[] = ["expanded", "collapsed", "hidden"];

export interface PageMethod {
  /** `passkey`, `password` or the provider's id. */
  id: string;
  kind: "passkey" | "password" | "oidc" | "saml";
  /** Of a provider: its part of the address. */
  slug: string;
  name: string;
  /** False while the provider is paused; then nobody sees it, whatever is set here. */
  enabled: boolean;
  label: Texts;
  shown: boolean;
}

export interface PageMethods {
  methods: PageMethod[];
  arranged: boolean;
  passwordForm: PasswordForm;
  localSignIn: boolean;
  directories: string[];
  version: number;
  readOnly: boolean;
  /** `KALZIT_SIGNIN_PAGE=default`: visitors see the standard page, whatever is set here. */
  ignored: boolean;
}

const METHODS = "/api/admin/sign-in/methods";

function methodFrom(value: unknown): PageMethod[] {
  if (!isRecord(value) || typeof value.id !== "string") {
    return [];
  }
  const kind = (["passkey", "password", "oidc", "saml"] as const).find((k) => k === value.kind);
  return kind === undefined
    ? []
    : [
        {
          id: value.id,
          kind,
          slug: typeof value.slug === "string" ? value.slug : value.id,
          name: typeof value.name === "string" ? value.name : "",
          enabled: value.enabled !== false,
          label: textsFrom(value.label),
          shown: value.shown === true,
        },
      ];
}

function methodsFrom(answer: unknown): PageMethods {
  const value = expectShape(answer, isRecord, "sign-in methods");
  const form = PASSWORD_FORMS.find((known) => known === value.passwordForm);
  if (!Array.isArray(value.methods) || form === undefined || typeof value.version !== "number") {
    throw new ApiError("invalid_response", 0, "sign-in methods");
  }
  return {
    methods: value.methods.flatMap(methodFrom),
    arranged: value.arranged === true,
    passwordForm: form,
    localSignIn: value.localSignIn === true,
    directories: Array.isArray(value.directories)
      ? value.directories.filter((name): name is string => typeof name === "string")
      : [],
    version: value.version,
    readOnly: value.readOnly === true,
    ignored: value.ignored === true,
  };
}

export const getMethods = async () => methodsFrom(await request("GET", METHODS));

export interface MethodsInput {
  /** In their new order; empty for the order without a choice. */
  methods: readonly PageMethod[];
  passwordForm: PasswordForm;
  version: number;
  /** `false` keeps this order of the providers and no choice: the undo of the first change. */
  arranged?: boolean;
}

export async function setMethods({
  methods,
  arranged,
  passwordForm,
  version,
}: MethodsInput): Promise<PageMethods> {
  return methodsFrom(
    await request("PUT", METHODS, {
      methods: methods.map(({ id, label, shown }) => ({ id, label, shown })),
      passwordForm,
      version,
      arranged,
    }),
  );
}

export const isGone = (error: unknown) => isApiError(error, "not_found");

export const signInPageKeys = {
  pictures: ["admin", "signInPage", "pictures"] as const,
  pages: ["admin", "signInPage", "pages"] as const,
  // Under the key of the sign-in providers, whose changes change the methods too.
  methods: ["sso", "signInPageMethods"] as const,
};
