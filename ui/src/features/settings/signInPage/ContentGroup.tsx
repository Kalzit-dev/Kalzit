import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useId, useState } from "react";
import { Button, LinkButton } from "../../../components/Button";
import { ConfirmDialog, FormDialog } from "../../../components/Dialog";
import { Field, Input } from "../../../components/Field";
import { Hint } from "../../../components/Hint";
import { IconButton } from "../../../components/IconButton";
import { List, Row } from "../../../components/List";
import { Notice } from "../../../components/Notice";
import { SegmentedControl } from "../../../components/SegmentedControl";
import { Select } from "../../../components/Select";
import { SettingCard, SettingRow } from "../../../components/SettingRow";
import { Switch } from "../../../components/Switch";
import { TextField } from "../../../components/TextField";
import { type Language, type Translate, useI18n } from "../../../i18n/i18n";
import { withBase } from "../../../lib/basePath";
import { formatDateTime } from "../../../lib/regionalFormat";
import { isRecord } from "../../../api/client";
import type { Setting } from "../../admin/api";
import { useNotice } from "../../admin/components/Notice";
import { LoadState } from "../../admin/components/Section";
import { resolveTime, toLocalInput } from "../../dashboards/timeRange";
import { lockHint, RegistrySettingRow } from "../rows";
import {
  deletePage,
  isGone,
  listPages,
  MAX_PAGES,
  type OwnTextPage,
  savePage,
  signInPageKeys,
  type Texts,
  textsFrom,
} from "./api";
import { LanguageFields, SavedLanguageFields } from "./LanguageFields";
import {
  FIXED_LINKS,
  type FixedLink,
  type Links,
  linksFrom,
  MAX_OWN_LINKS,
  type OwnLink,
  pageOfTarget,
  targetOfPage,
  targetReads,
} from "./links";
import { type PageContext, PageRow, pageError } from "./page";
import { otherLanguage, TEXT_ROWS, type TextRow, textEdits, textsOf } from "./texts";

const LINKS_KEY = "signin.links";
const BANNER_KEY = "signin.banner";
export const PAGES_ROW = "signin.pages";

/** The server's language for visitors whose language has no text. */
export function standardLanguage(page: PageContext): Language {
  return page.byKey.get("appearance.default_language")?.value === "en" ? "en" : "de";
}

/** A text in the reader's language, else the other one. */
export const readable = (texts: Texts, language: Language) =>
  texts[language].trim() === "" ? texts[otherLanguage(language)] : texts[language];

/** "Inhalt und Links": footer, own pages, texts per language and the announcement. */
export function ContentGroup({ page }: { page: PageContext }) {
  const { t } = useI18n();
  const pages = useQuery({ queryKey: signInPageKeys.pages, queryFn: listPages });
  const product = page.byKey.get("signin.product_line");
  if (pages.data === undefined) {
    return <LoadState error={pages.error} onRetry={() => void pages.refetch()} />;
  }
  return (
    <>
      <SettingCard>
        <LinksRow page={page} pages={pages.data} />
        <PagesRow page={page} pages={pages.data} />
      </SettingCard>
      <SettingCard title={t("settings.signInPage.texts.title")}>
        <BannerRow page={page} />
        {TEXT_ROWS.map((row) => (
          <TextRowView key={row.key} page={page} row={row} />
        ))}
        {product === undefined ? null : (
          <RegistrySettingRow
            setting={product}
            rowId={product.key}
            changes={page.changes}
            canWrite
            inheritable={false}
            found={page.found === product.key}
          />
        )}
      </SettingCard>
    </>
  );
}

// The footer

type Editing = { kind: FixedLink } | { kind: "own"; index: number };

