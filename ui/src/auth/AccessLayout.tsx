import { Link } from "@tanstack/react-router";
import {
  createContext,
  type ReactNode,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { designOf, SIGN_IN_PICTURE_KEY, useBranding, useBrandingSync } from "../appearance/api";
import { BrandMark } from "../appearance/BrandMark";
import { DEFAULT_PRODUCT_NAME, useBrand } from "../appearance/brand";
import { LegalLinks } from "../appearance/LegalLinks";
import { LimitedMarkdown } from "../appearance/LimitedMarkdown";
import type {
  Announcement,
  LogoPosition,
  SignInDesign,
  SignInPicture,
} from "../appearance/signInDesign";
import { SignInPreviewContext } from "../appearance/signInPreview";
import { buttonClass } from "../components/Button";
import { Icon } from "../components/Icon";
import { Notice } from "../components/Notice";
import { SkipLink } from "../components/SkipLink";
import { ToolbarMenu, type ToolbarMenuEntry } from "../components/ToolbarMenu";
import { LANGUAGES, setLanguage, useI18n } from "../i18n/i18n";
import { withBase } from "../lib/basePath";
import { recordChoice } from "../lib/localChoice";
import { readPreference } from "../lib/storage";
import { setTheme, showSignInScheme, THEMES, type Theme, useTheme } from "../theme/theme";
import "../appearance/appearance.css";
import "./auth.css";
import { Backdrop } from "./Backdrop";

/** Every page before the app has the one column; only help reads better wider. */
export type AccessWidth = "narrow" | "done";

/** The guide page the Help link opens; the help pages ship with Kalzit (see help/HelpPage). */
export const HELP_PAGE = "getting-started";

/**
 * The row above the heading of the layout around: undefined outside a layout, null until the row
 * is in the page.
 */
const AboveSlot = createContext<HTMLElement | null | undefined>(undefined);

/**
 * Puts its children into the row above the heading, for a page part deeper inside the layout
 * (the steps of the second factor's setup); the page itself passes `above` to the layout.
 */
export function AccessAbove({ children }: { children: ReactNode }) {
  const slot = useContext(AboveSlot);
  if (slot === undefined) {
    return children;
  }
  return slot === null ? null : createPortal(children, slot);
}

/** The admin's notice where it stands in the column; null where the panel shows it or none is set. */
const ColumnNotice = createContext<ReactNode>(null);

/**
 * The place of the admin's notice in a page's column, between the heading and the ways to sign
 * in. It is empty in the split layout, whose panel shows the notice.
 */
export function AccessNoticePlace() {
  return useContext(ColumnNotice);
}

/** Where the mark stands: in the bar above the page, at the head of the column or in the panel. */
type BrandPlace = "bar" | "corner" | "column" | "panel";

function brandPlace(
  layout: SignInDesign["layout"],
  position: LogoPosition,
  photo: boolean,
): BrandPlace {
  if (layout === "split") {
    // The bar of the split layout begins where the form does, so its mark stands above the form.
    // Next to an own picture the form stands in the middle of the height, and the mark with it.
    return position !== "form" ? position : photo ? "column" : "bar";
  }
  if (position === "corner" || (position === "panel" && layout === "full")) {
    return "corner";
  }
  return "column";
}

/**
 * The frame of the pages before the app shell: sign in, setup, the pages behind mailed links,
 * errors and help (board Auth.dc.html, frame 2). A slim top bar with the mark, language, theme and
 * help; on wide screens the page in a column on the left and a panel on the right, which reaches
 * the window's right edge at every width, with the picture (Backdrop) and what the page has to
 * say: the admin's notice where one is set, otherwise one line about the product, unless the
 * server turned it off or carries its own name or logo (`signIn.productLine`); then the panel is
 * the picture alone, and a plain surface where the server turned the picture off
 * (`signIn.backdrop`). Narrow screens and help keep one centred column without a picture, the
 * notice above the page.
 *
 * That is the standard page. An admin may arrange it (docs/api/sign-in-page.md, board SignIn09):
 * the form left or right of the panel, on a card over a picture that fills the page, or without a
 * panel; a picture of their own with a focus point, dimmed; the size and place of the mark; the
 * links of the footer. Setup, the emergency sign-in and errors are always the standard page
 * (`standard`). The layout follows the width of its frame, not of the window, so the preview in
 * the settings is the same page.
 *
 * Every page in it has one anatomy, top to bottom: the context (`above`: organization and server,
 * the account in the second step, the steps of setup) in a row of its own, so the heading starts
 * at the same height everywhere; the heading in one size with at most one sentence; at most one
 * message; the content, standing on the page without a card; one main action; the side paths as
 * text with a link. The column is 400 px wide on every page, help excepted.
 *
 * In the source the page comes before the panel and before language, theme and help, so the
 * keyboard reaches the form first; a skip link at the very start leads there too. Language and
 * theme chosen here become the preference of the account that signs in next, where it has none.
 */
export function AccessLayout({
  context,
  width = "narrow",
  helpInNewTab = false,
  above,
  notice,
  announcement,
  standard = false,
  children,
}: {
  /** A word next to the mark, such as "Setup". */
  context?: string | undefined;
  width?: AccessWidth;
  /** Opens help in a new tab, so a half-filled form stays (setup). */
  helpInNewTab?: boolean;
  /** What stands above the heading: the organization and server, or the steps of setup. */
  above?: ReactNode;
  /** The admin's notice for everyone who signs in; it takes the panel's place of the product line. */
  notice?: ReactNode;
  /** The admin's announcement above the whole page; the sign-in page alone has it. */
  announcement?: Announcement | null | undefined;
  /** Always the standard look, whatever an admin arranged: setup, `/anmelden/lokal`, errors. */
  standard?: boolean;
  children: ReactNode;
}) {
  const { t, language } = useI18n();
  // Product name, logo and default theme from the server's appearance settings.
  const branding = useBrandingSync(standard);
  const brand = useBrand();
  const preview = useContext(SignInPreviewContext);
  const own = useTheme();
  const theme = preview?.scheme ?? own;
  // A narrow preview in a wide window: its controls are icons, as on the phone it stands for.
  const words = preview?.narrow !== true;
  const noticed = notice !== undefined && notice !== null;
  const noticeCard = (
    <div className="access__notice" role="note">
      <Icon name="info" />
      {notice}
    </div>
  );
  const [aboveSlot, setAboveSlot] = useState<HTMLElement | null>(null);
  const main = useRef<HTMLElement>(null);
  const design = designOf(branding, standard);
  // Help reads better in one wide column, whatever the layout.
  const layout = width === "done" ? "none" : design.layout;
  const side = width === "done" ? "center" : design.formSide;
  const photo = layout === "none" ? null : design.picture;
  // Kalzit's line about itself does not stand next to a picture of the organization's own.
  const productLine =
    layout === "split" && photo === null && !noticed && branding?.signIn.productLine === true;
  const drawn = usePicture(
    branding === undefined ? undefined : photo === null && branding.signIn.backdrop,
  );
  // A server with its own name or logo keeps the picture, fainter (frame 3B).
  const ownBrand = brand.productName !== DEFAULT_PRODUCT_NAME || brand.logoUrl !== null;
  // With nothing to say the panel is decoration, not a landmark. One element either way, so the
  // backdrop is not built anew once the server's answer says which it is.
  // The role and its name come together: a name without a role says nothing.
  const landmark =
    layout !== "split"
      ? {}
      : noticed
        ? { role: "complementary", "aria-label": t("access.panel.noticeLabel") }
        : productLine
          ? {
              role: "complementary",
              "aria-label": t("access.panel.aboutLabel", { product: brand.productName }),
            }
          : {};

  const languages: ToolbarMenuEntry[] = LANGUAGES.map((option) => ({
    kind: "radio",
    key: option,
    label: t(`language.${option}`),
    checked: option === language,
    onSelect: () => {
      setLanguage(option);
      recordChoice({ language: option });
    },
  }));
  // The mode only; the light and dark variants are chosen only in the account settings, and here
  // the server's default variants apply (board Themes, frame 7). Chosen here, the mode holds for
  // this browser and becomes the account's choice on signing in.
  // Where an admin has these pages always light or always dark, only high contrast is left to choose.
  const { scheme } = design;
  const modes: readonly Theme[] = scheme === "visitor" ? THEMES : [scheme, "contrast"];
  const themes: ToolbarMenuEntry[] = [
    { kind: "heading", key: "mode-heading", label: t("theme.mode") },
    ...modes.map(
      (option): ToolbarMenuEntry => ({
        kind: "radio",
        key: option,
        label: t(`theme.${option}`),
        checked: option === theme,
        onSelect: () => {
          if (option === scheme) {
            // Back from high contrast to the page's own scheme; the app follows the system.
            setTheme("system");
            recordChoice({ theme: "system" });
            showSignInScheme(scheme, false);
          } else {
            setTheme(option);
            recordChoice({ theme: option });
          }
        },
      }),
    ),
  ];

  const place = width === "done" ? "bar" : brandPlace(layout, design.logoPosition, photo !== null);
  const mark = (at: BrandPlace) => {
    // Over a picture or the drawing the link itself is the logo's one surface, without a tile.
    const over = at === "panel" || (at === "corner" && layout === "full");
    return (
      <Link
        to="/"
        className={`access__brand access__brand--${at} access__brand--${design.logoSize}${over ? " access__brand--over" : ""}`}
      >
        <span className={over ? "access__mark" : "access__mark brand-tile"}>
          <BrandMark size={design.logoSize === "small" ? undefined : "xl"} />
        </span>
        <span className="access__product">{brand.productName}</span>
        {context === undefined ? null : <span className="access__context">{context}</span>}
      </Link>
    );
  };
  const classes = ["access"];
  if (width !== "done") {
    classes.push(`access--${layout}`, `access--${side}`);
  }
  if (photo !== null) {
    classes.push("access--photo");
  }

  const page = (
    <div className={classes.join(" ")}>
      <header className="access__top">
        {/* The panel's mark is there only while the panel is: narrow pages have it in the bar. */}
        {place === "column" ? null : mark(place === "panel" ? "bar" : place)}
      </header>
      <main ref={main} tabIndex={-1} className={`access__column access__column--${width}`}>
        {place === "column" ? mark("column") : null}
        <div className="access__above" ref={setAboveSlot}>
          {above}
        </div>
        <div className="access__flow">
          <AboveSlot value={aboveSlot}>
            <ColumnNotice value={noticed && layout !== "split" ? noticeCard : null}>
              {children}
            </ColumnNotice>
          </AboveSlot>
        </div>
      </main>
      {layout === "none" ? null : (
        <div className="access__panel" {...landmark}>
          {photo !== null ? (
            <Photo picture={photo} />
          ) : drawn ? (
            <Backdrop quiet={ownBrand} />
          ) : null}
          {place === "panel" ? mark("panel") : null}
          {layout !== "split" ? null : noticed ? (
            <div className="access__panel-body">{noticeCard}</div>
          ) : productLine ? (
            <div className="access__panel-body">
              <div className="access__say">
                <p className="access__say-title">{t("access.panel.title")}</p>
                <p className="access__say-text">{t("access.panel.text")}</p>
              </div>
            </div>
          ) : null}
        </div>
      )}
      {/* After the page in the source, so the keyboard reaches the form first; on screen in the
          corner of the top bar. */}
      <div className="access__tools">
        <ToolbarMenu
          label={t("access.top.language", { language: t(`language.${language}`) })}
          icon="globe"
          text={words ? t(`language.${language}`) : undefined}
          entries={languages}
          className="access__tool"
        />
        <ToolbarMenu
          label={t("access.top.theme", { theme: t(`theme.${theme}`) })}
          icon="screen"
          text={words ? t(`theme.${theme}`) : undefined}
          entries={themes}
          className="access__tool"
        />
        <Link
          to="/help/$page"
          params={{ page: HELP_PAGE }}
          className={buttonClass({ variant: "ghost", className: "icon-button access__tool" })}
          aria-label={t("access.top.help")}
          {...(helpInNewTab ? { target: "_blank", rel: "noopener" } : {})}
        >
          <Icon name="help" />
          {words ? <span className="icon-button__text">{t("access.top.help")}</span> : null}
        </Link>
      </div>
      <div className="access__fine">
        <LegalLinks links={design.links} />
        <p>{t("access.fineprint")}</p>
      </div>
    </div>
  );

  return (
    <div className="access-frame">
      <SkipLink target={main}>{t("access.top.skip")}</SkipLink>
      {announcement === undefined || announcement === null ? null : (
        <section className="access__banner" aria-label={t("access.banner.label")}>
          <Notice
            tone={announcement.kind === "warning" ? "warning" : "info"}
            className="access__strip"
          >
            <LimitedMarkdown text={announcement.text} className="limited-markdown" />
          </Notice>
        </section>
      )}
      {page}
    </div>
  );
}

/**
 * An admin's own picture (`signin-page` settings): it fills its place, cropped around the focus
 * point and never stretched, under a veil in the page's surface color that dims it in dark themes
 * and lightens it in light ones. The page never waits for it, and nothing fades in; one that does
 * not load leaves the plain surface. Not shown in high contrast and forced colors.
 */
function Photo({ picture }: { picture: SignInPicture }) {
  const [failed, setFailed] = useState<string | null>(null);
  const place = useRef<HTMLDivElement>(null);
  const { x, y, dim } = picture;
  // Through the CSSOM, which the CSP allows, before the first paint.
  useLayoutEffect(() => {
    const style = place.current?.style;
    style?.setProperty("--access-photo-x", `${x}%`);
    style?.setProperty("--access-photo-y", `${y}%`);
    style?.setProperty("--access-photo-veil", `${dim}%`);
    // A small screen shows little of the picture around the card: at least this calm.
    style?.setProperty("--access-photo-veil-small", `${Math.max(dim, 30)}%`);
  }, [x, y, dim]);
  if (failed === picture.url) {
    return null;
  }
  return (
    <div ref={place} className="access-photo" aria-hidden="true">
      {/* Lazy: a phone, whose split page has no picture, does not load it. */}
      <img
        className="access-photo__img"
        src={withBase(picture.url)}
        alt=""
        loading="lazy"
        decoding="async"
        onError={() => setFailed(picture.url)}
      />
    </div>
  );
}

/**
 * Whether the panel shows its picture. The server says so with its brand (`signIn.backdrop`);
 * until that answer is there the browser's note of the last answer decides, so the picture
 * neither flashes on a server that turned it off nor comes late on every visit. Without a note
 * the panel waits for the answer, and shows the picture when the server gives none (the error
 * page while the server is down).
 */
function usePicture(answer: boolean | undefined): boolean {
  const failed = useBranding().isError;
  if (answer !== undefined) {
    return answer;
  }
  const noted = readPreference(SIGN_IN_PICTURE_KEY);
  return noted === null ? failed : noted === "on";
}

/**
 * The error region of a form. It stays mounted while the form is shown, because screen readers
 * only announce changes inside a region that already existed.
 */
export function AccessAlert({ children }: { children: ReactNode }) {
  return (
    <div className="access__alert" role="alert" aria-atomic="true">
      {children}
    </div>
  );
}

/**
 * A message of a page: a surface with an icon and text, in the error tint for errors and neutral
 * for everything else, never a frame or a bar. It says what is, then what can be done next.
 */
export function AccessNotice({
  tone,
  icon,
  title,
  detail,
}: {
  tone: "danger" | "info";
  icon: "alert" | "clock" | "check" | "lock" | "link" | "members" | "shieldCheck" | "info";
  title: ReactNode;
  detail?: ReactNode;
}) {
  return (
    <div className={`access-notice access-notice--${tone}`}>
      <Icon name={icon} />
      <div>
        <p>{title}</p>
        {detail === undefined || detail === null ? null : (
          <p className="access-notice__detail">{detail}</p>
        )}
      </div>
    </div>
  );
}

/**
 * An end state as a page of its own (board frame 2, "Endzustände sind Seiten"): an icon on a
 * faceted tile, the heading in the size of every other page, one sentence, one action and, where
 * there is one, a side path. A link that no longer works, an inbox to check, a saved password.
 */
export function AccessEnd({
  tone = "info",
  icon,
  title,
  text,
  action,
  aside,
  status = false,
}: {
  /** "danger" tints the tile for a real error; waiting, done and used links stay neutral. */
  tone?: "danger" | "info";
  icon: "alert" | "check" | "clock" | "link" | "lock" | "members" | "info";
  title: ReactNode;
  text?: ReactNode;
  /** The one action; several only where they weigh the same ("Cancel" next to "Sign out"). */
  action?: ReactNode;
  /** A side path below the action, as text with a link. */
  aside?: ReactNode;
  /**
   * Announced when it appears (after saving or sending), not only shown. Only the heading and
   * the sentence are the live region: the actions below may tick ("Next try in 52 s"), and a
   * status around them would announce every second.
   */
  status?: boolean;
}) {
  return (
    <div className="access-end">
      <span className={`access-end__tile access-end__tile--${tone}`} aria-hidden="true">
        <Icon name={icon} />
      </span>
      <div className="access__head" role={status ? "status" : undefined}>
        <h1>{title}</h1>
        {text === undefined || text === null || text === "" ? null : (
          <p className="access__lead">{text}</p>
        )}
      </div>
      {action === undefined ? null : <div className="access-end__actions">{action}</div>}
      {aside === undefined || aside === null ? null : <p className="access__below">{aside}</p>}
    </div>
  );
}

/**
 * The steps of a flow (setup, setting up a second factor) in the row above the heading: a rhombus
 * per step, then "Step 2 of 4 · Your account". The marks are the list screen readers read, with
 * the current step as `aria-current="step"`; the line says the same to the eye.
 */
export function AccessSteps({
  names,
  current,
  label,
}: {
  names: readonly string[];
  /** The current step, counted from 1. */
  current: number;
  /** "Step 2 of 4": the list's name. */
  label: string;
}) {
  const { t } = useI18n();
  return (
    <div className="setup-steps">
      <ol className="setup-steps__list" aria-label={label}>
        {names.map((name, index) => {
          const number = index + 1;
          const state = number < current ? "done" : number === current ? "current" : "open";
          return (
            <li
              key={name}
              className={`setup-steps__item setup-steps__item--${state}`}
              aria-current={state === "current" ? "step" : undefined}
            >
              <span className="setup-steps__mark" aria-hidden="true" />
              <span className="visually-hidden">
                {name}
                {state === "done" ? t("access.setup.stepDone") : null}
              </span>
            </li>
          );
        })}
      </ol>
      <p className="setup-steps__compact" aria-hidden="true">
        {label} · <b>{names[current - 1]}</b>
      </p>
    </div>
  );
}
