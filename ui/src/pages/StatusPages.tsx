import { type ErrorComponentProps, Link, useRouter } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { isApiError } from "../api/client";
import { AccessEnd, AccessLayout } from "../auth/AccessLayout";
import { Button, buttonClass } from "../components/Button";
import { useI18n } from "../i18n/i18n";
import {
  hasUnsavedChanges,
  isLeaving,
  isStaleBuildError,
  reloadForNewBuild,
} from "../lib/staleBuild";
import { useDocumentTitle } from "../lib/useDocumentTitle";

/**
 * An address that does not exist. In the frame of the pages before the app (board Auth.dc.html,
 * frame 14, "Server nicht erreichbar"), with language, theme, help and the product's own name.
 */
export function NotFoundPage() {
  const { t } = useI18n();
  useDocumentTitle("notFound.title");
  return (
    <AccessLayout standard>
      <AccessEnd
        icon="link"
        title={t("notFound.title")}
        text={t("notFound.text")}
        action={
          <Link to="/" className={buttonClass({ variant: "primary", block: true })}>
            {t("notFound.home")}
          </Link>
        }
      />
    </AccessLayout>
  );
}

/**
 * Shown when a route guard or loader fails, most often because the server is not reachable: in
 * the same frame, with the way to try again. A page whose code is gone after an update (a tab
 * opened before it) loads the new version once by itself (lib/staleBuild.ts); if that did not
 * help, the page says so and offers to reload.
 */
export function ErrorPage(props: ErrorComponentProps) {
  return isStaleBuildError(props.error) ? (
    <StaleBuildPage error={props.error} />
  ) : (
    <FailedPage {...props} />
  );
}

/** How long a page that is being left stays empty before it says what failed, in ms. */
export const LEAVING_MS = 5_000;

function StaleBuildPage({ error }: { error: unknown }) {
  const { t } = useI18n();
  useDocumentTitle("errorPage.updated.title");
  const router = useRouter();
  // Read while drawing, before the failed page goes: its leave guards still say whether it held
  // unsaved changes. Such a page is not reloaded by itself; the button leaves it to the person.
  const [unsaved] = useState(() => hasUnsavedChanges(router.history));
  // Nothing while the page reloads; the message only when the reload was held back. On the way
  // to another address no reload calls that off; the message shows if the way takes long.
  const [held, setHeld] = useState(unsaved);
  useEffect(() => {
    if (unsaved) return undefined;
    if (!isLeaving()) {
      if (!reloadForNewBuild(error)) setHeld(true);
      return undefined;
    }
    const timer = setTimeout(() => setHeld(true), LEAVING_MS);
    return () => clearTimeout(timer);
  }, [error, unsaved]);
  if (!held) {
    return null;
  }
  return (
    <AccessLayout standard>
      <div role="alert">
        <AccessEnd
          icon="info"
          title={t("errorPage.updated.title")}
          text={t("errorPage.updated.text")}
          action={
            <Button variant="primary" block onClick={() => window.location.reload()}>
              {t("errorPage.updated.reload")}
            </Button>
          }
        />
      </div>
    </AccessLayout>
  );
}

function FailedPage({ error, reset }: ErrorComponentProps) {
  const { t } = useI18n();
  useDocumentTitle("errorPage.title");
  const router = useRouter();
  const message = t(isApiError(error) ? `errors.${error.code}` : "errors.internal");

  async function retry() {
    reset();
    await router.invalidate();
  }

  return (
    <AccessLayout standard>
      <div role="alert">
        <AccessEnd
          tone="danger"
          icon="alert"
          title={t("errorPage.title")}
          text={message}
          action={
            <Button variant="primary" block onClick={retry}>
              {t("common.retry")}
            </Button>
          }
        />
      </div>
    </AccessLayout>
  );
}

/** Shown only when loading takes noticeably long, so fast loads do not flash. */
export function PendingPage() {
  const { t } = useI18n();
  return (
    <div className="status-page">
      <p className="loading" role="status">
        {t("common.loading")}
      </p>
    </div>
  );
}