function LinksRow({ page, pages }: { page: PageContext; pages: readonly OwnTextPage[] }) {
  const { t, language } = useI18n();
  const [editing, setEditing] = useState<Editing | null>(null);
  const setting = page.byKey.get(LINKS_KEY);
  if (setting === undefined) {
    return null;
  }
  const locked = lockHint(t, setting) !== undefined;
  const links = linksFrom(setting.value);
  const save = (next: Links) => page.save(LINKS_KEY, [{ setting, value: next }]);
  const missing =
    !locked &&
    !links.hintHidden &&
    standardLanguage(page) === "de" &&
    !(links.imprint.shown && links.imprint.target !== "");
  const row = (name: string, link: OwnLink | Links[FixedLink], at: Editing) => (
    <Row
      key={at.kind === "own" ? `own-${at.index}` : at.kind}
      title={name}
      meta={targetText(t, language, link.target, pages)}
      actions={
        <>
          <IconButton
            icon="edit"
            label={t("settings.signInPage.links.edit", { name })}
            disabled={locked}
            onClick={() => setEditing(at)}
          />
          {at.kind === "own" ? (
            <IconButton
              icon="trash"
              label={t("settings.signInPage.links.remove", { name })}
              disabled={locked}
              onClick={() =>
                void save({ ...links, own: links.own.filter((_, i) => i !== at.index) })
              }
            />
          ) : null}
          <Switch
            checked={link.shown && link.target !== ""}
            aria-label={t("settings.signInPage.links.show", { name })}
            disabled={locked || link.target === ""}
            onChange={(event) => {
              const next = { ...link, shown: event.currentTarget.checked };
              void save(withLink(links, at, next));
            }}
          />
        </>
      }
    />
  );
  return (
    <PageRow page={page} name={LINKS_KEY} layout="stacked" shown={() => t("settings.notSet")}>
      {() => () => (
        <div className="signin-page__stack">
          <List label={t("settings.signInPage.links.list")}>
            {FIXED_LINKS.map((kind) => row(t(`access.legal.${kind}`), links[kind], { kind }))}
            {links.own.map((own, index) =>
              row(readable(own.label, language), own, { kind: "own", index }),
            )}
          </List>
          {links.own.length < MAX_OWN_LINKS && !locked ? (
            <div className="signin-page__actions">
              <Button
                icon="plus"
                onClick={() => setEditing({ kind: "own", index: links.own.length })}
              >
                {t("settings.signInPage.links.add")}
              </Button>
            </div>
          ) : null}
          {missing ? (
            <Notice
              actions={
                <Button variant="link" onClick={() => void save({ ...links, hintHidden: true })}>
                  {t("settings.signInPage.links.hintHide")}
                </Button>
              }
            >
              <b>{t("settings.signInPage.links.hintTitle")}</b>{" "}
              {t("settings.signInPage.links.hintText")}
            </Notice>
          ) : null}
          {editing === null ? null : (
            <LinkDialog
              kind={editing.kind}
              link={
                editing.kind === "own"
                  ? (links.own[editing.index] ?? { target: "", shown: true, label: NO_TEXTS })
                  : { ...links[editing.kind], label: NO_TEXTS }
              }
              pages={pages}
              problem={page.problem?.row === LINKS_KEY ? page.problem.message : undefined}
              onClose={() => setEditing(null)}
              onSave={async (next) => {
                if (await save(withLink(links, editing, next))) {
                  setEditing(null);
                }
              }}
            />
          )}
        </div>
      )}
    </PageRow>
  );
}

const NO_TEXTS: Texts = { de: "", en: "" };

function withLink(links: Links, at: Editing, next: Links[FixedLink] & { label?: Texts }): Links {
  if (at.kind !== "own") {
    return { ...links, [at.kind]: { target: next.target, shown: next.shown } };
  }
  const own = [...links.own];
  own[at.index] = { target: next.target, shown: next.shown, label: next.label ?? NO_TEXTS };
  return { ...links, own };
}

function targetText(
  t: Translate,
  language: Language,
  target: string,
  pages: readonly OwnTextPage[],
): string {
  const slug = pageOfTarget(target);
  if (slug === null) {
    return target === "" ? t("settings.signInPage.links.noTarget") : target;
  }
  const own = pages.find((candidate) => candidate.slug === slug);
  return own === undefined
    ? t("settings.signInPage.links.pageGone", { slug })
    : t("settings.signInPage.links.page", { title: readable(own.title, language) });
}

const ADDRESS = "";

