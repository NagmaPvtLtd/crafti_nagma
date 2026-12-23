"use client";

import { useState } from "react";
import Image from "next/image";
import {
  ArrowRight,
  CheckCircle2,
  Gift,
  Heart,
  MessageCircle,
  Package,
  Star,
  Sparkles,
  Truck,
} from "lucide-react";
import { useTranslations } from "next-intl";
import CraftiNagma from "../../../assets/images/avatar_v1.png";
import PageWrapper from "../utils/PageWrapper";
import { SectionDivider, SectionEyebrow } from "../utils/SectionDiv";
import { Link } from "../../../i18n/routing";
import AnimatedCount from "../utils/AnimatedCount";
import { useHappyCustomers } from "../utils/useHappyCustomers";
import LandingProducts from "./LandingProducts";
import LandingReviews from "./LandingReviews";

/* Every text field is a `home.*` message key — the strings live in the
   locale bundles, so this page follows the language switcher. Numbers,
   icons and hrefs stay here. */
const LANDING_CONTENT = {
  hero: {
    badge: "hero.badge",
    brand: "hero.brand",
    tagline: "hero.tagline",
    description: "hero.description",
    rating: 5,
    /* Split around the live number, which counts up in place. */
    ratingCopyBefore: "hero.ratingCopy1",
    ratingCopyAfter: "hero.ratingCopy2",
  },

  /* The customer figure is live: base 120 + completed orders (see Stat). */
  stats: [
    { value: "100%", labelKey: "statHandmade" },
    { value: "1-2 week", labelKey: "statCraftTime" },
    { value: "India-Wide", labelKey: "statShipping" },
  ] as const,

  story: {
    eyebrow: "story.eyebrow",
    heading: "story.heading",
    body: "story.body",
    footnote: "story.footnote",
  },

  offerings: [
    {
      icon: "heart" as const,
      titleKey: "offering1Title",
      descriptionKey: "offering1Description",
      ctaKey: "offering1Cta",
      href: "/collections",
    },
    {
      icon: "message" as const,
      titleKey: "offering2Title",
      descriptionKey: "offering2Description",
      ctaKey: "offering2Cta",
      href: "/dashboard/custom-order",
    },
    {
      icon: "gift" as const,
      titleKey: "offering3Title",
      descriptionKey: "offering3Description",
      ctaKey: "offering3Cta",
      href: "/search?q=gift",
    },
  ] as const,

  process: {
    eyebrow: "process.eyebrow",
    heading: "process.heading",
    subheading: "process.subheading",
    steps: [
      {
        step: "01",
        status: "pending",
        icon: "package" as const,
        titleKey: "step1Title",
        descriptionKey: "step1Description",
      },
      {
        step: "02",
        status: "accepted",
        icon: "check" as const,
        titleKey: "step2Title",
        descriptionKey: "step2Description",
      },
      {
        step: "03",
        status: "crafting_in_progress",
        icon: "heart" as const,
        titleKey: "step3Title",
        descriptionKey: "step3Description",
      },
      {
        step: "04",
        status: "shipped",
        icon: "truck" as const,
        titleKey: "step4Title",
        descriptionKey: "step4Description",
      },
      {
        step: "05",
        status: "delivered",
        icon: "sparkle" as const,
        titleKey: "step5Title",
        descriptionKey: "step5Description",
      },
    ] as const,
    footerNote: {
      before: "process.noteBefore",
      linkText: "process.noteLink",
      linkHref: "/dashboard/orders",
      after: "process.noteAfter",
    },
  },

  testimonials: {
    eyebrow: "testimonials.eyebrow",
    heading: "testimonials.heading",
  },

  finalCta: {
    heading: "finalCta.heading",
    body: "finalCta.body",
    primaryCta: { labelKey: "finalCta.primary", href: "/collections" },
    secondaryCta: {
      labelKey: "finalCta.secondary",
      href: "/dashboard/custom-order",
    },
    footnote: "finalCta.footnote",
  },
} as const;

const OFFERING_ICONS = {
  heart: Heart,
  message: MessageCircle,
  gift: Gift,
} as const;

const PROCESS_ICONS = {
  package: Package,
  check: CheckCircle2,
  heart: Heart,
  truck: Truck,
  sparkle: Star,
} as const;

