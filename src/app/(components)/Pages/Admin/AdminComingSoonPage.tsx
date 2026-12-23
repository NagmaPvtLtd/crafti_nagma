import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

import PageWrapper from "../../utils/PageWrapper";
import ComingSoonCard from "../../utils/ComingSoonCard";
import { SectionDivider, SectionEyebrow } from "../../utils/SectionDiv";

/* ================================================================== */
/*  Admin placeholders                                                 */
/* ================================================================== */

/**
 * The staff routes that are linked from the menu but have no screen behind
 * them yet: `/admin/enquiries`, `/admin/transactions`, `/admin/payments`
 * and `/admin/discounts`.
 */
export type AdminPlaceholderRoute =
  | "enquiries"
  | "transactions"
  | "payments"
  | "discounts";

/**
 * The dashed "Coming soon" panel, wrapped in the staff page shell, for a
 * ticket that exists in the menu before its screen exists.
 *
 * @description
 * Every one of those links used to fall through to the 404 page, so tapping
 * "Enquiries / Orders" as a manager looked like a broken panel. They now all
 * render the same panel `/dashboard/custom-order` uses — identical shell,
 * identical wording, only the copy under `admin.placeholders.*` differs.
 *
 * `route` picks the copy block; the shared labels stay on the namespace root
 * so a sixth placeholder only needs its five strings and one route file.
 */
export default async function AdminComingSoonPage({
  route,
}: {
  route: AdminPlaceholderRoute;
}) {
  const t = await getTranslations("admin.placeholders");

  return (
    <PageWrapper variant="content" position="fixed">
      <div className="mx-auto w-full max-w-7xl px-4 pt-6 pb-12 sm:px-6 sm:pt-10 sm:pb-16">
        <div className="min-w-0">
          <SectionEyebrow>{t("eyebrow")}</SectionEyebrow>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-stone-900 dark:text-stone-100 sm:text-3xl md:text-4xl">
            {t(`${route}.title`)}
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-stone-600 dark:text-stone-300 sm:text-base">
            {t(`${route}.lead`)}
          </p>
        </div>

        <SectionDivider className="my-6" size={11} />

        <ComingSoonCard
          title={t("comingSoon")}
          body={t(`${route}.comingSoonBody`)}
          badge={t(`${route}.badge`)}
        />
      </div>
    </PageWrapper>
  );
}

/**
 * @brief Builds the page metadata for one placeholder route.
 * @param route - Which placeholder copy block to read
 * @returns {Promise<Metadata>} Title and description for that route
 */
export async function adminComingSoonMetadata(
  route: AdminPlaceholderRoute,
): Promise<Metadata> {
  const t = await getTranslations("admin.placeholders");

  return {
    title: t(`${route}.metaTitle`),
    description: t(`${route}.metaDescription`),
  };
}
