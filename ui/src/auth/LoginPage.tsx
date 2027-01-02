import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getRouteApi, Link, useRouter } from "@tanstack/react-router";
import {
  type FormEvent,
  type MouseEvent,
  type ReactNode,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import {
  forgetSessionData,
  keepDraftsOf,
  type LoginInput,
  login,
  loginLocal,
  logout,
  type Me,
  meQuery,
  type SignInProvider,
  type SignInProviders,
  signInProvidersIn,
  ssoStartUrl,
} from "../api/auth";
import { type ErrorCode, isApiError } from "../api/client";
import type { LoginSearch } from "../app/baseRoutes";
import { primeSignIn } from "../app/primePage";
import { brandingIn, useBrandingSync } from "../appearance/api";
import { LimitedMarkdown } from "../appearance/LimitedMarkdown";
import { SignInPreviewContext } from "../appearance/signInPreview";
import { Button, buttonClass, LinkButton } from "../components/Button";
import { Checkbox } from "../components/Checkbox";
import { Icon } from "../components/Icon";
import { TextField } from "../components/TextField";
import { errorReason } from "../features/datasources/reasons";
import { fetchPrompt, isPrompt, type Prompt } from "../features/security/api";
import {
  LinkPasswordStep,
  SecondFactorSetup,
  SecondFactorStep,
} from "../features/security/SecondFactorStep";
import { type Translate, useI18n } from "../i18n/i18n";
import { leavePage } from "../lib/leavePage";
import { readPreference, writePreference } from "../lib/storage";
import { useDocumentTitle } from "../lib/useDocumentTitle";
import {
  AccessAlert,
  AccessEnd,
  AccessLayout,
  AccessNotice,
  AccessNoticePlace,
} from "./AccessLayout";
import { formatWait, useCountdown, waitUntil } from "./countdown";
import { PasswordField } from "./PasswordField";
import { type PasskeyFailure, usePasskeySignIn } from "./passkeySignIn";
import { getRegistration, registrationKey } from "./registrationApi";
import { playSignInLight } from "./signInLight";
import { SSO_OUTCOMES, type SsoOutcome } from "./ssoOutcome";
import "./auth.css";
import { dateTimeFormat } from "../lib/regionalFormat";
import {
  type FieldErrors,
  fieldFromServer,
  firstInvalid,
  type LoginField,
  preventComposingSubmit,
  trimWhitespace,
  validateLogin,
} from "./validation";

const FIELD_ORDER: readonly LoginField[] = ["email", "password"];
const loginRoute = getRouteApi("/login");
const localRoute = getRouteApi("/anmelden/lokal");

/** Whether this browser opened the folded password form last time ("Sign in with password"). */
const PASSWORD_OPEN_KEY = "kalzit.signIn.passwordOpen";

/** The reason of `POST /auth/login` when password sign-in is off for the account. */
const PASSWORD_OFF = "sso.password_sign_in_off";
/** The budget of the typed email is used up, from whatever device (docs/api/access.md). */
const ADDRESS_LOCKED = "sign_in.address_locked";
/** A directory could not be reached and no local account matched (docs/api/sso.md, LDAP). */
const DIRECTORY_UNREACHABLE = "ldap.directory_unreachable";
/** The directory confirmed the person, but Kalzit refuses the sign-in; `outcome` says why. */
const DIRECTORY_REFUSED = "ldap.sign_in_refused";

function isSsoOutcome(value: string | undefined): value is SsoOutcome {
  return (SSO_OUTCOMES as readonly (string | undefined)[]).includes(value);
}

function errorCode(error: unknown): ErrorCode {
  return isApiError(error) ? error.code : "internal";
}

/**
 * Sign in (board Auth.dc.html, frames 3 to 5): the organization above the heading, the admin's
 * welcome text as its sentence and the admin's notice in the panel next to it (above the page on
 * narrow screens). With providers set up, their buttons come first, the first one as the main
 * action, and the password form follows open, folded or not at all, as the server says. Where a
 * passkey alone may sign in, "Mit Passkey anmelden" stands above the form (the main action
 * without providers, next to them otherwise) and the address field suggests saved passkeys.
 *
 * Once an admin arranged the ways to sign in (docs/api/sign-in-page.md), they stand in that order
 * with the labels written for them, and the first one is the main action.
 */
export function LoginPage() {
  const search = loginRoute.useSearch();
  return <SignInPage variant="main" search={search} />;
}

/**
 * The fixed, unlinked page `/anmelden/lokal`: always the password form, sent to the local
 * sign-in that lets the break-glass admin in while password sign-in is off.
 */
export function LocalLoginPage() {
  const search = localRoute.useSearch();
  return <SignInPage variant="local" search={search} />;
}

/** The second step as the preview in the settings shows it: a code from an app, of nobody. */
const PREVIEW_PROMPT: Prompt = {
  email: "name@example.com",
  setup: false,
  methods: ["totp"],
  lastUsed: null,
  allowed: { passkey: true, totp: true },
  requiredBy: null,
  lockedUntil: null,
  expiresAt: Number.MAX_SAFE_INTEGER,
};

/** How the password form shows: alone (no providers), open, folded behind a button, or not. */
type FormMode = "plain" | "expanded" | "collapsed" | "hidden";

/** A way to sign in on the page: a provider's button, the passkey's, or the password form. */
type Way =
  | { kind: "provider"; provider: SignInProvider }
  | { kind: "passkey"; label: string }
  | { kind: "password"; label: string };

/** The ways an admin put in order, as the page can show them; null where nobody did. */
function arrangedWays(
  answer: SignInProviders | undefined,
  passkeyOffered: boolean,
  mode: FormMode,
): Way[] | null {
  if (answer?.arranged !== true || answer.methods === undefined) {
    return null;
  }
  return answer.methods.flatMap((method): Way[] => {
    if (method.kind === "passkey") {
      return passkeyOffered ? [{ kind: "passkey", label: method.label }] : [];
    }
    if (method.kind === "password") {
      return mode === "hidden" ? [] : [{ kind: "password", label: method.label }];
    }
    const provider = answer.providers.find((candidate) => candidate.slug === method.slug);
    return provider === undefined
      ? []
      : [{ kind: "provider", provider: { ...provider, label: method.label } }];
  });
}

/**
 * Wrong credentials keep the email and select the password; after too many failures the button
 * counts down the wait the server names, and only its end is announced.
 */
export function SignInPage({
  variant,
  search,
}: {
  variant: "main" | "local";
  search: LoginSearch;
}) {
  const { t, language, dateLocale } = useI18n();
  const preview = useContext(SignInPreviewContext);
  const title = variant === "local" ? "access.login.localTitle" : "access.login.title";
  useDocumentTitle(preview === null ? title : undefined);
  const router = useRouter();
  const queryClient = useQueryClient();
  const branding = useBrandingSync(variant === "local");
  const welcome = branding?.signIn.welcome.trim() ?? "";
  const notice = branding?.signIn.notice.trim() ?? "";
  const organization = branding?.signIn.organization ?? "";
  const serverName = branding?.signIn.serverName ?? "";
  const maxFailures = branding?.signIn.maxFailures ?? null;
  const lockMinutes = branding?.signIn.lockMinutes ?? null;
  // A way that is not on the page comes with its address; so does the name of the provider whose
  // sign-in just failed.
  const providersQuery = useQuery({
    ...signInProvidersIn(language, search.weg ?? search.provider),
    enabled: variant === "main",
    placeholderData: (before) => before,
  });
  const signUp = useQuery({
    queryKey: registrationKey,
    queryFn: getRegistration,
    enabled: variant === "main",
    retry: false,
  });
  const listed = providersQuery.data?.providers ?? [];
  // LDAP directories sign people in through the password form, never with a button of their own
  // (board frame 1B); the first field then takes an email or a directory user name.
  const providers = listed.filter((provider) => provider.kind !== "ldap");
  const directory =
    variant === "main" ? listed.find((provider) => provider.kind === "ldap") : undefined;

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<FieldErrors<LoginField>>({});
  /** "Shared or borrowed computer": the browser does not become a known device. */
  const [shared, setShared] = useState(false);
  const [until, setUntil] = useState<number | null>(null);
  const [firstWait, setFirstWait] = useState(0);
  const [opened, setOpened] = useState(
    () => preview === null && readPreference(PASSWORD_OPEN_KEY) === "true",
  );
  const [focusEmail, setFocusEmail] = useState(false);
  /** The provider whose sign-in the browser is on its way to. */
  const [leaving, setLeaving] = useState<SignInProvider | null>(null);
  const headingId = useId();
  const refs = {
    email: useRef<HTMLInputElement>(null),
    password: useRef<HTMLInputElement>(null),
  };

  const left = useCountdown(until);
  const waiting = until !== null && left > 0;
  const waited = until !== null && left === 0;

  // The second step, when the account has a second factor or must set one up.
  const [prompt, setPrompt] = useState<Prompt | null>(() =>
    preview?.state === "secondFactor" ? PREVIEW_PROMPT : null,
  );
  const [pendingEnded, setPendingEnded] = useState(false);
  // Back from a provider with the second step still to take: its prompt comes from the server.
  const afterProvider = search.secondFactor === true;
  useEffect(() => {
    if (!afterProvider) {
      return;
    }
    let current = true;
    fetchPrompt().then(
      (next) => {
        if (current) {
          setPendingEnded(false);
          setPrompt(next);
        }
      },
      () => {
        if (current) {
          setPendingEnded(true);
        }
      },
    );
    return () => {
      current = false;
    };
  }, [afterProvider]);

  /** The way the sign-in just succeeded; its button draws a check before the app opens. */
  const [finished, setFinished] = useState<"password" | "passkey" | null>(null);

  async function signedIn(me: Me, to?: string, via: "password" | "passkey" = "password") {
    // The check in the button draws itself and the light runs once over the crystal's edges, side
    // by side (board Auth.dc.html, frame 14, "Bewegung"), then the app opens; with reduced motion
    // the check's token is 0 ms, the light does not run and the app opens at once.
    setFinished(via);
    // Whatever the previous session left (its preferences above all) is not this account's: gone
    // before the first request for this one. What this page shows of the server stays.
    forgetSessionData(queryClient, [
      signInProvidersIn(language, undefined).queryKey,
      brandingIn(language).queryKey,
      registrationKey,
    ]);
    // Work this person left when their session ended waits for them; nobody else's does.
    keepDraftsOf(me.id);
    queryClient.setQueryData(meQuery.queryKey, me);
    const href = to ?? search.redirect ?? "/";
    // The app's first data loads while the check and the light run.
    await Promise.all([
      pause(drawMs()),
      playSignInLight(),
      primeSignIn(router, queryClient, me, href),
    ]);
    await router.navigate({ href, replace: true });
  }

  const signIn = useMutation({
    mutationFn: (input: LoginInput): Promise<Me | { secondFactor: unknown }> =>
      variant === "local" ? loginLocal(input) : login(input),
    // A sign-in is never repeated on its own: each attempt counts against the sign-in limit.
    retry: false,
    onSuccess: async (result) => {
      if ("secondFactor" in result) {
        if (isPrompt(result.secondFactor)) {
          setPendingEnded(false);
          setPrompt(result.secondFactor);
        }
        return;
      }
      await signedIn(result);
    },
    onError: (error) => {
      const wait = waitUntil(error);
      if (wait !== null) {
        setUntil(wait);
        setFirstWait(Math.ceil((wait - Date.now()) / 1000));
        return;
      }
      const rejected = fieldFromServer(FIELD_ORDER, error);
      if (rejected !== undefined) {
        setErrors({ [rejected]: { key: "validation.serverRejected" } });
        refs[rejected].current?.focus();
      } else if (errorCode(error) === "validation") {
        refs.email.current?.focus();
      }
      // Wrong credentials: keep the email, let the user retype the password right away.
      if (errorCode(error) === "invalid_credentials") {
        refs.password.current?.select();
        refs.password.current?.focus();
      }
    },
  });

  const passkeyAllowed = providersQuery.data?.passkeySignIn === true;
  // Signing in with a passkey alone, where the server allows it (not on the break-glass form).
  const passkey = usePasskeySignIn({
    allowed: variant === "main" && preview === null && passkeyAllowed,
    shared,
    onSignedIn: (me) => signedIn(me, undefined, "passkey"),
  });

  // The preview shows the button without starting anything.
  const passkeyOffered = passkey.offered || (preview !== null && passkeyAllowed);
  const passkeyView = finished === null ? passkey.phase : "idle";

  function startPasskey() {
    signIn.reset();
    setSsoArrival(null);
    passkey.start();
  }

  useEffect(() => {
    if (focusEmail) {
      refs.email.current?.focus();
      setFocusEmail(false);
    }
  });

  // The way back from a provider ends here with its outcome; shown once the page stands, so
  // screen readers announce it, and given up with the next attempt.
  const [ssoArrival, setSsoArrival] = useState<SsoOutcome | null>(null);
  useEffect(() => {
    setSsoArrival(variant === "main" ? (search.sso ?? null) : null);
  }, [variant, search.sso]);

  let mode: FormMode = "plain";
  if (variant === "main" && providers.length > 0 && providersQuery.data !== undefined) {
    const form = providersQuery.data.passwordForm;
    if (directory !== undefined) {
      // Directory accounts always sign in with the form, whatever applies to local passwords.
      mode = form === "hidden" ? "collapsed" : form;
    } else {
      mode = providersQuery.data.localSignIn ? form : "hidden";
    }
  }
  const passwordOff = errorReason(signIn.error)?.reason === PASSWORD_OFF;
  // An answer about the password (it is off for the account) keeps the form where it was typed.
  const ways = arrangedWays(providersQuery.data, passkeyOffered, mode);
  const formShown =
    mode === "plain" ||
    mode === "expanded" ||
    (mode === "collapsed" &&
      ((opened && (ways === null || ways.some((way) => way.kind === "password"))) ||
        !signIn.isIdle ||
        preview?.state === "wrong"));
  // Until the server said which providers there are, the card waits instead of flashing a form
  // that then folds away.
  const ready = variant === "local" || providersQuery.data !== undefined || providersQuery.isError;

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (signIn.isPending || waiting) {
      return;
    }
    const found = validateLogin({ email, password }, directory !== undefined);
    setErrors(found);
    const invalid = firstInvalid(FIELD_ORDER, found);
    if (invalid !== undefined) {
      refs[invalid].current?.focus();
      return;
    }
    setUntil(null);
    setSsoArrival(null);
    passkey.clear();
    signIn.mutate({
      email: trimWhitespace(email),
      password,
      ...(shared ? { forgetBrowser: true } : {}),
    });
  }

  function edit(field: LoginField, setValue: (value: string) => void) {
    return (value: string) => {
      setValue(value);
      if (errors[field] !== undefined) {
        const next = { ...errors };
        delete next[field];
        setErrors(next);
      }
    };
  }

  function openForm() {
    setOpened(true);
    setFocusEmail(true);
    writePreference(PASSWORD_OPEN_KEY, "true");
  }

  function startSso(event: MouseEvent<HTMLAnchorElement>, provider: SignInProvider) {
    // A new tab or window (Ctrl, Shift, middle click) goes its own way; this one stays.
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) {
      return;
    }
    event.preventDefault();
    if (leaving !== null) {
      return;
    }
    setLeaving(provider);
    setSsoArrival(null);
    leavePage.go(event.currentTarget.href);
  }

  const fieldError = (field: LoginField) => {
    const error = errors[field];
    return error === undefined ? undefined : t(error.key, error.params);
  };

  // The form's notice: wrong credentials, the wait after too many failures, or another error.
  let alert: ReactNode = null;
  const code =
    preview?.state === "wrong"
      ? "invalid_credentials"
      : signIn.error === null
        ? null
        : errorCode(signIn.error);
  const reason = errorReason(signIn.error);
  const refusedOutcome = reason?.reason === DIRECTORY_REFUSED ? reason.params?.outcome : undefined;
  const addressLocked = reason?.reason === ADDRESS_LOCKED;
  if (waiting && addressLocked && until !== null) {
    // The email's budget: a pause until a time on the clock, from any device; no countdown.
    alert = (
      <AccessNotice
        tone="danger"
        icon="clock"
        title={t("access.login.addressLocked", {
          time: dateTimeFormat(dateLocale, { hour: "2-digit", minute: "2-digit" }).format(until),
        })}
        detail={
          maxFailures === null
            ? t("access.login.addressLockedDetail")
            : t("access.login.addressLockedDetailCount", { count: maxFailures })
        }
      />
    );
  } else if (waiting) {
    alert = (
      <AccessNotice
        tone="danger"
        icon="clock"
        title={t("access.login.rateLimited")}
        // The time runs on the button; the message says it once, so it is announced once.
        detail={
          firstWait > 60
            ? t("access.login.pauseMinutes", { count: Math.ceil(firstWait / 60) })
            : t("access.login.pauseUnderMinute")
        }
      />
    );
  } else if (passwordOff) {
    const first = providers[0];
    alert = (
      <AccessNotice
        tone="danger"
        icon="lock"
        title={t("access.sso.passwordOff")}
        detail={
          first === undefined
            ? t("access.sso.passwordOffNoProvider")
            : t("access.sso.passwordOffDetail", { provider: first.name })
        }
      />
    );
  } else if (reason?.reason === DIRECTORY_UNREACHABLE) {
    alert = (
      <AccessNotice
        tone="danger"
        icon="alert"
        title={t("access.ldap.unreachable", { provider: directory?.name ?? "LDAP" })}
        detail={t("access.ldap.unreachableDetail")}
      />
    );
  } else if (reason?.reason === DIRECTORY_REFUSED) {
    alert = (
      <SsoOutcomeNotice
        t={t}
        outcome={isSsoOutcome(refusedOutcome) ? refusedOutcome : "failed"}
        provider={directory?.name ?? "LDAP"}
        reference={reason.params?.ref}
      />
    );
  } else if (code === "invalid_credentials") {
    alert = (
      <AccessNotice
        tone="danger"
        icon="alert"
        title={t("access.login.wrong")}
        detail={
          maxFailures === null || lockMinutes === null
            ? t("access.login.wrongDetail")
            : t("access.login.wrongDetailCount", { count: maxFailures, minutes: lockMinutes })
        }
      />
    );
  } else if (code === "network") {
    // The server did not answer: what was typed stays, the next attempt is one click away.
    alert = (
      <AccessNotice
        tone="danger"
        icon="alert"
        title={t("access.login.offline")}
        detail={t("access.login.offlineDetail")}
      />
    );
  } else if (
    code !== null &&
    code !== "rate_limited" &&
    fieldFromServer(FIELD_ORDER, signIn.error) === undefined
  ) {
    alert = <AccessNotice tone="danger" icon="alert" title={t(`errors.${code}`)} />;
  } else if (signIn.isIdle && passkey.failure !== null) {
    alert = <PasskeyNotice t={t} failure={passkey.failure} />;
  } else if (signIn.isIdle && ssoArrival !== null && ssoArrival !== "disabled") {
    alert = (
      <SsoOutcomeNotice
        t={t}
        outcome={ssoArrival}
        provider={providerName(providers, search.provider)}
        reference={search.ref}
      />
    );
  }

  // Status notices are mounted empty and filled after the first render, so screen readers
  // announce them; they give way to whatever the next attempt brings.
  const [arrival, setArrival] = useState<"signedOut" | "expired" | null>(null);
  useEffect(() => {
    setArrival(
      search.signedOut === true ? "signedOut" : search.expired === true ? "expired" : null,
    );
  }, [search.signedOut, search.expired]);
  let status = null;
  if (passkeyView !== "idle") {
    // The browser's dialog belongs to the browser; the page only says what is happening.
    status = (
      <AccessNotice
        tone="info"
        icon="shieldCheck"
        title={t(passkeyView === "waiting" ? "access.passkey.waiting" : "access.login.submitting")}
        detail={passkeyView === "waiting" ? t("access.passkey.waitingDetail") : undefined}
      />
    );
  } else if (alert !== null) {
    // At most one message: an error says what the status would have said, and more.
  } else if (waited && !signIn.isPending) {
    status = <AccessNotice tone="info" icon="check" title={t("access.login.ready")} />;
  } else if (signIn.isIdle && arrival === "signedOut") {
    status = <AccessNotice tone="info" icon="check" title={t("access.login.signedOut")} />;
  } else if (signIn.isIdle && arrival === "expired") {
    status = (
      <AccessNotice
        tone="info"
        icon="clock"
        title={t("access.login.expired")}
        detail={t("access.login.expiredDetail")}
      />
    );
  } else if (
    variant === "main" &&
    providersQuery.isError &&
    !providersQuery.isFetching &&
    signIn.isIdle
  ) {
    // The list of providers did not load: say so instead of showing the password form silently.
    status = (
      <AccessNotice
        tone="info"
        icon="info"
        title={t("access.login.providersFailed")}
        detail={t("access.login.providersFailedDetail")}
      />
    );
  }

  if (prompt !== null) {
    const back = () => {
      setPrompt(null);
      setPassword("");
      signIn.reset();
    };
    const props = {
      prompt,
      onSignedIn: (me: Me, to?: string) => void signedIn(me, to),
      onSignOut: () => {
        void logout().finally(back);
      },
      onExpired: () => {
        back();
        setPendingEnded(true);
      },
    };
    return (
      <AccessLayout
        standard={variant === "local"}
        notice={
          notice === "" ? undefined : <LimitedMarkdown text={notice} className="limited-markdown" />
        }
      >
        {prompt.linkPassword === true ? (
          <LinkPasswordStep {...props} onPrompt={setPrompt} />
        ) : prompt.setup ? (
          <SecondFactorSetup {...props} />
        ) : (
          <SecondFactorStep {...props} />
        )}
      </AccessLayout>
    );
  }

  if (pendingEnded && signIn.isIdle && status === null && alert === null) {
    status = <AccessNotice tone="info" icon="clock" title={t("security.signIn.expired")} />;
  }

  const busy = signIn.isPending || passkey.phase !== "idle" || finished !== null;
  const orgLine = <OrgLine organization={organization} serverName={serverName} />;
  if (signIn.isIdle && ssoArrival === "disabled") {
    return (
      <AccessLayout above={orgLine} standard={variant === "local"}>
        <AccessEnd
          icon="lock"
          title={t("access.login.disabledTitle")}
          text={
            organization === ""
              ? t("access.login.disabledText")
              : t("access.login.disabledTextOrganization", { organization })
          }
          action={
            <Button block onClick={() => setSsoArrival(null)}>
              {t("access.login.otherAccount")}
            </Button>
          }
        />
      </AccessLayout>
    );
  }

  let submit = t("access.login.submit");
  if (busy) {
    submit = t("access.login.submitting");
  } else if (waiting && !addressLocked) {
    submit = t("access.retryIn", { time: formatWait(left) });
  }
  // Copper is on one button only: the first provider's, unless the form stands open below; without
  // providers the passkey's, where a passkey alone may sign in (board frame 5).
  // The form counts as the main way only while it stands open; folded, its button does.
  const first = ways?.[0]?.kind;
  const passkeyIsMain = ways === null ? mode === "plain" && passkeyOffered : first === "passkey";
  const submitIsMain =
    ways === null
      ? (mode === "plain" && !passkeyOffered) || mode === "expanded"
      : first === "password";
  const passkeyLabel = ways?.find((way) => way.kind === "passkey")?.label ?? "";
  const passkeyButton = passkeyOffered ? (
    <Button
      key="passkey"
      variant={passkeyIsMain ? "primary" : "secondary"}
      block
      aria-disabled={busy || undefined}
      onClick={() => {
        if (!busy) {
          startPasskey();
        }
      }}
    >
      {finished === "passkey" ? <Icon name="check" play /> : <Icon name="passkey" />}
      {passkeyLabel === "" ? t("access.passkey.button") : passkeyLabel}
    </Button>
  ) : null;
  const returnTo = search.redirect ?? "/";
  const providerButton = (provider: SignInProvider, main: boolean) => {
    const going = leaving?.slug === provider.slug;
    return (
      <LinkButton
        key={provider.slug}
        href={ssoStartUrl(provider.slug, returnTo)}
        variant={main ? "primary" : "secondary"}
        block
        // A long provider name wraps (auth.css): not held to one line.
        data-layout={undefined}
        aria-disabled={leaving === null ? undefined : true}
        onClick={(event) => startSso(event, provider)}
      >
        {going ? <Icon name="refresh" className="icon--busy" /> : null}
        {going
          ? t("access.sso.leaving", { provider: provider.name })
          : provider.label === undefined || provider.label === ""
            ? t("access.sso.button", { provider: provider.name })
            : provider.label}
      </LinkButton>
    );
  };
  const passwordButton = (main: boolean, label: string) => (
    <Button
      key="password"
      block
      variant={main ? "primary" : "secondary"}
      className="access__submit"
      aria-expanded={false}
      onClick={openForm}
    >
      {label === "" ? t("access.sso.withPassword") : label}
    </Button>
  );

  // The open password form stands at its place in the order, with the other ways around it;
  // folded, it is one of the buttons.
  const listedAt = ways?.findIndex((way) => way.kind === "password") ?? -1;
  const formAt = formShown && listedAt >= 0 ? listedAt : Number.POSITIVE_INFINITY;
  const wayButtons = (list: readonly Way[], fromTop: boolean) =>
    list.length === 0 ? null : (
      <div className="access__sso">
        {list.map((way, index) => {
          const main = fromTop && index === 0;
          if (way.kind === "provider") {
            return providerButton(way.provider, main);
          }
          return way.kind === "passkey" ? passkeyButton : passwordButton(main, way.label);
        })}
      </div>
    );

  return (
    <AccessLayout
      above={orgLine}
      standard={variant === "local"}
      announcement={variant === "main" ? branding?.signIn.design.banner : null}
      notice={
        notice === "" ? undefined : <LimitedMarkdown text={notice} className="limited-markdown" />
      }
    >
      <div className="access__head">
        <h1 id={headingId}>
          {t(variant === "local" ? "access.login.localTitle" : "access.login.title")}
        </h1>
        {variant === "local" ? (
          <p className="access__lead">{t("access.login.localLead")}</p>
        ) : welcome === "" ? (
          <p className="access__lead">
            {organization === ""
              ? t("access.login.lead")
              : t("access.login.leadOrganization", { organization })}
          </p>
        ) : (
          <LimitedMarkdown text={welcome} className="access__lead limited-markdown" />
        )}
      </div>
      <AccessNoticePlace />
      <form
        className="access__form"
        noValidate
        aria-labelledby={headingId}
        aria-busy={ready ? undefined : true}
        onSubmit={onSubmit}
        onKeyDown={preventComposingSubmit}
      >
        <div className="access__status" role="status">
          {status}
        </div>
        <AccessAlert>{passkeyView === "idle" ? alert : null}</AccessAlert>
        {passkeyView === "waiting" ? (
          <Button block onClick={passkey.cancel}>
            {t("access.passkey.cancel")}
          </Button>
        ) : null}
        {passkeyView !== "idle" || ways !== null ? null : mode === "plain" ? (
          ready && passkeyButton !== null ? (
            <>
              {passkeyButton}
              <p className="access__or">{t("access.sso.or")}</p>
            </>
          ) : null
        ) : (
          <div className="access__sso">
            {providers.map((provider, index) =>
              providerButton(provider, index === 0 && !submitIsMain),
            )}
            {passkeyButton}
          </div>
        )}
        {passkeyView !== "idle" || ways !== null ? null : mode === "expanded" ||
          (mode === "collapsed" && formShown) ? (
          <p className="access__or">{t("access.sso.orPassword")}</p>
        ) : mode === "collapsed" ? (
          <>
            <p className="access__or">{t("access.sso.or")}</p>
            {passwordButton(false, "")}
          </>
        ) : null}
        {passkeyView !== "idle" || ways === null ? null : wayButtons(ways.slice(0, formAt), true)}
        {passkeyView !== "idle" || ways === null || !formShown || formAt === 0 ? null : (
          <p className="access__or">{t("access.sso.orPassword")}</p>
        )}
        {ready && formShown && passkeyView === "idle" ? (
          <>
            <TextField
              ref={refs.email}
              label={t(directory === undefined ? "access.login.email" : "access.ldap.login")}
              type={directory === undefined ? "email" : "text"}
              name="email"
              // Saved passkeys are offered here too, where the browser can (conditional mediation).
              autoComplete={passkey.suggests ? "username webauthn" : "username"}
              inputMode={directory === undefined ? "email" : "text"}
              autoCapitalize="none"
              spellCheck={false}
              placeholder={directory === undefined ? t("access.login.emailPlaceholder") : undefined}
              hint={
                directory !== undefined
                  ? t("access.ldap.loginHint", { provider: directory.name })
                  : passkey.suggests
                    ? t("access.passkey.hint")
                    : undefined
              }
              required
              readOnly={busy}
              value={email}
              onValueChange={(value) => {
                // Another address is not under this one's lock: it may be tried at once.
                if (addressLocked) {
                  setUntil(null);
                  signIn.reset();
                }
                edit("email", setEmail)(value);
              }}
              error={fieldError("email")}
            />
            <PasswordField
              ref={refs.password}
              label={t("access.login.password")}
              name="password"
              autoComplete="current-password"
              readOnly={busy}
              value={password}
              onValueChange={edit("password", setPassword)}
              error={fieldError("password")}
              aside={
                // A link by mail, or, without mail on the server, who can help (ResetPasswordPage).
                <Link to="/reset-password" className={buttonClass({ variant: "link-muted" })}>
                  {t("access.login.forgot")}
                </Link>
              }
            />
            {/* A shared or borrowed computer: the browser does not become a known device of the
                account (`forgetBrowser`). Nothing binding is ticked in advance. */}
            <Checkbox
              label={t("access.login.sharedComputer")}
              description={t("access.login.sharedComputerNote")}
              name="forgetBrowser"
              checked={shared}
              disabled={busy}
              onChange={(event) => setShared(event.currentTarget.checked)}
            />
            <Button
              type="submit"
              // Waiting out a rate limit is quiet (auth.css): no fill and no frame of its own.
              variant={waiting ? "ghost" : submitIsMain ? "primary" : "secondary"}
              block
              className={waiting ? "access__submit access__submit--waiting" : "access__submit"}
              aria-disabled={busy || waiting}
            >
              {finished === "password" ? (
                <Icon name="check" play />
              ) : busy ? (
                <Icon name="refresh" className="icon--busy" />
              ) : null}
              {waiting && !addressLocked ? <span className="access__wait">{submit}</span> : submit}
            </Button>
          </>
        ) : null}
        {passkeyView !== "idle" || ways === null || formAt >= ways.length - 1 ? null : (
          <>
            <p className="access__or">{t("access.sso.or")}</p>
            {wayButtons(ways.slice(formAt + 1), false)}
          </>
        )}
      </form>
      {signUp.data?.available === true ? (
        // Registration is on (docs/api/mail.md): the way to an account of one's own.
        <p className="access__below">
          {t("access.login.noAccountYet")}{" "}
          <Link to="/register" className="access__link">
            {t("access.signup.title")}
          </Link>
        </p>
      ) : (
        <p className="access__below">{t("access.login.noAccount")}</p>
      )}
    </AccessLayout>
  );
}

