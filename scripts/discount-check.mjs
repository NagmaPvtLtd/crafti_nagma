import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { loadServerModule } from "./lib/loadServerModule.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const money = await loadServerModule(path.join(root, "src/utils/Discount/money.util.ts"));
const invoice = await loadServerModule(path.join(root, "src/utils/Order/orderInvoice.util.ts"));
const apply = await loadServerModule(path.join(root, "src/utils/Discount/applyDiscount.util.ts"));
const conditions = await loadServerModule(path.join(root, "src/utils/Discount/conditionCheckers.util.ts"));
const constants = await loadServerModule(path.join(root, "src/utils/Discount/discount.constants.ts"));
const redemption = await loadServerModule(path.join(root, "src/utils/Discount/discountRedemption.util.ts"));

const { parseDecimalToPaise, paiseToRupeesDecimal, calculateRazorpayFeePaise } = money.module;
const { applyDiscount, hasDiscountEffect } = apply.module;
const { validateDiscountConditions, evaluateDiscountConditions, DISCOUNT_CONDITION_CHECKERS } = conditions.module;
const { USAGE_COUNTED_STATUSES, MIN_PAYABLE_PAISE } = constants.module;
const { canTransitionRedemption } = redemption.module;

let failed = 0;
function check(name, fn) {
  try {
    fn();
    console.log(`ok - ${name}`);
  } catch (err) {
    failed += 1;
    console.log(`FAIL - ${name}`);
    console.log(err);
  }
}
async function checkAsync(name, fn) {
  try {
    await fn();
    console.log(`ok - ${name}`);
  } catch (err) {
    failed += 1;
    console.log(`FAIL - ${name}`);
    console.log(err);
  }
}

check("money conversion parses decimal strings to paise", () => {
  assert.equal(parseDecimalToPaise("599.00"), 59900);
  assert.equal(parseDecimalToPaise("0.01"), 1);
  assert.equal(parseDecimalToPaise("19.99"), 1999);
  assert.equal(parseDecimalToPaise("1234.56"), 123456);
  assert.equal(parseDecimalToPaise(599), 59900);
  assert.equal(paiseToRupeesDecimal(59900), "599.00");
  assert.equal(paiseToRupeesDecimal(1999), "19.99");
  assert.equal(paiseToRupeesDecimal(parseDecimalToPaise("12345678.99")), "12345678.99");
});

check("razorpay fee matches integer math and legacy function", () => {
  assert.equal(calculateRazorpayFeePaise(1000000), 23600);
  assert.equal(calculateRazorpayFeePaise(59900), 1414);
  assert.equal(calculateRazorpayFeePaise(100), 2);
  assert.equal(calculateRazorpayFeePaise(0), 0);
  for (const base of [0, 1, 100, 599, 1234.56, 10000, 25000, 99999]) {
    assert.equal(
      Number(invoice.module.calculateRazorpayFee(base).toFixed(2)),
      Number(paiseToRupeesDecimal(calculateRazorpayFeePaise(parseDecimalToPaise(base)))),
    );
  }
});

check("SAVE10 percent discount and cap", () => {
  const discount = { appliesTo: "items_subtotal", valueType: "percent", value: 1000, maxDiscountPaise: 20000 };
  assert.equal(applyDiscount({ itemsSubtotalPaise: 150000, deliveryFeePaise: 0, discount }).itemsDiscountPaise, 15000);
  const capped = applyDiscount({ itemsSubtotalPaise: 300000, deliveryFeePaise: 0, discount });
  assert.equal(capped.itemsDiscountPaise, 20000);
  const small = applyDiscount({ itemsSubtotalPaise: 100, deliveryFeePaise: 0, discount: { ...discount, maxDiscountPaise: null } });
  assert.equal(small.itemsDiscountPaise, 10);
});

check("FREESHIP599 delivery discount and zero effect", () => {
  const discount = { appliesTo: "delivery_fee", valueType: "percent", value: 10000, maxDiscountPaise: null };
  const free = applyDiscount({ itemsSubtotalPaise: 59900, deliveryFeePaise: 4900, discount });
  assert.equal(free.deliveryDiscountPaise, 4900);
  assert.equal(free.totalBeforeFeePaise, 59900);
  assert.equal(free.grandTotalPaise, 59900 + calculateRazorpayFeePaise(59900));
  const zero = applyDiscount({ itemsSubtotalPaise: 59900, deliveryFeePaise: 0, discount });
  assert.equal(zero.deliveryDiscountPaise, 0);
  assert.equal(hasDiscountEffect(zero), false);
});

