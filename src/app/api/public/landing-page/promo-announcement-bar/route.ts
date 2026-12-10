import { NextResponse } from "next/server";

import GlobalValues from "../../../../../services/GlobalValues.service";

/* The text is edited in the manager and must show on the next page load,
   so the route is never prerendered or cached. */
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Public text for the scrolling strip at the top of the website.
 *
 * @async
 * @function GET
 * @description Public route with no auth check. The text is the
 *              `PROMO_ANNOUNCEMENT_BAR` value from `global_values`, read by
 *              `GlobalValues.getPromoAnnouncementBar()`. The stored text is
 *              trimmed and returned as plain text — never HTML.
 *
 *              `text` is an empty string in every case that should hide the
 *              strip: the row is missing, the row is inactive, or a manager
 *              saved an empty value. The client only renders the strip when
 *              `text` is not empty.
 *
 * @returns {Promise<NextResponse>} JSON response with:
 *   - ok: `true`
 *   - text: the announcement, or `""` when the strip must stay hidden
 *
 * @throws {500} "Could not load the promo announcement bar" - database failure
 *
 * @description Workflow:
 *   1. Read the `PROMO_ANNOUNCEMENT_BAR` value through the global values service
 *   2. Return 200 with `ok` and the trimmed `text`, `Cache-Control: no-store`
 *   3. Answer 500 "Could not load the promo announcement bar" when the read throws
 */
export async function GET() {
  try {
    const text = await GlobalValues.getPromoAnnouncementBar();

    return NextResponse.json(
      { ok: true, text },
      {
        headers: {
          /* A manager's edit must show on the next page load. */
          "Cache-Control": "no-store",
        },
      },
    );
  } catch (err) {
    console.error("[PUBLIC PROMO ANNOUNCEMENT BAR]", err);
    return NextResponse.json(
      { error: "Could not load the promo announcement bar" },
      { status: 500 },
    );
  }
}
