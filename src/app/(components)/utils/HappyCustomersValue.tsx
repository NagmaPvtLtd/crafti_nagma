"use client";

import AnimatedCount from "./AnimatedCount";
import { useHappyCustomers } from "./useHappyCustomers";

/**
 * The live happy-customer number, counting up to its final value.
 *
 * Shared by the landing page and the About stats, so both read the same
 * completed-orders figure instead of a copy in each locale file. While the count
 * is loading the counter slowly creeps up to 100 like an odometer on its own
 * instead of showing a spinner, then speeds up into the real figure from there.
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
      pending={!ready}
      suffix={suffix}
      className={className}
    />
  );
}