function LinkDialog({
  kind,
  link,
  pages,
  problem,
  onSave,
  onClose,
}: {
  kind: Editing["kind"];
  link: OwnLink;
  pages: readonly OwnTextPage[];
  problem: string | undefined;
  onSave: (link: OwnLink) => Promise<void>;
  onClose: () => void;
}) {
  const { t, language } = useI18n();
  const [label, setLabel] = useState(link.label);
  const known = pageOfTarget(link.target);
  const [slug, setSlug] = useState(
    pages.some((candidate) => candidate.slug === known) && known !== null ? known : ADDRESS,
  );
  const [address, setAddress] = useState(slug === ADDRESS ? link.target : "");
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const typed = address.trim();
  const badAddress = slug === ADDRESS && typed !== "" && !targetReads(typed);
  const noAddress = slug === ADDRESS && typed === "" && kind === "own";
  const noLabel = kind === "own" && readable(label, language).trim() === "";
  return (
    <FormDialog
      title={
        kind === "own"
          ? t("settings.signInPage.links.ownTitle")
          : t("settings.signInPage.links.edit", { name: t(`access.legal.${kind}`) })
      }
      submitLabel={t("settings.signInPage.save")}
      busy={busy}
      error={tried ? problem : undefined}
      onClose={onClose}
      onSubmit={() => {
        setTried(true);
        if (badAddress || noAddress || noLabel) {
          return;
        }
        const target = slug === ADDRESS ? typed : targetOfPage(slug);
        setBusy(true);
        void onSave({ label, target, shown: target !== "" }).finally(() => setBusy(false));
      }}
    >
      {kind === "own" ? (
        <LanguageFields
          label={t("settings.signInPage.links.label")}
          value={label}
          onChange={setLabel}
          max={60}
          error={tried && noLabel ? t("settings.signInPage.links.labelMissing") : undefined}
        />
      ) : null}
      {pages.length === 0 ? null : (
        <Field label={t("settings.signInPage.links.target")}>
          <Select value={slug} onChange={setSlug}>
            <option value={ADDRESS}>{t("settings.signInPage.links.address")}</option>
            {pages.map((own) => (
              <option key={own.slug} value={own.slug}>
                {t("settings.signInPage.links.page", { title: readable(own.title, language) })}
              </option>
            ))}
          </Select>
        </Field>
      )}
      {slug === ADDRESS ? (
        <TextField
          label={t("settings.signInPage.links.address")}
          value={address}
          onValueChange={setAddress}
          hint={t("settings.signInPage.links.addressHint")}
          error={
            tried && (badAddress || noAddress)
              ? t("settings.signInPage.links.addressWrong")
              : undefined
          }
          autoCapitalize="none"
          spellCheck={false}
        />
      ) : null}
    </FormDialog>
  );
}

// The own text pages

