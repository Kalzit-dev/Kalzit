import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { type SignInProviders, signInProvidersIn } from "../../../api/auth";
import type { LoginSearch } from "../../../app/baseRoutes";
import { type Branding, brandingIn } from "../../../appearance/api";
import { applyLook, lookFrom } from "../../../appearance/look";
import type { Announcement } from "../../../appearance/signInDesign";
import {
  PREVIEW_STATES,
  type PreviewState,
  SignInPreviewContext,
} from "../../../appearance/signInPreview";
import { SignInPage } from "../../../auth/LoginPage";
import {
  getRegistration,
  type RegistrationAvailability,
  registrationKey,
} from "../../../auth/registrationApi";
import { LinkButton } from "../../../components/Button";
import { Field } from "../../../components/Field";
import { Hint } from "../../../components/Hint";
import { SegmentedControl } from "../../../components/SegmentedControl";
import { Select } from "../../../components/Select";
import {
  LANGUAGES,
  type Language,
  LanguageScope,
  languageReady,
  type Translate,
  useI18n,
} from "../../../i18n/i18n";
import { withBase } from "../../../lib/basePath";
import { useTheme } from "../../../theme/theme";
import { LoadState } from "../../admin/components/Section";
import "./signInPage.css";

const DEVICES = ["desktop", "phone"] as const;
type Device = (typeof DEVICES)[number];

/** The page in CSS pixels, drawn smaller where there is less room. */
const SIZE: Record<Device, { width: number; height: number }> = {
  desktop: { width: 1280, height: 720 },
  phone: { width: 360, height: 740 },
};

const SCHEMES = ["light", "dark"] as const;
type Scheme = (typeof SCHEMES)[number];

/**
 * The preview beside the settings of the sign-in page (docs/api/sign-in-page.md): the page itself
 * (`SignInPage`), drawn from the stored settings in a frame that takes neither focus nor clicks
 * and sends nothing. Its layout follows the frame's width. Screen readers hear one sentence about
 * it instead of a second sign-in page.
 */
export function SignInPreview({
  announcement,
  phoneFirst = false,
}: {
  /** The stored announcement, for the state that shows it outside its time too. */
  announcement: Record<Language, Announcement> | null;
  phoneFirst?: boolean;
}) {
  const { t, language: own } = useI18n();
  const contrast = useTheme() === "contrast";
  const [device, setDevice] = useState<Device>(phoneFirst ? "phone" : "desktop");
  const [chosen, setChosen] = useState<Scheme>("light");
  const [language, setLanguage] = useState<Language>(own);
  const [state, setState] = useState<PreviewState>("normal");
  const [ready, setReady] = useState<Language>(own);
  const textId = useId();

  useEffect(() => {
    let current = true;
    void languageReady(language).then(
      () => {
        if (current) {
          setReady(language);
        }
      },
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [language]);

  // Asked anew, not taken from a minute ago: a provider or the password sign-in may just have
  // changed on another page, and the preview shows what people get now.
  const branding = useQuery({ ...brandingIn(ready), staleTime: 0 });
  const providers = useQuery({ ...signInProvidersIn(ready), staleTime: 0 });
  const signUp = useQuery({ queryKey: registrationKey, queryFn: getRegistration, retry: false });
  const fixed = branding.data?.signIn.design.scheme;
  const scheme = fixed === "light" || fixed === "dark" ? fixed : chosen;
  const failed = branding.error ?? providers.error;

  return (
    <section className="signin-preview" aria-label={t("signInPage.preview.region")}>
      <div className="signin-preview__bar">
        <div className="signin-preview__cell">
          <SegmentedControl
            size="small"
            label={t("signInPage.preview.device")}
            value={device}
            options={DEVICES.map((value) => ({
              value,
              label: t(`signInPage.preview.${value}`),
            }))}
            onChange={setDevice}
          />
        </div>
        <div className="signin-preview__cell">
          <SegmentedControl
            size="small"
            label={t("signInPage.preview.scheme")}
            value={scheme}
            disabled={fixed !== "visitor"}
            options={SCHEMES.map((value) => ({ value, label: t(`theme.${value}`) }))}
            onChange={setChosen}
          />
        </div>
        <div className="signin-preview__cell">
          <SegmentedControl
            size="small"
            label={t("signInPage.preview.language")}
            value={language}
            options={LANGUAGES.map((value) => ({
              value,
              label: value.toUpperCase(),
              name: t(`language.${value}`),
            }))}
            onChange={setLanguage}
          />
        </div>
      </div>
      <Field label={t("signInPage.preview.state")}>
        <Select value={state} onChange={(value) => setState(value as PreviewState)}>
          {PREVIEW_STATES.map((value) => (
            <option key={value} value={value}>
              {t(`signInPage.preview.state.${value}`)}
            </option>
          ))}
        </Select>
      </Field>
      {branding.data === undefined || providers.data === undefined ? (
        <LoadState
          error={failed}
          onRetry={() => {
            void branding.refetch();
            void providers.refetch();
          }}
        />
      ) : (
        <>
          <p id={textId} className="visually-hidden">
            {sentenceOf(t, branding.data, providers.data, scheme)}
          </p>
          <PreviewFrame
            key={`${state}-${ready}`}
            branding={shown(branding.data, state, announcement?.[ready] ?? sample(t))}
            providers={providers.data}
            signUp={signUp.data}
            language={ready}
            device={device}
            scheme={scheme}
            state={state}
          />
        </>
      )}
      {contrast ? <Hint>{t("signInPage.preview.contrast")}</Hint> : null}
      <LinkButton
        variant="ghost"
        icon="external"
        href={withBase("/anmelden?vorschau=1")}
        target="_blank"
        rel="noopener"
      >
        {t("signInPage.preview.open")}
      </LinkButton>
    </section>
  );
}

const sample = (t: Translate): Announcement => ({
  text: t("signInPage.preview.sample"),
  kind: "note",
});

/** The brand as a state shows it: the announcement also outside its time. */
function shown(branding: Branding, state: PreviewState, banner: Announcement): Branding {
  return state === "banner" && branding.signIn.design.banner === null
    ? {
        ...branding,
        signIn: { ...branding.signIn, design: { ...branding.signIn.design, banner } },
      }
    : branding;
}

function sentenceOf(
  t: Translate,
  branding: Branding,
  providers: SignInProviders,
  scheme: Scheme,
): string {
  const { design, backdrop } = branding.signIn;
  const ways =
    providers.methods?.length ??
    providers.providers.filter((provider) => provider.kind !== "ldap").length + 1;
  const picture =
    design.layout === "none"
      ? "none"
      : design.picture !== null
        ? "own"
        : backdrop
          ? "drawing"
          : "plain";
  return t("signInPage.preview.describe", {
    side: t(`signInPage.side.${design.formSide}`),
    layout: t(`signInPage.layout.${design.layout}`),
    picture: t(`signInPage.preview.picture.${picture}`),
    scheme: t(`theme.${scheme}`),
    ways,
    links: design.links.length,
  });
}

/** Given its data, it asks for none: whatever would load answers from here. */
function useGivenData(
  branding: Branding,
  providers: SignInProviders,
  signUp: RegistrationAvailability | undefined,
  language: Language,
): QueryClient {
  const failing = providers.providers.find((provider) => provider.kind !== "ldap")?.slug;
  const client = useMemo(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            retry: false,
            refetchOnMount: false,
            refetchOnWindowFocus: false,
            refetchOnReconnect: false,
          },
        },
      }),
    [],
  );
  // Before the children read it, and again when the settings change.
  useMemo(() => {
    client.setQueryData(brandingIn(language).queryKey, branding);
    for (const way of [undefined, failing]) {
      client.setQueryData(signInProvidersIn(language, way).queryKey, providers);
    }
    client.setQueryData(
      registrationKey,
      signUp ?? { available: false, requiresApproval: false, allowedDomains: [] },
    );
  }, [client, branding, providers, signUp, language, failing]);
  return client;
}

