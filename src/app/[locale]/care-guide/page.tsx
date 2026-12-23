import type { Metadata } from "next";
import { Droplets, Scissors, Sun, Wind } from "lucide-react";
import { getTranslations } from "next-intl/server";
import AboutLayout, {
  AboutCard,
  AboutFooterLinks,
} from "../../(components)/About/AboutLayout";
import { supportMail } from "../../../utils/main.util";
import { buildPageMetadata } from "../../../utils/Seo/seo.util";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "careGuide" });

  return buildPageMetadata({
    locale,
    path: "/care-guide",
    title: t("metaTitle"),
    description: t("metaDescription"),
  });
}

const QUICK_RULES = [
  { icon: Droplets, key: "wash" },
  { icon: Wind, key: "dry" },
  { icon: Sun, key: "sun" },
  { icon: Scissors, key: "snip" },
] as const;

const PLUSHIE_RULES = ["b1", "b2", "b3", "b4", "b5"] as const;
const HOOP_RULES = ["b1", "b2", "b3", "b4"] as const;
const SMALL_RULES = ["b1", "b2", "b3"] as const;

export default async function CareGuidePage() {
  const t = await getTranslations("careGuide");

  return (
    <AboutLayout eyebrow={t("eyebrow")} title={t("title")} lead={t("lead")}>
      <section className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {QUICK_RULES.map((rule) => (
          <div
            key={rule.key}
            className="rounded-2xl border border-white/60 dark:border-stone-700/60 bg-white/85 dark:bg-stone-900/85 px-5 py-4 backdrop-blur-sm"
          >
            <div className="flex items-center gap-2">
              <rule.icon className="h-4 w-4 shrink-0 text-rose-400" />
              <h2 className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                {t(`quick.${rule.key}.label`)}
              </h2>
            </div>
            <p className="mt-1.5 text-[13px] leading-6 text-stone-600 dark:text-stone-300">
              {t(`quick.${rule.key}.body`)}
            </p>
          </div>
        ))}
      </section>

      <AboutCard icon="heart" title={t("plushies.title")}>
        <ul className="list-disc space-y-1.5 pl-5 marker:text-rose-300">
          {PLUSHIE_RULES.map((item) => (
            <li key={item}>{t(`plushies.${item}`)}</li>
          ))}
        </ul>
      </AboutCard>

      <AboutCard icon="shirt" title={t("hoops.title")}>
        <ul className="list-disc space-y-1.5 pl-5 marker:text-rose-300">
          {HOOP_RULES.map((item) => (
            <li key={item}>{t(`hoops.${item}`)}</li>
          ))}
        </ul>
      </AboutCard>

      <AboutCard icon="scissors" title={t("small.title")}>
        <ul className="list-disc space-y-1.5 pl-5 marker:text-rose-300">
          {SMALL_RULES.map((item) => (
            <li key={item}>{t(`small.${item}`)}</li>
          ))}
        </ul>
      </AboutCard>

      <AboutCard icon="droplets" title={t("repair.title")}>
        <p>
          {t("repair.before")}{" "}
          <a
            href={`mailto:${supportMail}`}
            className="font-medium text-rose-500 dark:text-rose-400 underline decoration-rose-300 dark:decoration-rose-500 decoration-dashed underline-offset-4 transition-colors hover:text-rose-600 dark:hover:text-rose-400"
          >
            {supportMail}
          </a>{" "}
          {t("repair.after")}
        </p>
      </AboutCard>

      <AboutFooterLinks
        primary={{ label: t("primaryCta"), href: "/about" }}
        secondary={{ label: t("secondaryCta"), href: "/collections" }}
      />
    </AboutLayout>
  );
}