function PagesRow({ page, pages }: { page: PageContext; pages: readonly OwnTextPage[] }) {
  const { t, language } = useI18n();
  const queryClient = useQueryClient();
  const notice = useNotice();
  const [editing, setEditing] = useState<OwnTextPage | "new" | null>(null);
  const [deleting, setDeleting] = useState<OwnTextPage | null>(null);
  const [error, setError] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: signInPageKeys.pages }),
      queryClient.invalidateQueries({ queryKey: ["branding"] }),
    ]);

  async function remove(own: OwnTextPage) {
    setBusy(true);
    try {
      await deletePage(own.slug);
    } catch (failure) {
      if (!isGone(failure)) {
        setError(pageError(t, failure));
        return;
      }
    } finally {
      setBusy(false);
    }
    setDeleting(null);
    await refresh();
    notice.show({
      message: t("settings.signInPage.pages.deleted", { title: readable(own.title, language) }),
    });
  }

  return (
    <SettingRow
      id={PAGES_ROW}
      label={t("settings.signInPage.pages.label")}
      help={t("settings.signInPage.pages.help")}
      found={page.found === PAGES_ROW}
      layout="stacked"
    >
      {() => (
        <div className="signin-page__stack">
          {pages.length === 0 ? null : (
            <List label={t("settings.signInPage.pages.label")}>
              {pages.map((own) => {
                const title = readable(own.title, language);
                return (
                  <Row
                    key={own.slug}
                    title={title}
                    meta={targetOfPage(own.slug)}
                    actions={
                      <>
                        <LinkButton
                          variant="ghost"
                          size="small"
                          href={withBase(targetOfPage(own.slug))}
                          target="_blank"
                          rel="noopener"
                          aria-label={t("settings.signInPage.pages.openNamed", { title })}
                        >
                          {t("settings.signInPage.pages.open")}
                        </LinkButton>
                        <IconButton
                          icon="edit"
                          label={t("settings.signInPage.links.edit", { name: title })}
                          onClick={() => setEditing(own)}
                        />
                        <IconButton
                          icon="trash"
                          label={t("settings.signInPage.links.remove", { name: title })}
                          onClick={() => {
                            setError(undefined);
                            setDeleting(own);
                          }}
                        />
                      </>
                    }
                  />
                );
              })}
            </List>
          )}
          {pages.length < MAX_PAGES ? (
            <div className="signin-page__actions">
              <Button icon="plus" onClick={() => setEditing("new")}>
                {t("settings.signInPage.pages.add")}
              </Button>
            </div>
          ) : (
            <Hint>{t("settings.signInPage.pages.limit", { max: MAX_PAGES })}</Hint>
          )}
          {editing === null ? null : (
            <PageDialog
              own={editing === "new" ? null : editing}
              taken={pages.map((own) => own.slug)}
              onClose={() => setEditing(null)}
              onSaved={async () => {
                setEditing(null);
                await refresh();
                notice.show({ message: t("settings.signInPage.pages.saved") });
              }}
            />
          )}
          {deleting === null ? null : (
            <ConfirmDialog
              title={t("settings.signInPage.pages.deleteTitle")}
              confirmLabel={t("settings.signInPage.pages.deleteConfirm")}
              busy={busy}
              error={error}
              onCancel={() => setDeleting(null)}
              onConfirm={() => void remove(deleting)}
            >
              {t("settings.signInPage.pages.deleteText", {
                title: readable(deleting.title, language),
              })}
            </ConfirmDialog>
          )}
        </div>
      )}
    </SettingRow>
  );
}

/** "Über uns & Kontakt" as `ueber-uns-kontakt`. */
export function slugOf(title: string): string {
  return title
    .toLowerCase()
    .replaceAll("ä", "ae")
    .replaceAll("ö", "oe")
    .replaceAll("ü", "ue")
    .replaceAll("ß", "ss")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 40)
    .replace(/^-+|-+$/g, "");
}

function PageDialog({
  own,
  taken,
  onSaved,
  onClose,
}: {
  own: OwnTextPage | null;
  taken: readonly string[];
  onSaved: () => Promise<void>;
  onClose: () => void;
}) {
  const { t, language } = useI18n();
  const [title, setTitle] = useState(own?.title ?? NO_TEXTS);
  const [text, setText] = useState(own?.text ?? NO_TEXTS);
  const [typedSlug, setTypedSlug] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);
  const slug = own?.slug ?? typedSlug ?? slugOf(readable(title, language));
  const slugProblem =
    own !== null
      ? undefined
      : !/^[a-z0-9-]{1,40}$/.test(slug)
        ? t("datasources.reason.sign_in_page.slug_invalid")
        : taken.includes(slug)
          ? t("settings.signInPage.pages.slugTaken")
          : undefined;
  const noTitle = readable(title, language).trim() === "";
  const noText = readable(text, language).trim() === "";

  async function save() {
    setTried(true);
    if (noTitle || noText || slugProblem !== undefined) {
      return;
    }
    setBusy(true);
    try {
      await savePage({ slug, title, text, version: own?.version ?? 0 });
      await onSaved();
    } catch (failure) {
      setError(pageError(t, failure));
      setBusy(false);
    }
  }

  return (
    <FormDialog
      size="large"
      title={t(own === null ? "settings.signInPage.pages.add" : "settings.signInPage.pages.edit")}
      submitLabel={t("settings.signInPage.save")}
      busy={busy}
      error={error}
      onClose={onClose}
      onSubmit={() => void save()}
    >
      <Notice>{t("settings.signInPage.pages.public")}</Notice>
      <Part title={t("settings.signInPage.pages.title")}>
        <LanguageFields
          label={t("settings.signInPage.pages.title")}
          value={title}
          onChange={setTitle}
          max={80}
          error={tried && noTitle ? t("settings.signInPage.pages.titleMissing") : undefined}
        />
      </Part>
      <TextField
        label={t("settings.signInPage.pages.slug")}
        value={slug}
        readOnly={own !== null}
        onValueChange={setTypedSlug}
        hint={t("settings.signInPage.pages.slugHint", { path: targetOfPage(slug) })}
        error={tried ? slugProblem : undefined}
        autoCapitalize="none"
        spellCheck={false}
      />
      <Part title={t("settings.signInPage.pages.text")}>
        <LanguageFields
          label={t("settings.signInPage.pages.text")}
          value={text}
          onChange={setText}
          max={50_000}
          rows={12}
          error={tried && noText ? t("settings.signInPage.pages.textMissing") : undefined}
        />
      </Part>
      <Hint>{t("settings.signInPage.pages.marks")}</Hint>
    </FormDialog>
  );
}