const HERO_CSS = `
@keyframes hero-spin { to { transform: rotate(360deg); } }
@keyframes hero-glow {
  0%, 100% { opacity: 0.5; transform: scale(1); }
  50%      { opacity: 0.85; transform: scale(1.06); }
}
@keyframes hero-float {
  0%, 100% { transform: translateY(0) rotate(-4deg); }
  50%      { transform: translateY(-7px) rotate(6deg); }
}
@keyframes hero-badge {
  0%, 100% { transform: translateY(0); }
  50%      { transform: translateY(-3px); }
}
@media (prefers-reduced-motion: reduce) {
  .hero-anim-spin, .hero-anim-glow, .hero-anim-float, .hero-anim-badge {
    animation: none !important;
  }
}
`;

export default function Landing() {
  const { hero, stats, story, offerings, process, testimonials, finalCta } =
    LANDING_CONTENT;
  const t = useTranslations("home");

  /* Completed orders + offline sales, in slot reels; see useHappyCustomers. */
  const { value: happyCustomers, ready: ordersCounted } = useHappyCustomers();

  /* The desktop strip reports whether it has cards; until it does, false keeps
     its dividers out of the first paint. */
  const [hasProducts, setHasProducts] = useState(false);

  return (
    <PageWrapper variant="content" position="fixed">
      <style dangerouslySetInnerHTML={{ __html: HERO_CSS }} />

      <div className="relative flex flex-col overflow-hidden text-stone-800 dark:text-stone-100">
        <div
          aria-hidden
          className="pointer-events-none absolute -top-32 -right-32 h-80 w-80 rounded-full bg-rose-200/40 dark:bg-rose-500/20 blur-3xl"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute top-1/3 -left-32 h-80 w-80 rounded-full bg-rose-100/60 dark:bg-rose-500/15 blur-3xl"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute bottom-0 right-1/4 h-80 w-80 rounded-full bg-rose-100/40 dark:bg-rose-500/15 blur-3xl"
        />

        <section className="relative">
          <div className="relative mx-auto flex max-w-7xl flex-col-reverse items-center gap-8 px-4 py-12 sm:gap-10 sm:px-6 sm:py-20 md:flex-row md:gap-16 md:py-24">
            <div className="w-full flex-1 text-center md:text-left">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-200/70 dark:border-rose-500/30 bg-white/70 dark:bg-stone-900/70 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-widest text-rose-500 dark:text-rose-400 backdrop-blur-sm sm:px-4 sm:py-1.5 sm:text-[11px]">
                <Heart className="h-2.5 w-2.5 fill-current sm:h-3 sm:w-3" />
                {t(hero.badge)}
              </span>

              <h1 className="mt-5 text-[2rem] font-bold leading-[1.05] tracking-tight text-stone-900 dark:text-stone-100 sm:mt-7 sm:text-5xl md:text-6xl lg:text-7xl">
                {t(hero.brand)}
                <span className="mt-2 block text-lg font-normal leading-snug tracking-normal text-stone-600 dark:text-stone-300 sm:mt-3 sm:text-2xl md:text-3xl">
                  {t(hero.tagline)}
                </span>
              </h1>

              <p className="mx-auto mt-5 max-w-lg text-sm leading-relaxed text-stone-600 dark:text-stone-300 sm:mt-7 sm:text-base md:mx-0 md:text-lg">
                {t(hero.description)}
              </p>

              {/* Phones: the product loop sits right above View collections. */}
              <div className="mt-6 text-left sm:hidden">
                <LandingProducts />
              </div>

              <div className="mt-7 flex flex-col gap-2.5 sm:mt-9 sm:flex-row sm:justify-center md:justify-start">
                <Link
                  href="/collections"
                  className="group inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-rose-500 px-5 py-3.5 text-[clamp(0.7rem,3.4vw,0.875rem)] font-semibold text-white shadow-sm shadow-rose-500/25 transition-all hover:bg-rose-600 hover:shadow-md hover:shadow-rose-500/30 focus-visible:outline focus-visible:outline-offset-2 focus-visible:outline-rose-500 active:scale-[0.98] sm:px-7"
                >
                  {t("heroPrimaryCta")}
                  <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
                </Link>
                <Link
                  href="/dashboard/custom-order"
                  className="inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-rose-200 dark:border-rose-500/30 bg-rose-50/60 dark:bg-rose-500/10 px-4 py-3.5 text-[clamp(0.7rem,3.4vw,0.875rem)] font-semibold text-rose-600 dark:text-rose-400 backdrop-blur-sm transition-colors hover:border-rose-300 dark:hover:border-rose-500/40 hover:bg-rose-100 dark:hover:bg-rose-500/15 active:scale-[0.98] sm:px-7"
                >
                  <MessageCircle className="h-4 w-4" />
                  {t("heroSecondaryCta")}
                </Link>
              </div>

              <p className="mt-4 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-[11px] text-stone-500 dark:text-stone-400 sm:mt-5 sm:text-xs md:justify-start">
                <span className="flex items-center gap-0.5 text-rose-400">
                  {Array.from({ length: hero.rating }).map((_, i) => (
                    <Star key={i} className="h-3 w-3 fill-current" />
                  ))}
                </span>
                <span className="inline-flex flex-wrap items-center gap-1">
                  {t(hero.ratingCopyBefore)}
                  <AnimatedCount
                    value={happyCustomers}
                    animate={ordersCounted}
                    pending={!ordersCounted}
                    suffix="+"
                    className="font-semibold text-stone-700 dark:text-stone-200"
                  />
                  {t(hero.ratingCopyAfter)}
                </span>
              </p>
            </div>

            <div className="w-full flex-1">
              <div className="relative mx-auto aspect-square w-full max-w-55 sm:max-w-xs md:max-w-sm">
                <svg
                  aria-hidden
                  viewBox="0 0 100 100"
                  fill="none"
                  className="hero-anim-spin pointer-events-none absolute -inset-5 h-[calc(100%+2.5rem)] w-[calc(100%+2.5rem)] text-rose-300/70"
                  style={{ animation: "hero-spin 22s linear infinite" }}
                >
                  <circle
                    cx="50"
                    cy="50"
                    r="48"
                    stroke="currentColor"
                    strokeWidth="0.6"
                    strokeLinecap="round"
                    strokeDasharray="1 3"
                  />
                </svg>

                <div
                  aria-hidden
                  className="hero-anim-glow pointer-events-none absolute inset-3 rounded-full bg-rose-200/55 dark:bg-rose-500/20 blur-2xl"
                  style={{ animation: "hero-glow 4s ease-in-out infinite" }}
                />

                <Heart
                  aria-hidden
                  className="hero-anim-float pointer-events-none absolute -top-2 -left-2 h-5 w-5 fill-rose-300 text-rose-300 drop-shadow-sm"
                  style={{ animation: "hero-float 3.2s ease-in-out infinite" }}
                />
                <Sparkles
                  aria-hidden
                  className="hero-anim-float pointer-events-none absolute -right-2 -bottom-2 h-5 w-5 text-rose-400 drop-shadow-sm"
                  style={{
                    animation: "hero-float 3.8s ease-in-out infinite",
                    animationDelay: "1.2s",
                  }}
                />

                <div className="relative aspect-square w-full -rotate-1 overflow-hidden rounded-3xl border border-white/60 dark:border-stone-700/60 bg-white/85 dark:bg-stone-900/85 p-2 shadow-xl shadow-rose-100/40 dark:shadow-black/40 backdrop-blur-sm transition-transform duration-500 hover:rotate-0 sm:rounded-4xl">
                  <div className="relative h-full w-full overflow-hidden rounded-2xl border border-dashed border-rose-200/70 dark:border-rose-500/30 sm:rounded-[1.6rem]">
                    <Image
                      src={CraftiNagma}
                      alt="Crafti Nagma handmade crochet and embroidery"
                      fill
                      loading={"eager"}
                      sizes="(max-width: 640px) 220px, (max-width: 768px) 320px, 384px"
                      className="object-cover"
                      priority
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Phones: the strip sits inside the hero, so hero and info strip keep
            their divider whatever the catalogue holds. */}
        <section className="relative sm:hidden">
          <SectionDivider className="mx-auto max-w-7xl px-4 sm:px-6" />
        </section>

        {/* Tablet / desktop: the strip runs between two dividers. When the
            catalogue is empty, the strip, both dividers and the padding go
            together, so the hero meets the info strip without a framed gap. */}
        <section className="relative hidden sm:block">
          {hasProducts ? (
            <SectionDivider className="mx-auto max-w-7xl px-4 sm:px-6" />
          ) : null}

          <div
            className={
              hasProducts ? "mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8" : ""
            }
          >
            <LandingProducts onItemsChange={setHasProducts} />
          </div>

          {hasProducts ? (
            <SectionDivider className="mx-auto max-w-7xl px-4 sm:px-6" />
          ) : null}
        </section>

        <section className="relative">
          <div className="mx-auto max-w-7xl px-4 py-8 pb-4 sm:px-6 sm:py-10">
            <div className="grid grid-cols-2 gap-x-3 gap-y-5 rounded-2xl border border-white/60 dark:border-stone-700/60 bg-white/85 dark:bg-stone-900/85 px-5 py-6 backdrop-blur-sm sm:grid-cols-4 sm:gap-x-4 sm:gap-y-6 sm:rounded-3xl sm:px-6 sm:py-8">
              <Stat
                value={
                  <AnimatedCount
                    value={happyCustomers}
                    animate={ordersCounted}
                    pending={!ordersCounted}
                    suffix="+"
                  />
                }
                label={t("statCustomers")}
              />
              {stats.map((s) => (
                <Stat key={s.value} value={s.value} label={t(s.labelKey)} />
              ))}
            </div>
          </div>
        </section>

        <section className="relative">
          <SectionDivider className="mx-auto max-w-7xl px-4 sm:px-6" />
        </section>

        <section className="relative">
          <div className="mx-auto w-full max-w-7xl px-4 py-12 text-center sm:px-6 sm:py-16 md:py-20">
            <SectionEyebrow>{t(story.eyebrow)}</SectionEyebrow>
            <h2 className="mt-3 text-2xl font-semibold tracking-tight text-stone-900 dark:text-stone-100 sm:mt-4 sm:text-3xl md:text-4xl">
              {t(story.heading)}
            </h2>
            <p className="mt-4 text-sm leading-relaxed text-stone-600 dark:text-stone-300 sm:mt-6 sm:text-base md:text-lg">
              {t(story.body)}
            </p>
            <p className="mt-3 text-xs leading-relaxed text-stone-500 dark:text-stone-400 sm:mt-4 sm:text-sm">
              {t(story.footnote)}
            </p>
          </div>
        </section>

        <section className="relative">
          <SectionDivider className="mx-auto max-w-7xl px-4 sm:px-6" />
        </section>

        <section className="relative">
          <div className="mx-auto w-full max-w-7xl px-4 py-12 sm:px-6 sm:py-16">
            <div className="mx-auto mb-8 max-w-2xl text-center sm:mb-12">
              <SectionEyebrow>{t("offeringsEyebrow")}</SectionEyebrow>
              <h2 className="mt-3 text-2xl font-semibold tracking-tight text-stone-900 dark:text-stone-100 sm:text-3xl md:text-4xl">
                {t("offeringsHeading")}
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-stone-600 dark:text-stone-300 sm:mt-4 sm:text-base">
                {t("offeringsBody")}
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:gap-5">
              {offerings.map((o) => {
                const Icon = OFFERING_ICONS[o.icon];
                return (
                  <OfferingCard
                    key={o.href}
                    icon={<Icon className="h-5 w-5" />}
                    title={t(o.titleKey)}
                    description={t(o.descriptionKey)}
                    cta={t(o.ctaKey)}
                    href={o.href}
                  />
                );
              })}
            </div>
          </div>
        </section>

        <section className="relative">
          <SectionDivider className="mx-auto max-w-7xl px-4 sm:px-6" />
        </section>

        <section className="relative">
          <div className="mx-auto w-full max-w-7xl px-4 py-12 sm:px-6 sm:py-16">
            <div className="mx-auto mb-8 max-w-2xl text-center sm:mb-12">
              <SectionEyebrow>{t(process.eyebrow)}</SectionEyebrow>
              <h2 className="mt-3 text-2xl font-semibold tracking-tight text-stone-900 dark:text-stone-100 sm:text-3xl md:text-4xl">
                {t(process.heading)}
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-stone-600 dark:text-stone-300 sm:mt-4 sm:text-base">
                {t(process.subheading)}
              </p>
            </div>

            <ol className="grid list-none grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 md:grid-cols-3 lg:grid-cols-5">
              {process.steps.map((p) => {
                const Icon = PROCESS_ICONS[p.icon];
                return (
                  <ProcessStep
                    key={p.step}
                    step={p.step}
                    status={p.status}
                    icon={<Icon className="h-5 w-5" />}
                    title={t(p.titleKey)}
                    description={t(p.descriptionKey)}
                  />
                );
              })}
            </ol>

            <p className="mt-8 text-center text-xs text-stone-500 dark:text-stone-400 sm:mt-10 sm:text-sm">
              {t(process.footerNote.before)}{" "}
              <Link
                href={process.footerNote.linkHref}
                className="font-medium text-rose-500 dark:text-rose-400 underline decoration-rose-300 dark:decoration-rose-500 decoration-dashed underline-offset-4 transition-colors hover:text-rose-600 dark:hover:text-rose-400"
              >
                {t(process.footerNote.linkText)}
              </Link>{" "}
              {t(process.footerNote.after)}
            </p>
          </div>
        </section>

        <section className="relative">
          <SectionDivider className="mx-auto max-w-7xl px-4 sm:px-6" />
        </section>

        <section className="relative">
          <div className="mx-auto w-full max-w-7xl px-4 py-12 sm:px-6 sm:py-16">
            <div className="mx-auto mb-8 max-w-2xl text-center sm:mb-10">
              <SectionEyebrow>{t(testimonials.eyebrow)}</SectionEyebrow>
              <h2 className="mt-3 text-2xl font-semibold tracking-tight text-stone-900 dark:text-stone-100 sm:text-3xl md:text-4xl">
                {t(testimonials.heading)}
              </h2>
            </div>

            <LandingReviews />
          </div>
        </section>

        <section className="relative">
          <SectionDivider className="mx-auto max-w-7xl px-4 sm:px-6" />
        </section>

        <section className="relative">
          <div className="mx-auto w-full max-w-7xl px-4 py-12 sm:px-6 sm:py-16 md:py-20">
            <div className="relative overflow-hidden rounded-2xl border border-white/60 dark:border-stone-700/60 bg-white/85 dark:bg-stone-900/85 px-5 py-10 text-center backdrop-blur-sm sm:rounded-3xl sm:px-10 sm:py-14">
              <div
                aria-hidden
                className="pointer-events-none absolute -top-16 -right-16 h-40 w-40 rounded-full bg-rose-200/50 dark:bg-rose-500/20 blur-3xl sm:h-56 sm:w-56"
              />
              <div
                aria-hidden
                className="pointer-events-none absolute -bottom-16 -left-16 h-40 w-40 rounded-full bg-rose-100/60 dark:bg-rose-500/15 blur-3xl sm:h-52 sm:w-52"
              />

              <div className="relative">
                <h2 className="text-2xl font-semibold tracking-tight text-stone-900 dark:text-stone-100 sm:text-3xl md:text-4xl">
                  {t(finalCta.heading)}
                </h2>
                <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-stone-600 dark:text-stone-300 sm:mt-4 sm:text-base">
                  {t(finalCta.body)}
                </p>

                <div className="mt-7 flex flex-col items-center justify-center gap-2.5 sm:mt-9 sm:flex-row sm:gap-3">
                  <Link
                    href={finalCta.primaryCta.href}
                    className="group inline-flex w-full items-center justify-center gap-2 rounded-xl bg-rose-500 px-5 py-3.5 text-sm font-semibold text-white shadow-sm shadow-rose-500/25 transition-all hover:bg-rose-600 hover:shadow-md hover:shadow-rose-500/30 focus-visible:outline focus-visible:outline-offset-2 focus-visible:outline-rose-500 active:scale-[0.98] sm:w-auto sm:px-7"
                  >
                    {t(finalCta.primaryCta.labelKey)}
                    <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
                  </Link>
                  <Link
                    href={finalCta.secondaryCta.href}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-rose-200 dark:border-rose-500/30 bg-rose-50/60 dark:bg-rose-500/10 px-5 py-3.5 text-sm font-semibold text-rose-600 dark:text-rose-400 backdrop-blur-sm transition-colors hover:border-rose-300 dark:hover:border-rose-500/40 hover:bg-rose-100 dark:hover:bg-rose-500/15 active:scale-[0.98] sm:w-auto sm:px-7"
                  >
                    <MessageCircle className="h-4 w-4" />
                    {t(finalCta.secondaryCta.labelKey)}
                  </Link>
                </div>

                <p className="mt-5 text-[11px] text-stone-500 dark:text-stone-400 sm:mt-6 sm:text-xs">
                  {t(finalCta.footnote)}
                </p>
              </div>
            </div>
          </div>
        </section>

        <section className="relative">
          <SectionDivider className="mx-auto max-w-7xl px-4 pb-8 sm:px-6" />
        </section>
      </div>
    </PageWrapper>
  );
}

