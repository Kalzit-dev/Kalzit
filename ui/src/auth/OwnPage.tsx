import { useQuery } from "@tanstack/react-query";
import { getRouteApi, Link } from "@tanstack/react-router";
import { useEffect } from "react";
import { meQuery } from "../api/auth";
import { useBrand } from "../appearance/brand";
import { LimitedMarkdown } from "../appearance/LimitedMarkdown";
import { useI18n } from "../i18n/i18n";
import { AccessLayout } from "./AccessLayout";
import { ownPageIn } from "./ownPageApi";
import "./auth.css";

const route = getRouteApi("/seite/$slug");

/**
 * An own text page of the server (imprint, privacy), written in the settings of the sign-in page
 * and public. It stands in the layout of the sign-in page, so a server without a website of its
 * own has a place for what the law asks for.
 */
export function OwnPage() {
  const { slug } = route.useParams();
  const { t, language } = useI18n();
  const { productName } = useBrand();
  const page = useQuery({
    ...ownPageIn(slug, language),
    // In another language the text stays until the other one is there.
    placeholderData: (before) => before,
  }).data;
  const me = useQuery({ ...meQuery, retry: false }).data ?? null;
  const title = page?.title;
  useEffect(() => {
    if (title !== undefined) {
      document.title = `${title} – ${productName}`;
    }
  }, [title, productName]);

  return (
    <AccessLayout>
      <article className="access__text">
        <h1>{title}</h1>
        <LimitedMarkdown text={page?.text ?? ""} className="limited-markdown" headings />
      </article>
      <p className="access__below">
        <Link to={me === null ? "/login" : "/"} className="access__link">
          {t(me === null ? "access.ownPage.toLogin" : "access.ownPage.back")}
        </Link>
      </p>
    </AccessLayout>
  );
}
