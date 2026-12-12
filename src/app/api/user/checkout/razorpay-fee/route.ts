import { z } from "zod";

import { apiError, noStore } from "../../../../../utils/Api/apiResponse.util";
import { calculateRazorpayFee } from "../../../../../utils/Order/orderInvoice.util";

/**
 * The Razorpay deduction on a cart total, for the cart summary only.
 *
 * @async
 * @function POST
 * @description Read-only and behind the user session, like the cart it belongs
 *              to. The cart page sends the goods total and gets the fee back so
 *              the summary can show a Grand Total before the order exists. This
 *              is display data only: `POST /api/user/orders` recalculates the
 *              fee from its own lines when the order is placed, so an edited
 *              client value can never change what is stored.
 *
 * @returns {Promise<NextResponse>} `no-store` JSON response with:
 *   - ok: always `true`
 *   - total: the sent goods total, rounded to 2 decimals
 *   - razorpay_fee: 2% of `total` plus 18% GST on that fee
 *   - grand_total: `total + razorpay_fee`
 *
 * @throws {400} `INVALID_BODY` / `INVALID_TOTAL` - The body is not JSON or `total` is not a number of 0 or more
 */
export async function POST(request: Request) {
  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return apiError(400, "INVALID_BODY", "Send a JSON body with the total");
  }

  const parsed = z
    .object({ total: z.coerce.number().finite().min(0).max(10000000) })
    .safeParse(body);

  if (!parsed.success) {
    return apiError(400, "INVALID_TOTAL", "Send the total as a number of 0 or more");
  }

  const total = Number(parsed.data.total.toFixed(2));
  const razorpayFee = calculateRazorpayFee(total);

  return noStore({
    ok: true,
    total,
    razorpay_fee: razorpayFee,
    grand_total: Number((total + razorpayFee).toFixed(2)),
  });
}
