import type { Metadata } from "next";
import { Package, Scissors, Sparkles, Spool, Truck } from "lucide-react";
import { getTranslations } from "next-intl/server";
import AboutLayout, {
  AboutCard,
  AboutFooterLinks,
} from "../../(components)/About/AboutLayout";
import { buildPageMetadata } from "../../../utils/Seo/seo.util";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "howItIsMade" });

  return buildPageMetadata({
    locale,
    path: "/how-it-is-made",
    title: t("metaTitle"),
    description: t("metaDescription"),
  });
}

const STEPS = [
  { step: "01", icon: Sparkles, key: "idea" },
  { step: "02", icon: Spool, key: "yarn" },
  { step: "03", icon: Scissors, key: "stitch" },
  { step: "04", icon: Package, key: "check" },
  { step: "05", icon: Truck, key: "ship" },
] as const;

export default async function HowItIsMadePage() {
  const t = await getTranslations("howItIsMade");

  return (
    <AboutLayout eyebrow={t("eyebrow")} title={t("title")} lead={t("lead")}>
      <div className="relative space-y-4">
        {STEPS.map((step) => (
          <div
            key={step.step}
            className="relative flex gap-4 rounded-2xl border border-white/60 dark:border-stone-700/60 bg-white/85 dark:bg-stone-900/85 px-5 py-5 backdrop-blur-sm sm:rounded-3xl sm:px-6"
          >
            <div className="flex flex-col items-center">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 text-[11px] font-semibold text-rose-500 dark:text-rose-400">
                {step.step}
              </span>
              <span
                aria-hidden
                className="mt-2 hidden w-px flex-1 border-l border-dashed border-rose-200 dark:border-rose-500/30 sm:block"
              />
            </div>

            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <step.icon className="h-4 w-4 shrink-0 text-rose-400" />
                <h2 className="text-sm font-semibold text-stone-900 dark:text-stone-100 sm:text-base">
                  {t(`steps.${step.key}.title`)}
                </h2>
              </div>
              <p className="mt-2 text-[15px] leading-7 text-stone-600 dark:text-stone-300">
                {t(`steps.${step.key}.body`)}
              </p>
            </div>
          </div>
        ))}
      </div>

      <AboutCard icon="spool" title={t("materials.title")}>
        <p>{t("materials.body")}</p>
      </AboutCard>

      <AboutCard icon="package" title={t("timeline.title")}>
        <p>{t("timeline.body")}</p>
      </AboutCard>

      <AboutFooterLinks
        primary={{ label: t("primaryCta"), href: "/care-guide" }}
        secondary={{ label: t("secondaryCta"), href: "/dashboard/custom-order" }}
      />
    </AboutLayout>
  );
}
