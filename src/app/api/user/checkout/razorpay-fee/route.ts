import { z } from "zod";

import { apiError, noStore } from "../../../../../utils/Api/apiResponse.util";
import { calculateRazorpayFee } from "../../../../../utils/Order/orderInvoice.util";

/**
 * The Razorpay deduction on a cart's pre-fee total, for the cart summary only.
 *
 * @async
 * @function POST
 * @description Read-only and behind the user session, like the cart it belongs
 *              to. The cart page sends `totalBeforeFee` (goods subtotal +
 *              delivery charges) and gets the fee back so the summary can show
 *              a Grand Total before the order exists. The fee uses the pre-fee
 *              total, never the total that already includes the fee, so the
 *              calculation cannot feed on itself. This is display data only:
 *              `POST /api/user/orders` recalculates the fee from its own lines
 *              when the order is placed, so an edited client value can never
 *              change what is stored.
 *
 * @returns {Promise<NextResponse>} `no-store` JSON response with:
 *   - ok: always `true`
 *   - totalBeforeFee: the sent pre-fee total, rounded to 2 decimals
 *   - razorpay_fee: 2% of `totalBeforeFee` plus 18% GST on that fee
 *
 * @throws {400} `INVALID_BODY` / `INVALID_TOTAL` - The body is not JSON or `totalBeforeFee` is not a number of 0 or more
 */
export async function POST(request: Request) {
  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return apiError(
      400,
      "INVALID_BODY",
      "Send a JSON body with the totalBeforeFee",
    );
  }

  const parsed = z
    .object({ totalBeforeFee: z.coerce.number().finite().min(0).max(10000000) })
    .safeParse(body);

  if (!parsed.success) {
    return apiError(
      400,
      "INVALID_TOTAL",
      "Send the totalBeforeFee as a number of 0 or more",
    );
  }

  const totalBeforeFee = Number(parsed.data.totalBeforeFee.toFixed(2));
  const razorpayFee = calculateRazorpayFee(totalBeforeFee);

  return noStore({
    ok: true,
    totalBeforeFee,
    razorpay_fee: razorpayFee,
  });
}