check("flat discount never exceeds component", () => {
  const pricing = applyDiscount({
    itemsSubtotalPaise: 10000,
    deliveryFeePaise: 4900,
    discount: { appliesTo: "delivery_fee", valueType: "flat", value: 50000, maxDiscountPaise: null },
  });
  assert.equal(pricing.deliveryDiscountPaise, 4900);
  assert.equal(pricing.deliveryFeePaise, 4900);
});

check("percent never exceeds component and floors correctly", () => {
  const full = applyDiscount({
    itemsSubtotalPaise: 12345,
    deliveryFeePaise: 0,
    discount: { appliesTo: "items_subtotal", valueType: "percent", value: 10000, maxDiscountPaise: null },
  });
  assert.equal(full.itemsDiscountPaise, 12345);
  const floored = applyDiscount({
    itemsSubtotalPaise: 9999,
    deliveryFeePaise: 0,
    discount: { appliesTo: "items_subtotal", valueType: "percent", value: 9999, maxDiscountPaise: null },
  });
  assert.equal(floored.itemsDiscountPaise, 9998);
});

check("calculation order keeps fee on reduced pre-fee total", () => {
  const items = applyDiscount({
    itemsSubtotalPaise: 150000,
    deliveryFeePaise: 4900,
    extraChargesPaise: 2000,
    discount: { appliesTo: "items_subtotal", valueType: "percent", value: 1000, maxDiscountPaise: null },
  });
  const totalBefore = 150000 + 4900 + 2000 - 15000;
  assert.equal(items.totalBeforeFeePaise, totalBefore);
  assert.equal(items.razorpayFeeGrossPaise, calculateRazorpayFeePaise(totalBefore));
  assert.equal(items.grandTotalPaise, totalBefore + items.razorpayFeeGrossPaise);

  const fee = applyDiscount({
    itemsSubtotalPaise: 150000,
    deliveryFeePaise: 4900,
    extraChargesPaise: 2000,
    discount: { appliesTo: "razorpay_fee", valueType: "percent", value: 5000, maxDiscountPaise: null },
  });
  assert.equal(fee.razorpayFeeGrossPaise, calculateRazorpayFeePaise(156900));
  assert.equal(fee.razorpayFeeDiscountPaise, Math.floor(fee.razorpayFeeGrossPaise * 5000 / 10000));
  assert.equal(fee.razorpayFeeNetPaise, fee.razorpayFeeGrossPaise - fee.razorpayFeeDiscountPaise);
  assert.equal(fee.grandTotalPaise, 156900 + fee.razorpayFeeNetPaise);
  assert.equal(fee.extraChargesPaise, 2000);
});

check("grand total cases and fee cap", () => {
  const delivery = applyDiscount({
    itemsSubtotalPaise: 59900,
    deliveryFeePaise: 4900,
    discount: { appliesTo: "delivery_fee", valueType: "flat", value: 4900, maxDiscountPaise: null },
  });
  assert.equal(delivery.grandTotalPaise, 59900 + calculateRazorpayFeePaise(59900));
  const feeFull = applyDiscount({
    itemsSubtotalPaise: 10000,
    deliveryFeePaise: 0,
    discount: { appliesTo: "razorpay_fee", valueType: "percent", value: 10000, maxDiscountPaise: null },
  });
  assert.equal(feeFull.razorpayFeeDiscountPaise, feeFull.razorpayFeeGrossPaise);
  assert.equal(feeFull.razorpayFeeNetPaise, 0);
  assert.equal(feeFull.grandTotalPaise, 10000);
  const none = applyDiscount({ itemsSubtotalPaise: 12345, deliveryFeePaise: 4900, discount: null });
  assert.equal(none.appliedDiscountPaise, 0);
  assert.equal(none.appliedComponent, null);
});

