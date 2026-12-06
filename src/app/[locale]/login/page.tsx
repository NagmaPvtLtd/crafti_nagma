import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

import LoginForm from "../../(components)/Pages/LoginClient";
import { buildPageMetadata } from "../../../utils/Seo/seo.util";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "login" });

  return buildPageMetadata({
    locale,
    path: "/login",
    title: t("metaTitle"),
    description: t("metaDescription"),
  });
}

export default function LoginPage() {
  return <LoginForm />;
}