function Stat({ value, label }: { value: React.ReactNode; label: string }) {
  return (
    <div className="text-center">
      <p className="flex justify-center text-base font-semibold tracking-tight text-stone-900 dark:text-stone-100 tabular-nums sm:text-xl md:text-2xl">
        {value}
      </p>
      <p className="mt-1 text-[10px] font-medium uppercase tracking-wider text-rose-500/80 dark:text-rose-400/80 sm:text-[11px]">
        {label}
      </p>
    </div>
  );
}

function OfferingCard({
  icon,
  title,
  description,
  cta,
  href,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  cta: string;
  href: string;
}) {
  return (
    <div className="group flex flex-col rounded-2xl border border-white/60 dark:border-stone-700/60 bg-white/85 dark:bg-stone-900/85 p-5 backdrop-blur-sm transition-all hover:-translate-y-0.5 hover:border-rose-200 dark:hover:border-rose-500/30 hover:bg-white dark:hover:bg-stone-800 hover:shadow-lg hover:shadow-rose-100/60 dark:hover:shadow-black/40 sm:rounded-3xl sm:p-7">
      <div className="flex h-10 w-10 items-center justify-center rounded-full border border-rose-200/70 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 text-rose-500 dark:text-rose-400 sm:h-11 sm:w-11">
        {icon}
      </div>
      <h3 className="mt-4 text-base font-semibold text-stone-900 dark:text-stone-100 sm:mt-5">
        {title}
      </h3>
      <p className="mt-2 flex-1 text-sm leading-relaxed text-stone-600 dark:text-stone-300">
        {description}
      </p>
      <Link
        href={href}
        className="mt-4 inline-flex items-center gap-1.5 text-sm font-medium text-rose-500 dark:text-rose-400 transition-colors hover:text-rose-600 dark:hover:text-rose-400 sm:mt-5"
      >
        {cta}
        <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
      </Link>
    </div>
  );
}