function PreviewFrame({
  branding,
  providers,
  signUp,
  language,
  device,
  scheme,
  state,
}: {
  branding: Branding;
  providers: SignInProviders;
  signUp: RegistrationAvailability | undefined;
  language: Language;
  device: Device;
  scheme: Scheme;
  state: PreviewState;
}) {
  const client = useGivenData(branding, providers, signUp, language);
  const stage = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const { width, height } = SIZE[device];

  useLayoutEffect(() => {
    const element = stage.current;
    if (element === null) {
      return;
    }
    const scaleToRoom = () => {
      const room = element.parentElement?.clientWidth ?? 0;
      const scale = room === 0 ? 1 : Math.min(1, room / width);
      element.style.setProperty("--preview-width", `${width}px`);
      element.style.setProperty("--preview-height", `${height}px`);
      element.style.setProperty("--preview-scale", String(scale));
    };
    scaleToRoom();
    if (element.parentElement === null || typeof ResizeObserver === "undefined") {
      return;
    }
    const observer = new ResizeObserver(scaleToRoom);
    observer.observe(element.parentElement);
    return () => observer.disconnect();
  }, [width, height]);

  // The colors and sizes of the page alone, on the frame; the settings around keep theirs.
  const { accent, scheme: fixed } = branding.signIn.design;
  useLayoutEffect(() => {
    const element = frame.current;
    if (element === null) {
      return;
    }
    delete element.dataset.light;
    delete element.dataset.dark;
    element.dataset[scheme] =
      scheme === "light" ? branding.defaultThemeLight : branding.defaultThemeDark;
    applyLook(
      element,
      lookFrom({ ...branding, accent: accent ?? branding.accent }),
      fixed === "visitor" ? undefined : fixed,
    );
  }, [branding, accent, fixed, scheme]);

  const context = useMemo(
    () => ({ state, language, scheme, narrow: device === "phone" }),
    [state, language, scheme, device],
  );
  const first = providers.providers.find((provider) => provider.kind !== "ldap");
  const search: LoginSearch =
    state === "signedOut"
      ? { signedOut: true }
      : state === "unavailable"
        ? { sso: "unavailable", provider: first?.slug }
        : {};
  return (
    <div className="signin-preview__room">
      {/* Neither focus, clicks nor sending, and not read out: the sentence above says what it is. */}
      <div ref={stage} className="signin-preview__stage" inert aria-hidden="true">
        <div ref={frame} className="signin-preview__page">
          <QueryClientProvider client={client}>
            <LanguageScope value={language}>
              <SignInPreviewContext value={context}>
                <SignInPage variant="main" search={search} />
              </SignInPreviewContext>
            </LanguageScope>
          </QueryClientProvider>
        </div>
      </div>
    </div>
  );
}