check("zero-effect detection and payable floor constant", () => {
  const zeroItems = applyDiscount({
    itemsSubtotalPaise: 0,
    deliveryFeePaise: 4900,
    discount: { appliesTo: "items_subtotal", valueType: "flat", value: 1000, maxDiscountPaise: null },
  });
  assert.equal(hasDiscountEffect(zeroItems), false);
  const zeroFee = applyDiscount({
    itemsSubtotalPaise: 0,
    deliveryFeePaise: 0,
    discount: { appliesTo: "razorpay_fee", valueType: "flat", value: 100, maxDiscountPaise: null },
  });
  assert.equal(hasDiscountEffect(zeroFee), false);
  const low = applyDiscount({
    itemsSubtotalPaise: 100,
    deliveryFeePaise: 0,
    discount: { appliesTo: "items_subtotal", valueType: "percent", value: 10000, maxDiscountPaise: null },
  });
  assert.equal(low.grandTotalPaise < MIN_PAYABLE_PAISE, true);
});

check("condition validation rejects unknown keys and wrong types", () => {
  assert.equal(validateDiscountConditions({}).ok, true);
  assert.equal(validateDiscountConditions({ unknownKey: true }).ok, false);
  assert.equal(validateDiscountConditions({ newUserOnly: "yes" }).ok, false);
  assert.equal(validateDiscountConditions({ minSubtotal: "59900" }).ok, false);
});

await checkAsync("condition evaluation boundaries", async () => {
  const stub = (rows) => ({ query: async () => [rows, []] });
  const base = { conn: stub([]), userId: "usr_1", deliveryFeePaise: 0, razorpayFeePaise: 0, now: "2026-12-31 00:00:00" };
  assert.equal((await evaluateDiscountConditions({}, { ...base, itemsSubtotalPaise: 0 }, { mode: "cart" })).ok, true);
  assert.equal((await evaluateDiscountConditions({ minSubtotal: 59900 }, { ...base, itemsSubtotalPaise: 59900 }, { mode: "cart" })).ok, true);
  assert.equal((await evaluateDiscountConditions({ minSubtotal: 59900 }, { ...base, itemsSubtotalPaise: 59899 }, { mode: "cart" })).ok, false);
  assert.equal((await evaluateDiscountConditions({ newUserOnly: true }, { ...base, itemsSubtotalPaise: 0, conn: stub([{ 1: 1 }]) }, { mode: "cart" })).ok, false);
  assert.equal((await evaluateDiscountConditions({ newUserOnly: true }, { ...base, itemsSubtotalPaise: 0 }, { mode: "cart" })).ok, true);
  let queried = false;
  const spy = { query: async () => { queried = true; return [[], []]; } };
  assert.equal((await evaluateDiscountConditions({ newUserOnly: false }, { ...base, itemsSubtotalPaise: 0, conn: spy }, { mode: "cart" })).ok, true);
  assert.equal(queried, false);
  assert.equal(DISCOUNT_CONDITION_CHECKERS.newUserOnly.reevaluateOnOrderEdit, false);
  assert.equal((await evaluateDiscountConditions({ newUserOnly: true, minSubtotal: 1000 }, { ...base, itemsSubtotalPaise: 500, conn: stub([{ 1: 1 }]) }, { mode: "order_edit" })).ok, false);
  assert.equal((await evaluateDiscountConditions({ newUserOnly: true, minSubtotal: 1000 }, { ...base, itemsSubtotalPaise: 1000, conn: stub([{ 1: 1 }]) }, { mode: "order_edit" })).ok, true);
});

check("redemption state machine transitions", () => {
  assert.equal(canTransitionRedemption(null, "reserved"), true);
  assert.equal(canTransitionRedemption("reserved", "redeemed"), true);
  assert.equal(canTransitionRedemption("reserved", "released"), true);
  assert.equal(canTransitionRedemption("redeemed", "refunded"), true);
  assert.equal(canTransitionRedemption("released", "redeemed"), false);
  assert.equal(canTransitionRedemption("refunded", "redeemed"), false);
  assert.equal(canTransitionRedemption("reserved", "refunded"), false);
  assert.equal(canTransitionRedemption("redeemed", "released"), false);
});

check("usage counted statuses include only redeemed", () => {
  assert.deepEqual([...USAGE_COUNTED_STATUSES], ["redeemed"]);
  assert.equal(USAGE_COUNTED_STATUSES.includes("reserved"), false);
  assert.equal(USAGE_COUNTED_STATUSES.includes("refunded"), false);
  assert.equal(USAGE_COUNTED_STATUSES.includes("released"), false);
});

if (failed > 0) {
  console.log(`\n${failed} check(s) failed`);
  process.exit(1);
}
console.log("\nAll discount checks passed");
