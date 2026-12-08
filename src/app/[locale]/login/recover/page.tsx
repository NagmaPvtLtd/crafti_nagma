import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

import LoginRecoverClient from "../../../(components)/Pages/LoginRecoverClient";
import { buildPageMetadata } from "../../../../utils/Seo/seo.util";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "login.recover" });

  return buildPageMetadata({
    locale,
    path: "/login/recover",
    title: t("metaTitle"),
    description: t("metaDescription"),
  });
}

export default function LoginRecoverPage() {
  return <LoginRecoverClient />;
}
