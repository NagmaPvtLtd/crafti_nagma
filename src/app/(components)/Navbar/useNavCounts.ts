"use client";

import { useEffect, useState } from "react";
import axios from "axios";

/** Map of nav `href` → pending count. */
export type NavCounts = Record<string, number>;

/**
 * Loads the profile-menu counters whenever `enabled` becomes true (i.e. when
 * the desktop dropdown or the mobile menu opens), so the badges are fresh each
 * time the user looks at them.
 *
 * A 401 or network failure simply leaves the badges hidden.
 */
export function useNavCounts(enabled: boolean): NavCounts {
  const [counts, setCounts] = useState<NavCounts>({});

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;

    (async () => {
      try {
        const res = await axios.get<{ ok: true; counts: NavCounts }>(
          "/api/user/nav-counts",
        );
        if (!cancelled) setCounts(res.data.counts ?? {});
      } catch {
        /* Leave whatever was shown; a failed refresh never breaks the menu. */
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [enabled]);

  return counts;
}
