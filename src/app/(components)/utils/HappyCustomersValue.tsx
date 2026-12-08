"use client";

import AnimatedCount from "./AnimatedCount";
import { useHappyCustomers } from "./useHappyCustomers";

/**
 * The live happy-customer number, counting up to its final value.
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
    <AnimatedCount
      value={value}
      animate={ready}
      suffix={suffix}
      className={className}
    />
  );
}