function ProcessStep({
  step,
  status,
  icon,
  title,
  description,
}: {
  step: string;
  status: string;
  icon: React.ReactNode;
  title: string;
  description: string;
}) {
  const statusLabel = status.replace(/_/g, " ");

  return (
    <li className="relative flex flex-col rounded-2xl border border-white/60 dark:border-stone-700/60 bg-white/85 dark:bg-stone-900/85 p-5 backdrop-blur-sm transition-all hover:-translate-y-0.5 hover:border-rose-200 dark:hover:border-rose-500/30 hover:bg-white dark:hover:bg-stone-800 hover:shadow-lg hover:shadow-rose-100/60 dark:hover:shadow-black/40 sm:rounded-3xl sm:p-6">
      <span
        aria-hidden
        className="absolute top-4 right-4 text-3xl font-bold tracking-tight text-rose-100 sm:text-4xl"
      >
        {step}
      </span>

      <div className="flex h-10 w-10 items-center justify-center rounded-full border border-rose-200/70 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 text-rose-500 dark:text-rose-400 sm:h-11 sm:w-11">
        {icon}
      </div>

      <h3 className="mt-4 text-base font-semibold text-stone-900 dark:text-stone-100">{title}</h3>

      <span className="mt-2 inline-flex w-fit items-center rounded-full border border-rose-200/70 dark:border-rose-500/30 bg-rose-50/60 dark:bg-rose-500/10 px-2 py-0.5 font-mono text-[10px] tracking-tight text-rose-500 dark:text-rose-400 capitalize">
        {statusLabel}
      </span>

      <p className="mt-2 text-sm leading-relaxed text-stone-600 dark:text-stone-300">
        {description}
      </p>
    </li>
  );
}
