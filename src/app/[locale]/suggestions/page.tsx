import type { Metadata } from "next";
import { getServerSession } from "next-auth";
import { getTranslations } from "next-intl/server";

import { authOptions } from "../../api/auth/[...nextauth]/route";
import SuggestionFormClient from "../../(components)/Pages/Dashboard/SuggestionFormClient";
import {
  SITE_NAME,
  SITE_URL,
  buildPageMetadata,
  localePath,
} from "../../../utils/Seo/seo.util";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "suggestions" });

  return buildPageMetadata({
    locale,
    path: "/suggestions",
    title: t("metaTitle"),
    description: t("metaDescription"),
  });
}

/**
 * Public suggestions page.
 *
 * The session is read here, on the server, so the form knows on the first paint
 * whether a send can go straight to the API or has to survive a login first. No
 * guard lives on this page: a guest is allowed to read it and write in it. The
 * write itself is still refused by `POST /api/user/suggestions`, which is what
 * keeps the inbox to accounts only.
 */
export default async function SuggestionsPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const session = await getServerSession(authOptions);

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "WebPage",
    name: "Suggestions",
    url: `${SITE_URL}${localePath(locale, "/suggestions")}`,
    isPartOf: { "@type": "WebSite", name: SITE_NAME, url: SITE_URL },
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <SuggestionFormClient isSignedIn={Boolean(session?.user)} />
    </>
  );
}
