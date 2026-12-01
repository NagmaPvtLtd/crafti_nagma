import type { routing } from "./routing";

/**
 * Typed messages + locale: using a wrong key or an unknown locale becomes a
 * TypeScript error instead of a broken label in production.
 */
declare module "next-intl" {
  interface Config {
    Locale: (typeof routing.locales)[number];
    Messages: typeof import("./messages/en.json");
  }
}
