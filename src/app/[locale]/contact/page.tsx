import type { Metadata } from "next";
import type { ReactNode } from "react";
import {
  ArrowUpRight,
  Gift,
  Heart,
  Mail,
  Package,
  Scissors,
  Sparkles,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { getTranslations } from "next-intl/server";
import AboutLayout, {
  AboutCard,
  AboutFooterLinks,
} from "../../(components)/About/AboutLayout";
import {
  InstagramIcon,
  WhatsAppIcon,
  YouTubeIcon,
} from "../../(components)/utils/SocialIcons";
import { SectionEyebrow } from "../../(components)/utils/SectionDiv";
import PhoneContactButton from "../../(components)/utils/PhoneContactButton";
import { Link } from "../../../i18n/routing";
import {
  instagramLink,
  supportMail,
  whatsappNumberLink,
  youtubeLink,
} from "../../../utils/main.util";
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
  const t = await getTranslations({ locale, namespace: "contact" });

  return buildPageMetadata({
    locale,
    path: "/contact",
    title: t("metaTitle"),
    description: t("metaDescription"),
  });
}

/* The WhatsApp number is already the single source of truth for the studio
   phone, so the call link and its printed form are derived from it instead of
   being typed out a second time. */
const SUPPORT_PHONE = whatsappNumberLink.replace(/^https:\/\/wa\.me\//, "");

/**
 * @brief Formats the E.164 studio number for reading.
 * @param {string} e164 - Number such as `+918299133912`
 * @returns {string} `+91 82991 33912`, or the input when it does not fit
 */
function prettyPhone(e164: string): string {
  const digits = e164.replace(/\D/g, "");
  if (digits.length !== 12) return e164;

  return `+${digits.slice(0, 2)} ${digits.slice(2, 7)} ${digits.slice(7)}`;
}

type Channel = {
  key: string;
  href: string;
  icon: ReactNode;
  /** Internal routes use the locale-aware router link. */
  internal?: boolean;
  /** The fifth card spans both columns so the grid stays balanced. */
  wide?: boolean;
};

const HELP_ITEMS: { key: string; icon: LucideIcon }[] = [
  { key: "order", icon: Package },
  { key: "custom", icon: Scissors },
  { key: "care", icon: Heart },
  { key: "gifting", icon: Gift },
];

const PREP_LINKS = [
  { key: "care", href: "/care-guide" },
  { key: "refund", href: "/policy/cancellation-refund" },
  { key: "made", href: "/how-it-is-made" },
] as const;

function ChannelCard({
  href,
  icon,
  label,
  action,
  hint,
  internal,
  wide,
}: Omit<Channel, "key"> & { label: string; action: string; hint: string }) {
  const className = `group relative flex flex-col rounded-2xl border border-white/60 dark:border-stone-700/60 bg-white/85 dark:bg-stone-900/85 px-5 py-5 backdrop-blur-sm transition-colors hover:border-rose-200 dark:hover:border-rose-500/30 hover:bg-white dark:hover:bg-stone-800 sm:rounded-3xl ${
    wide ? "sm:col-span-2" : ""
  }`;

  const body = (
    <>
      <span className="flex h-9 w-9 items-center justify-center rounded-full border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 text-rose-500 dark:text-rose-400 transition-colors group-hover:border-rose-300 dark:group-hover:border-rose-500/40 group-hover:bg-rose-100 dark:group-hover:bg-rose-500/15">
        {icon}
      </span>
      <span className="mt-4 block text-[10px] font-semibold uppercase tracking-[0.16em] text-rose-400">
        {label}
      </span>
      <span className="mt-1 flex items-center gap-1.5 text-sm font-semibold text-stone-900 dark:text-stone-100 sm:text-base">
        {action}
        <ArrowUpRight className="h-3.5 w-3.5 text-rose-400 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
      </span>
      <span className="mt-2 block text-[13px] leading-6 text-stone-600 dark:text-stone-300">
        {hint}
      </span>
    </>
  );

  if (internal) {
    return (
      <Link href={href} className={className}>
        {body}
      </Link>
    );
  }

  return (
    <a
      href={href}
      target={href.startsWith("http") ? "_blank" : undefined}
      rel={href.startsWith("http") ? "noopener noreferrer" : undefined}
      className={className}
    >
      {body}
    </a>
  );
}

export default async function ContactPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const t = await getTranslations("contact");

  const whatsappUrl = `${whatsappNumberLink}?text=${encodeURIComponent(
    t("whatsappGreeting"),
  )}`;
  const emailUrl = `mailto:${supportMail}?subject=${encodeURIComponent(
    t("emailSubject"),
  )}`;

  const channels: Channel[] = [
    { key: "email", href: emailUrl, icon: <Mail className="h-4 w-4" /> },
    {
      key: "whatsapp",
      href: whatsappUrl,
      icon: <WhatsAppIcon className="h-4 w-4" />,
    },
    {
      key: "instagram",
      href: instagramLink,
      icon: <InstagramIcon className="h-4 w-4" />,
    },
    {
      key: "custom",
      href: "/dashboard/custom-order",
      icon: <Sparkles className="h-4 w-4" />,
      internal: true,
    },
    {
      key: "youtube",
      href: youtubeLink,
      icon: <YouTubeIcon className="h-4 w-4" />,
      wide: true,
    },
  ];

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "ContactPage",
    name: t("metaTitle"),
    url: `${SITE_URL}${localePath(locale, "/contact")}`,
    mainEntity: {
      "@type": "Organization",
      name: SITE_NAME,
      url: SITE_URL,
      email: supportMail,
      sameAs: [instagramLink],
      contactPoint: [
        {
          "@type": "ContactPoint",
          contactType: "customer support",
          email: supportMail,
          telephone: SUPPORT_PHONE,
          areaServed: "IN",
          availableLanguage: ["en", "hi"],
        },
      ],
    },
  };

  return (
    <AboutLayout eyebrow={t("eyebrow")} title={t("title")} lead={t("lead")}>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />

      <section className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {channels.map((channel) => (
          <ChannelCard
            key={channel.key}
            href={channel.href}
            icon={channel.icon}
            internal={channel.internal}
            wide={channel.wide}
            label={t(`channels.${channel.key}.label`)}
            action={t(`channels.${channel.key}.action`)}
            hint={t(`channels.${channel.key}.hint`)}
          />
        ))}
      </section>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
        <section className="rounded-2xl border border-white/60 dark:border-stone-700/60 bg-white/85 dark:bg-stone-900/85 px-5 py-5 backdrop-blur-sm sm:rounded-3xl sm:px-6 sm:py-6 lg:col-span-3">
          <SectionEyebrow>{t("help.eyebrow")}</SectionEyebrow>
          <h2 className="mt-1 text-sm font-semibold text-stone-900 dark:text-stone-100 sm:text-base">
            {t("help.title")}
          </h2>

          <ul className="mt-4 space-y-4">
            {HELP_ITEMS.map((item) => (
              <li key={item.key} className="flex gap-3">
                <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 text-rose-500 dark:text-rose-400">
                  <item.icon className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <h3 className="text-[13px] font-semibold text-stone-900 dark:text-stone-100 sm:text-sm">
                    {t(`help.items.${item.key}.title`)}
                  </h3>
                  <p className="mt-1 text-[13px] leading-6 text-stone-600 dark:text-stone-300">
                    {t(`help.items.${item.key}.body`)}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </section>

        <aside className="flex flex-col gap-4 lg:col-span-2">
          <div className="rounded-2xl border border-white/60 dark:border-stone-700/60 bg-white/85 dark:bg-stone-900/85 px-5 py-5 backdrop-blur-sm sm:rounded-3xl sm:px-6 sm:py-6">
            <h2 className="text-sm font-semibold text-stone-900 dark:text-stone-100 sm:text-base">
              {t("details.title")}
            </h2>

            <dl className="mt-3 space-y-3 text-[13px] leading-6">
              <div>
                <dt className="text-[10px] font-semibold uppercase tracking-[0.16em] text-rose-400">
                  {t("details.phoneLabel")}
                </dt>
                <dd>
                  <PhoneContactButton
                    phone={SUPPORT_PHONE}
                    className="cursor-pointer text-left font-medium text-stone-700 dark:text-stone-200 transition-colors hover:text-rose-600 dark:hover:text-rose-400"
                  >
                    {prettyPhone(SUPPORT_PHONE)}
                  </PhoneContactButton>
                </dd>
              </div>

              <div>
                <dt className="text-[10px] font-semibold uppercase tracking-[0.16em] text-rose-400">
                  {t("details.emailLabel")}
                </dt>
                <dd>
                  <a
                    href={`mailto:${supportMail}`}
                    className="break-all font-medium text-stone-700 dark:text-stone-200 transition-colors hover:text-rose-600 dark:hover:text-rose-400"
                  >
                    {supportMail}
                  </a>
                </dd>
              </div>

              <div>
                <dt className="text-[10px] font-semibold uppercase tracking-[0.16em] text-rose-400">
                  {t("details.basedLabel")}
                </dt>
                <dd className="text-stone-600 dark:text-stone-300">{t("details.basedValue")}</dd>
              </div>

              <div>
                <dt className="text-[10px] font-semibold uppercase tracking-[0.16em] text-rose-400">
                  {t("details.replyLabel")}
                </dt>
                <dd className="text-stone-600 dark:text-stone-300">{t("details.replyValue")}</dd>
              </div>
            </dl>
          </div>

          <div className="rounded-2xl border border-rose-100 dark:border-rose-500/20 bg-rose-50/70 dark:bg-rose-500/10 px-5 py-5 sm:rounded-3xl sm:px-6">
            <div className="flex items-center gap-2">
              <Heart className="h-4 w-4 fill-rose-300 text-rose-300" />
              <h2 className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                {t("note.title")}
              </h2>
            </div>
            <p className="mt-2 text-[13px] leading-6 text-stone-600 dark:text-stone-300">
              {t("note.body")}
            </p>
          </div>
        </aside>
      </div>

      <AboutCard icon="message" title={t("prep.title")}>
        <p>{t("prep.body")}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          {PREP_LINKS.map((item) => (
            <Link
              key={item.key}
              href={item.href}
              className="rounded-full border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 px-3 py-1 text-[11px] font-medium text-rose-600 dark:text-rose-400 transition-colors hover:border-rose-300 dark:hover:border-rose-500/40 hover:bg-rose-100 dark:hover:bg-rose-500/15 hover:text-rose-700 dark:hover:text-rose-300"
            >
              {t(`prep.links.${item.key}`)}
            </Link>
          ))}
        </div>
      </AboutCard>

      <AboutFooterLinks
        primary={{ label: t("primaryCta"), href: "/collections" }}
        secondary={{ label: t("secondaryCta"), href: "/how-it-is-made" }}
      />
    </AboutLayout>
  );
}