/** A named part of a dialog around fields in two languages. */
function Part({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section className="signin-page__part" aria-labelledby={id}>
      <h3 id={id} className="signin-page__part-title">
        {title}
      </h3>
      {children}
    </section>
  );
}

// The texts per language

function TextRowView({ page, row }: { page: PageContext; row: TextRow }) {
  const { t } = useI18n();
  const texts = page.byKey.get("signin.texts");
  const single = page.byKey.get(row.key);
  if (texts === undefined) {
    return null;
  }
  const standard = standardLanguage(page);
  const stored = textsOf(row, texts, single, standard);
  const locked = [texts, single].some(
    (setting) => setting !== undefined && lockHint(t, setting) !== undefined,
  );
  const failed = page.problem?.row === row.key ? page.problem.message : undefined;
  return (
    <SettingRow
      id={row.key}
      label={t(`settings.signInPage.texts.${row.field}`)}
      help={t(`settings.signInPage.texts.${row.field}Help`)}
      state={
        locked
          ? {
              kind: "overridden",
              source: t("settings.signInPage.config"),
            }
          : undefined
      }
      error={failed}
      found={page.found === row.key}
      layout="stacked"
    >
      {() => (
        <SavedLanguageFields
          key={`${stored.de}\n${stored.en}`}
          label={t(`settings.signInPage.texts.${row.field}`)}
          stored={stored}
          max={row.max}
          rows={row.rows}
          disabled={locked}
          onSave={(next) =>
            void page.save(
              row.key,
              textEdits(row, next, texts, single, standard),
              t("admin.settings.saved", { name: t(`settings.signInPage.texts.${row.field}`) }),
            )
          }
        />
      )}
    </SettingRow>
  );
}

// The announcement

export interface BannerValue {
  text: Texts;
  kind: "note" | "warning";
  from: number | null;
  until: number | null;
}

export function bannerFrom(value: unknown): BannerValue | null {
  if (!isRecord(value)) {
    return null;
  }
  const text = textsFrom(value.text);
  return text.de.trim() === "" && text.en.trim() === ""
    ? null
    : {
        text,
        kind: value.kind === "warning" ? "warning" : "note",
        from: typeof value.from === "number" ? value.from : null,
        until: typeof value.until === "number" ? value.until : null,
      };
}

