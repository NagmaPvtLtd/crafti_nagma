import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import PageWrapper from "../../../(components)/utils/PageWrapper";
import ComingSoonCard from "../../../(components)/utils/ComingSoonCard";
import {
  SectionDivider,
  SectionEyebrow,
} from "../../../(components)/utils/SectionDiv";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("dashboard.customOrder");
  return { title: t("metaTitle"), description: t("metaDescription") };
}

export default async function CustomOrderPage() {
  const t = await getTranslations("dashboard.customOrder");

  return (
    <PageWrapper variant="content" position="fixed">
      <div className="mx-auto w-full max-w-7xl px-4 pt-6 pb-12 sm:px-6 sm:pt-10 sm:pb-16">
        <div className="min-w-0">
          <SectionEyebrow>{t("eyebrow")}</SectionEyebrow>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-stone-900 dark:text-stone-100 sm:text-3xl md:text-4xl">
            {t("title")}
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-stone-600 dark:text-stone-300 sm:text-base">
            {t("lead")}
          </p>
        </div>

        <SectionDivider className="my-6" size={11} />

        <ComingSoonCard
          title={t("comingSoon")}
          body={t("comingSoonBody")}
          badge={t("badge")}
        />
      </div>
    </PageWrapper>
  );
}
