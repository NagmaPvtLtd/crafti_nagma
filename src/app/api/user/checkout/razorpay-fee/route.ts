import { z } from "zod";

import { apiError, noStore } from "../../../../../utils/Api/apiResponse.util";
import { calculateRazorpayFee } from "../../../../../utils/Order/orderInvoice.util";

/**
 * The Razorpay deduction on a cart subtotal, for the cart summary only.
 *
 * @async
 * @function POST
 * @description Read-only and behind the user session, like the cart it belongs
 *              to. The cart page sends the goods subtotal and gets the fee back
 *              so the summary can show a Grand Total before the order exists.
 *              The fee uses the subtotal, never the total that already includes
 *              the fee, so the calculation cannot feed on itself. This is
 *              display data only: `POST /api/user/orders` recalculates the fee
 *              from its own lines when the order is placed, so an edited client
 *              value can never change what is stored.
 *
 * @returns {Promise<NextResponse>} `no-store` JSON response with:
 *   - ok: always `true`
 *   - subtotal: the sent goods subtotal, rounded to 2 decimals
 *   - razorpay_fee: 2% of `subtotal` plus 18% GST on that fee
 *
 * @throws {400} `INVALID_BODY` / `INVALID_SUBTOTAL` - The body is not JSON or `subtotal` is not a number of 0 or more
 */
export async function POST(request: Request) {
  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return apiError(400, "INVALID_BODY", "Send a JSON body with the subtotal");
  }

  const parsed = z
    .object({ subtotal: z.coerce.number().finite().min(0).max(10000000) })
    .safeParse(body);

  if (!parsed.success) {
    return apiError(
      400,
      "INVALID_SUBTOTAL",
      "Send the subtotal as a number of 0 or more",
    );
  }

  const subtotal = Number(parsed.data.subtotal.toFixed(2));
  const razorpayFee = calculateRazorpayFee(subtotal);

  return noStore({
    ok: true,
    subtotal,
    razorpay_fee: razorpayFee,
  });
}