/** How long the check of a sign-in draws itself: `--duration-icon-draw`, 0 for reduced motion. */
function drawMs(): number {
  const value = getComputedStyle(document.documentElement)
    .getPropertyValue("--duration-icon-draw")
    .trim();
  const ms = value.endsWith("ms") ? Number.parseFloat(value) : Number.parseFloat(value) * 1000;
  return Number.isFinite(ms) && ms > 0 ? ms : 0;
}

function pause(ms: number): Promise<void> {
  return ms === 0 ? Promise.resolve() : new Promise((done) => window.setTimeout(done, ms));
}

/** "MS" for "Müller & Söhne Analytics": the first letters of the first two words. */
export function initials(name: string): string {
  return name
    .split(/[\s&+-]+/u)
    .filter((word) => /\p{L}|\p{N}/u.test(word))
    .slice(0, 2)
    .map((word) => [...word][0] ?? "")
    .join("")
    .toLocaleUpperCase();
}

/**
 * The organization and the server above the form, once an admin named them (Access board, frame
 * 1A): a tile with the initials, the name and, quieter, the server's name.
 */
function OrgLine({ organization, serverName }: { organization: string; serverName: string }) {
  if (organization === "" && serverName === "") {
    return null;
  }
  return (
    <p className="access__org">
      {organization === "" ? null : (
        <>
          <span className="access__org-tile" aria-hidden="true">
            {initials(organization)}
          </span>
          <b className="truncate" title={organization}>
            {organization}
          </b>
        </>
      )}
      {organization === "" || serverName === "" ? null : <span aria-hidden="true">·</span>}
      {serverName === "" ? null : (
        <span className="access__org-server truncate" title={serverName}>
          {serverName}
        </span>
      )}
    </p>
  );
}

