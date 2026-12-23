import Image from "next/image";
import { Heart, Mail } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Link } from "../../i18n/routing";
import CraftiNagmaLogo from "../../assets/images/logo_png_v1.png";
import {
  instagramLink,
  itsmeprinceWebsiteLink,
  pinterestLink,
  supportMail,
  whatsappNumberLink,
  youtubeLink,
} from "../../utils/main.util";
import {
  InstagramIcon,
  PinterestIcon,
  WhatsAppIcon,
  YouTubeIcon,
} from "./utils/SocialIcons";
import { SectionDivider } from "./utils/SectionDiv";

/* Column titles and link labels are `footer.*` message keys — resolved at
   render time so the footer follows the request's locale. */
const FOOTER_CONTENT = {
  columns: [
    {
      titleKey: "shop",
      links: [
        { labelKey: "viewAllCollections", href: "/collections" },
        { labelKey: "customOrders", href: "/dashboard/custom-order" },
      ],
    },
    {
      titleKey: "about",
      links: [
        { labelKey: "ourStory", href: "/about" },
        { labelKey: "howMade", href: "/how-it-is-made" },
        { labelKey: "careGuide", href: "/care-guide" },
      ],
    },
    {
      titleKey: "help",
      links: [
        { labelKey: "trackOrder", href: "/dashboard/orders" },
        { labelKey: "contact", href: "/contact" },
        { labelKey: "suggestions", href: "/suggestions" },
        { labelKey: "cancellation", href: "/policy/cancellation-refund" },
        { labelKey: "emailSupport", href: `mailto:${supportMail}` },
      ],
    },
    {
      titleKey: "legal",
      links: [
        { labelKey: "privacy", href: "/policy/privacy" },
        { labelKey: "terms", href: "/policy/terms-of-service" },
        {
          labelKey: "cancellation",
          href: "/policy/cancellation-refund",
        },
      ],
    },
  ] as const,
  socials: [
    {
      label: "Instagram",
      href: instagramLink,
      icon: "instagram" as const,
    },
    {
      label: "Pinterest",
      href: pinterestLink,
      icon: "pinterest" as const,
    },
    {
      label: "WhatsApp",
      href: whatsappNumberLink,
      icon: "whatsapp" as const,
    },
    {
      label: "YouTube",
      href: youtubeLink,
      icon: "youtube" as const,
    },
    {
      label: "Email us",
      href: `mailto:${supportMail}`,
      icon: "mail" as const,
    },
  ],
  madeWith: {
    authorHandle: "@itsmeprince",
    authorHref: itsmeprinceWebsiteLink,
  },
} as const;

const SOCIAL_ICONS = {
  instagram: InstagramIcon,
  pinterest: PinterestIcon,
  whatsapp: WhatsAppIcon,
  youtube: YouTubeIcon,
  mail: Mail,
} as const;

export default async function Footer() {
  const year = new Date().getFullYear();
  const t = await getTranslations("footer");

  return (
    <footer className="relative w-full bg-white dark:bg-stone-900 px-4 pb-6 pt-10">
      <div
        aria-hidden
        className="pointer-events-none absolute -top-8 right-10 h-16 w-64 rounded-full bg-linear-to-t from-rose-200 dark:from-rose-500/20 to-white dark:to-stone-950 blur-3xl"
      />

      <div className="relative mx-auto max-w-7xl overflow-hidden px-5 py-8 backdrop-blur-sm sm:rounded-3xl sm:px-8 sm:py-12">
        <div className="grid grid-cols-1 gap-10 sm:grid-cols-2 lg:grid-cols-6 lg:gap-8">
          <div className="lg:col-span-2">
            <Link href="/" aria-label="Home" className="inline-block">
              <Image
                src={CraftiNagmaLogo}
                alt="Crafti Nagma"
                width={140}
                height={36}
                loading={"eager"}
                className="h-7 w-auto object-contain dark:brightness-0 dark:invert sm:h-8"
              />
            </Link>

            <p className="mt-3 max-w-xs text-sm leading-relaxed text-stone-600 dark:text-stone-300">
              {t("tagline")}
            </p>

            <a
              href={`mailto:${supportMail}`}
              className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 px-3 py-1 text-xs font-medium text-rose-600 dark:text-rose-400 transition-colors hover:bg-rose-100 dark:hover:bg-rose-500/15 hover:text-rose-700 dark:hover:text-rose-300"
            >
              <Mail className="h-3.5 w-3.5" />
              {supportMail}
            </a>

            <div className="mt-5 flex items-center gap-2">
              {FOOTER_CONTENT.socials.map((s) => {
                const Icon = SOCIAL_ICONS[s.icon];
                const external = s.href.startsWith("http");
                return (
                  <Link
                    key={s.label}
                    href={s.href}
                    aria-label={s.label}
                    target={external ? "_blank" : undefined}
                    rel={external ? "noopener noreferrer" : undefined}
                    className="flex h-9 w-9 items-center justify-center rounded-full border border-rose-200 dark:border-rose-500/30 bg-rose-50/60 dark:bg-rose-500/10 text-rose-500 dark:text-rose-400 transition-colors hover:border-rose-300 dark:hover:border-rose-500/40 hover:bg-rose-100 dark:hover:bg-rose-500/15 hover:text-rose-600 dark:hover:text-rose-400"
                  >
                    <Icon className="h-4 w-4" />
                  </Link>
                );
              })}
            </div>
          </div>

          {FOOTER_CONTENT.columns.map((col) => (
            <div key={col.titleKey}>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-stone-900 dark:text-stone-100">
                {t(col.titleKey)}
              </h3>
              <ul className="mt-3 space-y-2">
                {col.links.map((link) => {
                  /* Internal routes use the locale-aware link; mail and
                     external links stay plain anchors so the router never
                     handles them. */
                  const isInternal = link.href.startsWith("/");
                  const linkClass =
                    "text-sm text-stone-600 dark:text-stone-300 transition-colors hover:text-rose-600 dark:hover:text-rose-400";

                  return (
                    <li key={link.href}>
                      {isInternal ? (
                        <Link href={link.href} className={linkClass}>
                          {t(link.labelKey)}
                        </Link>
                      ) : (
                        <a href={link.href} className={linkClass}>
                          {t(link.labelKey)}
                        </a>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>

        <SectionDivider className="mt-10 sm:mt-12" />

        <div className="mt-6 flex flex-col items-center gap-3 text-center sm:flex-row sm:justify-between sm:text-left">
          <p className="text-xs text-stone-500 dark:text-stone-400">
            © {year}{" "}
            <Link
              href="/"
              className="font-medium text-stone-600 dark:text-stone-300 transition-colors hover:text-rose-600 dark:hover:text-rose-400"
            >
              Crafti Nagma
            </Link>
            . {t("rights")}
          </p>

          <p className="flex items-center gap-1.5 text-xs text-stone-500 dark:text-stone-400">
            {t("madeWith")}
            <Heart
              aria-hidden
              className="h-3 w-3 fill-rose-500 text-rose-500 dark:text-rose-400"
            />
            <Link
              href={FOOTER_CONTENT.madeWith.authorHref}
              target="_blank"
              rel="noopener noreferrer"
              className="font-mono font-medium text-rose-500 dark:text-rose-400 underline decoration-rose-300 dark:decoration-rose-500 decoration-dashed underline-offset-4 transition-colors hover:text-rose-600 dark:hover:text-rose-400"
            >
              {FOOTER_CONTENT.madeWith.authorHandle}
            </Link>
          </p>
        </div>
      </div>
    </footer>
  );
}
