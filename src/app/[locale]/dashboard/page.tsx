import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import {
  Heart,
  Lightbulb,
  Package,
  TicketPercent,
  User as UserIcon,
} from "lucide-react";

import PageWrapper from "../../(components)/utils/PageWrapper";
import {
  SectionDivider,
  SectionEyebrow,
} from "../../(components)/utils/SectionDiv";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("dashboard.home");
  return { title: t("metaTitle"), description: t("metaDescription") };
}

/* The account hub. Every section here is an existing route, so the cards are
   plain links — no client state, no request on a page that only routes. */
const SECTIONS = [
  {
    href: "/dashboard/orders",
    icon: Package,
    titleKey: "ordersTitle",
    bodyKey: "ordersBody",
  },
  {
    href: "/dashboard/wishlist",
    icon: Heart,
    titleKey: "wishlistTitle",
    bodyKey: "wishlistBody",
  },
  {
    href: "/dashboard/profile",
    icon: UserIcon,
    titleKey: "profileTitle",
    bodyKey: "profileBody",
  },
  {
    href: "/dashboard/custom-order",
    icon: TicketPercent,
    titleKey: "customOrderTitle",
    bodyKey: "customOrderBody",
  },
  {
    href: "/suggestions",
    icon: Lightbulb,
    titleKey: "suggestionsTitle",
    bodyKey: "suggestionsBody",
  },
] as const;

export default async function DashboardPage() {
  const t = await getTranslations("dashboard.home");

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

        <ul className="grid gap-4 sm:grid-cols-2">
          {SECTIONS.map((section) => (
            <li key={section.href}>
              <Link
                href={section.href}
                className="group flex h-full flex-col rounded-2xl border border-rose-100 dark:border-rose-500/20 bg-white/80 dark:bg-stone-900/80 p-5 transition hover:border-rose-200 dark:hover:border-rose-500/30 hover:bg-white dark:hover:bg-stone-800 focus-visible:ring-2 focus-visible:ring-rose-300 dark:focus-visible:ring-rose-500/40 focus-visible:outline-none sm:rounded-3xl"
              >
                <span className="flex h-11 w-11 items-center justify-center rounded-full border border-rose-200/70 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 text-rose-500 dark:text-rose-400">
                  <section.icon aria-hidden className="h-5 w-5" strokeWidth={1.5} />
                </span>
                <h2 className="mt-3 text-base font-semibold tracking-tight text-stone-900 dark:text-stone-100 sm:text-lg">
                  {t(section.titleKey)}
                </h2>
                <p className="mt-1 text-sm leading-relaxed text-stone-600 dark:text-stone-300">
                  {t(section.bodyKey)}
                </p>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </PageWrapper>
  );
}