/**
 * Why a passkey did not sign in (board frame 5): cancelled or unavailable is no error and says so
 * quietly; a passkey the server refused names no reason, as with a wrong password.
 */
function PasskeyNotice({ t, failure }: { t: Translate; failure: PasskeyFailure }) {
  if (failure === "cancelled") {
    return (
      <AccessNotice
        tone="info"
        icon="info"
        title={t("access.passkey.failed")}
        detail={t("access.passkey.failedDetail")}
      />
    );
  }
  if (failure === "refused") {
    return (
      <AccessNotice
        tone="danger"
        icon="alert"
        title={t("access.passkey.refused")}
        detail={t("access.passkey.refusedDetail")}
      />
    );
  }
  if (failure === "busy") {
    // Calm: nothing is broken, and the password goes on.
    return (
      <AccessNotice
        tone="info"
        icon="clock"
        title={t("access.passkey.busy")}
        detail={t("access.passkey.busyDetail")}
      />
    );
  }
  const code = errorCode(failure.error);
  if (code === "network") {
    return (
      <AccessNotice
        tone="danger"
        icon="alert"
        title={t("access.login.offline")}
        detail={t("access.login.offlineDetail")}
      />
    );
  }
  return <AccessNotice tone="danger" icon="alert" title={t(`errors.${code}`)} />;
}

/** The provider's name for the notices, its slug when the page does not know it (any more). */
function providerName(providers: readonly SignInProvider[], slug: string | undefined): string {
  if (slug === undefined) {
    return "SSO";
  }
  return providers.find((provider) => provider.slug === slug)?.name ?? slug;
}

/**
 * Why a sign-in through a provider did not end in a session (board frame 1C). The texts never
 * name details of the configuration; the error id leads admins to the audit entry with the cause.
 */
function SsoOutcomeNotice({
  t,
  outcome,
  provider,
  reference,
}: {
  t: Translate;
  outcome: SsoOutcome;
  provider: string;
  reference: string | undefined;
}) {
  return (
    <AccessNotice
      tone="danger"
      icon={outcome === "disabled" || outcome === "unmapped" ? "lock" : "alert"}
      title={t(`access.sso.outcome.${outcome}.title`, { provider })}
      detail={
        reference === undefined
          ? t(`access.sso.outcome.${outcome}.detail`, { provider })
          : `${t(`access.sso.outcome.${outcome}.detail`, { provider })} ${t("access.sso.ref", { ref: reference })}`
      }
    />
  );
}
