import type { Metadata } from "next";
import PolicyLayout from "../../../(components)/Policy/PolicyLayout";
import { SectionDivider } from "../../../(components)/utils/SectionDiv";
import { supportMail } from "../../../../utils/main.util";

import { buildPageMetadata } from "../../../../utils/Seo/seo.util";

const TITLE = "Cancellation & Refund Policy — Crafti Nagma";
const DESCRIPTION =
  "How cancellations and refunds work at Crafti Nagma for handmade orders.";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;

  return buildPageMetadata({
    locale,
    path: "/policy/cancellation-refund",
    title: TITLE,
    description: DESCRIPTION,
  });
}

const h2 = "text-base font-semibold text-stone-900 dark:text-stone-100 sm:text-lg";
const p = "text-[15px] leading-7 text-stone-600 dark:text-stone-300";
const ul =
  "mt-3 list-disc space-y-1.5 pl-5 text-[15px] leading-7 text-stone-600 dark:text-stone-300 marker:text-rose-300";
const strong = "font-medium text-stone-900 dark:text-stone-100";
const link =
  "font-medium text-rose-500 dark:text-rose-400 underline decoration-rose-300 dark:decoration-rose-500 decoration-dashed underline-offset-4 transition-colors hover:text-rose-600 dark:hover:text-rose-400";

function Section({
  index,
  title,
  children,
}: {
  index: number;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="relative">
      <div className="mb-3 flex items-center gap-3">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 text-[11px] font-semibold text-rose-500 dark:text-rose-400">
          {String(index).padStart(2, "0")}
        </span>
        <h2 className={h2}>{title}</h2>
      </div>
      <div className="pl-10">{children}</div>
    </section>
  );
}

export default function CancellationRefundPage() {
  return (
    <PolicyLayout
      title="Cancellation & Refund Policy"
      lastUpdated="16 December 2026"
    >
      <div className="relative">
        <div
          aria-hidden
          className="pointer-events-none absolute -top-6 right-0 h-24 w-64 rounded-full bg-rose-200/30 dark:bg-rose-500/20 blur-3xl"
        />

        <div className="relative overflow-hidden rounded-2xl border border-white/60 dark:border-stone-700/60 bg-white/85 dark:bg-stone-900/85 px-5 py-7 backdrop-blur-sm sm:rounded-3xl sm:px-8 sm:py-9">
          <p className={p}>
            At <span className={strong}>Crafti Nagma</span>, every item is
            handmade and crafted with care. Please read this policy carefully
            before placing your order.
          </p>

          <div className="mt-8 space-y-8">
            <Section index={1} title="Cancellations">
              <p className={p}>
                You can cancel your order for free any time{" "}
                <span className={strong}>
                  before you have made the payment
                </span>
                . An unpaid order has not entered our crafting queue yet, so
                cancelling it costs you nothing.
              </p>
              <p className={`${p} mt-3`}>
                If you have already paid for the order, cancellation is not
                automatic. You can send a cancellation request, and the studio
                will review it. If the request is approved, the refund amount is
                the order amount before the Razorpay fee (items subtotal plus
                delivery charges minus any discount). The Razorpay payment
                gateway fee is non-refundable. If the request is declined, no
                refund is issued.
              </p>
            </Section>

            <SectionDivider />

            <Section index={2} title="Orders Already in Progress">
              <p className={p}>
                If your ordered item is already{" "}
                <span className={strong}>
                  being crafted or has been shipped
                </span>
                , you may still reach out to us through the contact mediums
                listed on the website. We will review your request on a
                case-by-case basis, but cancellation at this stage is not
                guaranteed.
              </p>
            </Section>

            <SectionDivider />

            <Section index={3} title="Refunds">
              <p className={p}>
                Approved refunds are processed within{" "}
                <span className={strong}>5 working days</span> to the UPI ID you
                have entered in your profile. The refund amount is the order
                amount before the Razorpay fee. The Razorpay payment gateway fee
                is not refunded.
              </p>
              <ul className={ul}>
                <li>
                  Please make sure the UPI ID you enter is correct — refunds are
                  sent to the exact UPI ID you provide.
                </li>
                <li>
                  If you entered an incorrect UPI ID, please write to us right
                  away so the issue can be resolved.
                </li>
              </ul>
            </Section>

            <SectionDivider />

            <Section index={4} title="Contact Us">
              <p className={p}>
                If you have any questions about this policy, or need help with a
                cancellation or refund, please reach us at{" "}
                <a className={link} href={`mailto:${supportMail}`}>
                  {supportMail}
                </a>
                .
              </p>
            </Section>
          </div>

          <SectionDivider className="mt-10" />
        </div>
      </div>
    </PolicyLayout>
  );
}
