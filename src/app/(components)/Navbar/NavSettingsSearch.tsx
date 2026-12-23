"use client";

import { useTranslations } from "next-intl";
import { Search, X } from "lucide-react";

import { Link } from "../../../i18n/routing";
import {
  NAV_SEARCH_ALIASES,
  NAV_SEARCH_CHILDREN,
  type NavSection,
} from "./navLinks";

type SearchGroup = {
  href: string;
  label: string;
  icon?: React.ElementType;
  children: { href: string; label: string }[];
};

function matchesQuery(label: string, aliases: string[], tokens: string[]) {
  const haystack = [label, ...aliases].join(" ").toLowerCase();
  return tokens.every((token) => haystack.includes(token));
}

function buildResults(
  sections: NavSection[],
  tokens: string[],
  menu: ReturnType<typeof useTranslations<"menu">>,
): SearchGroup[] {
  if (tokens.length === 0) return [];

  const groups: SearchGroup[] = [];

  for (const section of sections) {
    for (const link of section.links) {
      const label = link.labelKey ? menu(link.labelKey) : link.label;
      const children = (NAV_SEARCH_CHILDREN[link.href] ?? []).map((child) => ({
        href: child.href,
        label: child.labelKey ? menu(child.labelKey) : child.label,
      }));

      const parentMatches = matchesQuery(
        label,
        NAV_SEARCH_ALIASES[link.href] ?? [],
        tokens,
      );
      const matchedChildren = children.filter((child) =>
        matchesQuery(child.label, [], tokens),
      );

      if (!parentMatches && matchedChildren.length === 0) continue;

      groups.push({
        href: link.href,
        label,
        icon: link.icon,
        children: parentMatches ? children : matchedChildren,
      });
    }
  }

  return groups;
}

/**
 * Settings search for the profile menu. Shows matching pages at the top,
 * with nested pages indented under their parent (for example Product Studio
 * › Add a product). Works on the desktop popup and the mobile menu.
 */
export default function NavSettingsSearch({
  sections,
  query,
  onQueryChange,
  onNavigate,
}: {
  sections: NavSection[];
  query: string;
  onQueryChange: (value: string) => void;
  onNavigate: () => void;
}) {
  const menu = useTranslations("menu");
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const results = buildResults(sections, tokens, menu);

  return (
    <div className={`px-3 pt-2.5 ${tokens.length > 0 ? "pb-2.5" : "pb-1"}`}>
      <div className="relative">
        <Search
          size={13}
          className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-stone-400 dark:text-stone-500"
        />
        <input
          type="search"
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          placeholder={menu("settingsSearchPlaceholder")}
          aria-label={menu("settingsSearchPlaceholder")}
          className="w-full rounded-lg border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-800/60 py-1.5 pr-8 pl-8 text-xs text-stone-900 dark:text-stone-100 outline-none placeholder:text-stone-400 dark:placeholder:text-stone-500 focus:border-rose-300 dark:focus:border-rose-500/40 focus:bg-white dark:focus:bg-stone-800 focus:ring-2 focus:ring-rose-100 dark:focus:ring-rose-500/20"
        />
        {query && (
          <button
            type="button"
            onClick={() => onQueryChange("")}
            aria-label={menu("settingsSearchClear")}
            title={menu("settingsSearchClear")}
            className="absolute top-1/2 right-2 flex h-5 w-5 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full text-stone-400 dark:text-stone-500 transition hover:bg-rose-50 dark:hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400"
          >
            <X size={12} />
          </button>
        )}
      </div>

      {tokens.length > 0 && (
        <div className="mt-2 max-h-64 overflow-y-auto rounded-xl border border-stone-100 dark:border-stone-800 bg-white dark:bg-stone-900 p-1">
          {results.length === 0 ? (
            <p className="px-2 py-2 text-xs text-stone-500 dark:text-stone-400">
              {menu("settingsSearchEmpty")}
            </p>
          ) : (
            results.map((group) => {
              const Icon = group.icon;
              return (
                <div key={group.href}>
                  <Link
                    href={group.href}
                    onClick={onNavigate}
                    className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-stone-700 dark:text-stone-200 transition hover:bg-rose-50/60 dark:hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400"
                  >
                    {Icon && (
                      <Icon size={14} className="shrink-0 text-stone-400 dark:text-stone-500" />
                    )}
                    <span className="truncate">{group.label}</span>
                  </Link>
                  {group.children.length > 0 && (
                    <div className="space-y-0.5 pb-1 pl-7">
                      {group.children.map((child) => (
                        <Link
                          key={child.href}
                          href={child.href}
                          onClick={onNavigate}
                          className="block rounded-lg px-2 py-1.5 text-xs text-stone-600 dark:text-stone-300 transition hover:bg-rose-50/60 dark:hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400"
                        >
                          {child.label}
                        </Link>
                      ))}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