function BannerRow({ page }: { page: PageContext }) {
  const { t, language, dateLocale } = useI18n();
  const [open, setOpen] = useState(false);
  const setting = page.byKey.get(BANNER_KEY);
  if (setting === undefined) {
    return null;
  }
  const banner = bannerFrom(setting.value);
  const when = (ms: number) =>
    formatDateTime(dateLocale, ms, { dateStyle: "medium", timeStyle: "short" });
  const now = Date.now();
  let state = t("settings.signInPage.banner.none");
  if (banner !== null) {
    if (banner.until !== null && banner.until <= now) {
      state = t("settings.signInPage.banner.expired", { date: when(banner.until) });
    } else if (banner.from !== null && banner.from > now) {
      state = t("settings.signInPage.banner.planned", { date: when(banner.from) });
    } else if (banner.until !== null) {
      state = t("settings.signInPage.banner.running", { date: when(banner.until) });
    }
  }
  return (
    <PageRow page={page} name={BANNER_KEY} layout="stacked" shown={() => t("settings.notSet")}>
      {(stored: Setting, locked) =>
        () => (
          <div className="signin-page__stack">
            <Hint>{state}</Hint>
            {banner === null ? null : (
              <Notice tone={banner.kind === "warning" ? "warning" : "info"}>
                {readable(banner.text, language)}
              </Notice>
            )}
            <div className="signin-page__actions">
              <Button disabled={locked} onClick={() => setOpen(true)}>
                {t(
                  banner === null
                    ? "settings.signInPage.banner.add"
                    : "settings.signInPage.banner.edit",
                )}
              </Button>
              {banner === null ? null : (
                <Button
                  variant="ghost"
                  disabled={locked}
                  onClick={() => void page.save(BANNER_KEY, [{ setting: stored, reset: true }])}
                >
                  {t("settings.signInPage.banner.clear")}
                </Button>
              )}
            </div>
            {open ? (
              <BannerDialog
                banner={banner}
                problem={page.problem?.row === BANNER_KEY ? page.problem.message : undefined}
                onClose={() => setOpen(false)}
                onSave={async (next) => {
                  const { from, ...rest } = next;
                  const value = from === null ? rest : next;
                  if (await page.save(BANNER_KEY, [{ setting: stored, value }])) {
                    setOpen(false);
                  }
                }}
              />
            ) : null}
          </div>
        )}
    </PageRow>
  );
}

const DAY = 24 * 60 * 60 * 1000;
const MAX_DAYS = 90;
const timeOf = (text: string) => (text === "" ? null : resolveTime(text, Date.now()));

function BannerDialog({
  banner,
  problem,
  onSave,
  onClose,
}: {
  banner: BannerValue | null;
  problem: string | undefined;
  onSave: (banner: BannerValue) => Promise<void>;
  onClose: () => void;
}) {
  const { t, language, timeZone } = useI18n();
  const [text, setText] = useState(banner?.text ?? NO_TEXTS);
  const [kind, setKind] = useState<BannerValue["kind"]>(banner?.kind ?? "note");
  const [from, setFrom] = useState(
    banner === null || banner.from === null ? "" : toLocalInput(banner.from),
  );
  const [until, setUntil] = useState(
    banner === null || banner.until === null ? "" : toLocalInput(banner.until),
  );
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const start = timeOf(from);
  const end = timeOf(until);
  const noText = readable(text, language).trim() === "";
  const endProblem =
    end === null
      ? t("settings.signInPage.banner.untilMissing")
      : end <= Math.max(start ?? 0, Date.now())
        ? t("settings.signInPage.banner.untilEarly")
        : end > Date.now() + MAX_DAYS * DAY
          ? t("datasources.reason.sign_in_page.banner_end")
          : undefined;
  const zone = timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  return (
    <FormDialog
      size="medium"
      title={t("settings.signInPage.banner.title")}
      submitLabel={t("settings.signInPage.save")}
      busy={busy}
      error={tried ? problem : undefined}
      onClose={onClose}
      onSubmit={() => {
        setTried(true);
        if (noText || endProblem !== undefined) {
          return;
        }
        setBusy(true);
        void onSave({ text, kind, from: start, until: end }).finally(() => setBusy(false));
      }}
    >
      <LanguageFields
        label={t("settings.signInPage.banner.text")}
        value={text}
        onChange={setText}
        max={300}
        error={tried && noText ? t("settings.signInPage.banner.textMissing") : undefined}
      />
      <Field label={t("settings.signInPage.banner.from")} hint={t("settings.signInPage.banner.fromHint")}>
        <Input
          type="datetime-local"
          value={from}
          onChange={(event) => setFrom(event.currentTarget.value)}
        />
      </Field>
      <Field
        label={t("settings.signInPage.banner.until")}
        hint={t("settings.signInPage.banner.untilHint", { zone })}
        error={tried ? endProblem : undefined}
        required
      >
        <Input
          type="datetime-local"
          value={until}
          onChange={(event) => setUntil(event.currentTarget.value)}
        />
      </Field>
      <SegmentedControl
        label={t("settings.signInPage.banner.kind")}
        value={kind}
        options={(["note", "warning"] as const).map((value) => ({
          value,
          label: t(`settings.signInPage.banner.${value}`),
        }))}
        onChange={setKind}
      />
    </FormDialog>
  );
}
