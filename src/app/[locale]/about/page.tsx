import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import AboutLayout, {
  AboutCard,
  AboutFooterLinks,
} from "../../(components)/About/AboutLayout";
import HappyCustomersValue from "../../(components)/utils/HappyCustomersValue";
import { buildPageMetadata } from "../../../utils/Seo/seo.util";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "about" });

  return buildPageMetadata({
    locale,
    path: "/about",
    title: t("metaTitle"),
    description: t("metaDescription"),
  });
}

const STATS = ["customers", "handmade", "craftTime", "shipping"] as const;

const VALUES = [
  { icon: "heart", key: "handmade" },
  { icon: "package", key: "order" },
  { icon: "sparkles", key: "batches" },
] as const;

const MAKES = ["item1", "item2", "item3", "item4", "item5", "item6"] as const;

export default async function AboutPage() {
  const t = await getTranslations("about");

  return (
    <AboutLayout eyebrow={t("eyebrow")} title={t("title")} lead={t("lead")}>
      <section className="grid grid-cols-2 gap-x-3 gap-y-5 rounded-2xl border border-white/60 dark:border-stone-700/60 bg-white/85 dark:bg-stone-900/85 px-5 py-6 backdrop-blur-sm sm:grid-cols-4 sm:rounded-3xl sm:px-6 sm:py-8">
        {STATS.map((stat) => (
          <div key={stat} className="text-center">
            <p className="flex justify-center text-lg font-semibold text-stone-900 dark:text-stone-100 tabular-nums sm:text-xl">
              {stat === "customers" ? (
                <HappyCustomersValue />
              ) : (
                t(`stats.${stat}.value`)
              )}
            </p>
            <p className="mt-1 text-[11px] text-stone-500 dark:text-stone-400 sm:text-xs">
              {t(`stats.${stat}.label`)}
            </p>
          </div>
        ))}
      </section>

      {VALUES.map((value) => (
        <AboutCard
          key={value.key}
          icon={value.icon}
          title={t(`values.${value.key}.title`)}
        >
          <p>{t(`values.${value.key}.body`)}</p>
        </AboutCard>
      ))}

      <AboutCard icon="star" title={t("makes.title")}>
        <ul className="list-disc space-y-1.5 pl-5 marker:text-rose-300">
          {MAKES.map((item) => (
            <li key={item}>{t(`makes.${item}`)}</li>
          ))}
        </ul>
        <p className="mt-3">{t("makes.note")}</p>
      </AboutCard>

      <AboutCard icon="message" title={t("note.title")}>
        <p>{t("note.body")}</p>
      </AboutCard>

      <AboutFooterLinks
        primary={{ label: t("primaryCta"), href: "/how-it-is-made" }}
        secondary={{ label: t("secondaryCta"), href: "/collections" }}
      />
    </AboutLayout>
  );
}
