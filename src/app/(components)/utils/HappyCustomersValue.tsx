"use client";

import SlotNumber from "./SlotNumber";
import { useHappyCustomers } from "./useHappyCustomers";

/**
 * The live happy-customer number in slot reels.
 *
 * Shared by the landing page and the About stats, so both read the same
 * `baseHappyCustomers` + completed orders instead of a copy in each locale file.
 */
export default function HappyCustomersValue({
  className,
  suffix = "+",
}: {
  className?: string;
  suffix?: string;
}) {
  const { value, ready } = useHappyCustomers();

  return (
    <SlotNumber
      value={value}
      animate={ready}
      suffix={suffix}
      className={className}
    />
  );
}
