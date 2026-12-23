"use client";

import Image from "next/image";
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { signOut } from "next-auth/react";
import {
  ChevronDown,
  Languages,
  LogOut,
  Menu,
  Search,
  ShoppingBag,
  ShoppingCart,
  User,
  X,
} from "lucide-react";
import { SessionUserClient } from "../../../types/User/JWT.types";
import {
  LOCALE_SCOPED_PREFIXES,
  Link,
  routing,
  usePathname,
  useRouter,
} from "../../../i18n/routing";
import CartBadge from "./CartBadge";
import CountBadge from "./CountBadge";
import { useNavCounts } from "./useNavCounts";
import NotificationBell from "./NotificationBell";
import NavSettingsSearch from "./NavSettingsSearch";
import ThemeSwitcher from "./ThemeSwitcher";
import {
  getSectionsForRole,
  GUEST_LINKS,
  isStaffRole,
  type NavLink,
} from "./navLinks";
import CraftiNagmaPNG from "../../../assets/images/logo_png_v1.png";
import { SectionDivider } from "../utils/SectionDiv";
import UserAvatar from "../utils/UserAvatar";
import SearchCountdownButton from "../utils/SearchCountdownButton";

type Props = { user: SessionUserClient | null };

const MOBILE_BREAKPOINT = 640;

function isActiveLink(pathname: string, link: NavLink): boolean {
  if (link.exact) return pathname === link.href;
  return pathname === link.href || pathname.startsWith(link.href + "/");
}

export default function NavbarClient({ user }: Props) {
  const pathname = usePathname();
  const router = useRouter();
  const menu = useTranslations("menu");
  const nav = useTranslations("nav");
  const locale = useLocale();

  const [searchValue, setSearchValue] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const [navQuery, setNavQuery] = useState("");

  const userMenuRef = useRef<HTMLDivElement>(null);

  /* Badges are fetched fresh every time either menu opens. */
  const menuOpen = userMenuOpen || mobileOpen;
  const navCounts = useNavCounts(Boolean(user) && menuOpen);

  useEffect(() => {
    const mq = window.matchMedia(`(max-width: ${MOBILE_BREAKPOINT - 1}px)`);
    const update = () => setIsMobile(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    const load = () => {
      setSearchOpen(false);
      setMobileOpen(false);
      setUserMenuOpen(false);
      setNavQuery("");
    };
    load();
  }, [pathname]);

  useEffect(() => {
    if (!userMenuOpen) return;
    function onClick(e: MouseEvent) {
      if (
        userMenuRef.current &&
        !userMenuRef.current.contains(e.target as Node)
      ) {
        setUserMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [userMenuOpen]);

  useEffect(() => {
    document.body.style.overflow = mobileOpen ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [mobileOpen]);

  /*
   * The results page owns its query: it has its own bar, and a second one up
   * here could push a term the page then overwrote with its older one. So on
   * /search the navbar shows no search at all — desktop or mobile.
   */
  const searchPage = pathname === "/search" || pathname.startsWith("/search/");

  const sections = user ? getSectionsForRole(user.role) : [];
  const canSearchSettings = user ? isStaffRole(user.role) : false;

  const submitSearch = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      const q = searchValue.trim();
      if (!q) return;
      router.push(`/search?q=${encodeURIComponent(q)}`);
      setSearchOpen(false);
      setSearchValue("");
    },
    [router, searchValue],
  );

  /**
   * Flips the storefront language with a FULL page load: the cookie is set
   * here, then the browser navigates to the same path in the other locale.
   * A hard refresh guarantees every server-rendered string — metadata,
   * layouts, provider — re-renders in the chosen language, instead of
   * relying on client-side patches.
   */
  function switchLocale() {
    const next = locale === "hi" ? routing.defaultLocale : "hi";
    document.cookie = `NEXT_LOCALE=${next}; path=/; max-age=${
      60 * 60 * 24 * 365
    }; samesite=lax`;
    const query = typeof window !== "undefined" ? window.location.search : "";
    const target =
      next === routing.defaultLocale ? pathname : `/${next}${pathname}`;
    // Absolute URL keeps this a browser-level navigation: the new locale has
    // to reach the server (see the comment above).
    window.location.assign(
      new URL(`${target}${query}`, window.location.origin).toString(),
    );
  }

  /*
   * Pausing after typing searches for them: the ring around the Enter key
   * drains for SEARCH_DEBOUNCE_MS and runs this the moment it closes.
   */
  const runSearch = useCallback(() => {
    const q = searchValue.trim();
    if (!q) return;
    router.push(`/search?q=${encodeURIComponent(q)}`);
    setSearchOpen(false);
    setSearchValue("");
  }, [router, searchValue]);

  function handleSignIn() {
    /* Return to the page the visitor was reading, not to the home page. */
    const back = `${pathname}${window.location.search}`;
    router.push(`/login?callbackUrl=${encodeURIComponent(back)}`);
  }

  /**
   * Signs out of every surface at once. The wishlist store keeps the saved ids
   * in memory, so it is told to forget them before NextAuth redirects -
   * otherwise the next visitor on this tab would see the previous shopper's
   * hearts.
   */
  function handleSignOut() {
    window.dispatchEvent(new CustomEvent("wishlist:reset"));
    /* Tell Google One Tap not to auto-select this account after sign-out. */
    window.google?.accounts?.id?.disableAutoSelect?.();
    signOut({ callbackUrl: "/" });
  }

  function handleProfileClick() {
    if (isMobile) {
      setUserMenuOpen(false);
      setMobileOpen((v) => !v);
    } else {
      setUserMenuOpen((v) => !v);
    }
  }

  return (
    <>
      {/* Sits below the promo strip when one is on screen; `0px` otherwise. */}
      <header className="sticky top-(--promo-bar-height,0px) z-40 border-b border-white/60 dark:border-stone-700/60 bg-white dark:bg-stone-900 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4">
          <Link href="/" aria-label="Home" className="shrink-0">
            <Image
              src={CraftiNagmaPNG}
              alt="Crafti Nagma"
              width={140}
              height={36}
              priority
              loading={"eager"}
              className="h-8 w-auto object-contain dark:brightness-0 dark:invert"
            />
          </Link>

          {!searchPage && (
            <form
              onSubmit={submitSearch}
              className="hidden flex-1 items-center justify-center md:flex"
            >
              <div className="relative w-full max-w-xl">
                <Search
                  size={15}
                  className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-stone-400 dark:text-stone-500"
                />
                <input
                  type="search"
                  value={searchValue}
                  onChange={(e) => setSearchValue(e.target.value)}
                  placeholder={menu("searchPlaceholder")}
                  className="w-full rounded-full border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-800/60 py-2 pr-11 pl-10 text-sm text-stone-900 dark:text-stone-100 transition outline-none placeholder:text-stone-400 dark:placeholder:text-stone-500 focus:border-rose-300 dark:focus:border-rose-500/40 focus:bg-white dark:focus:bg-stone-800 focus:ring-2 focus:ring-rose-100 dark:focus:ring-rose-500/20"
                />
                <SearchCountdownButton
                  value={searchValue}
                  active={searchValue.trim().length > 0}
                  onComplete={runSearch}
                  label={nav("search")}
                  title="Search (Enter)"
                  size={15}
                  className="absolute top-1/2 right-2 -translate-y-1/2"
                />
              </div>
            </form>
          )}

          <div className="flex shrink-0 items-center gap-1">
            {!searchPage && (
              <IconButton
                label={nav("search")}
                onClick={() => setSearchOpen((v) => !v)}
                className="md:hidden"
              >
                <Search size={18} />
              </IconButton>
            )}

            <RightLink
              href="/collections"
              label={nav("collections")}
              active={pathname.startsWith("/collections")}
            >
              <ShoppingBag size={16} />
              <span className="hidden sm:inline">{nav("collections")}</span>
            </RightLink>

            {/* One-tap language toggle, sat just left of the bell. The label
                is only for screen readers and the hover tooltip — the button
                itself stays a bare icon, no text. */}
            {isLocaleScopedPath(pathname) && (
              <span className="hidden sm:flex">
                <IconButton
                  label={`${nav("language")}: ${
                    locale === "hi" ? "English" : "हिंदी"
                  }`}
                  onClick={switchLocale}
                >
                  <Languages size={17} />
                </IconButton>
              </span>
            )}

            {user && <NotificationBell />}

            {user ? (
              <div className="relative" ref={userMenuRef}>
                <button
                  type="button"
                  onClick={handleProfileClick}
                  aria-haspopup={isMobile ? "dialog" : "menu"}
                  aria-expanded={isMobile ? mobileOpen : userMenuOpen}
                  className="flex cursor-pointer items-center gap-1.5 rounded-full p-0.5 pr-2 transition hover:bg-rose-50/60 dark:hover:bg-rose-500/10"
                >
                  <UserAvatar name={user.name} image={user.image} size={30} />
                  <ChevronDown
                    size={13}
                    className={`hidden text-stone-400 dark:text-stone-500 transition-transform sm:block ${
                      !isMobile && userMenuOpen ? "rotate-180" : ""
                    }`}
                  />
                </button>

                {!isMobile && userMenuOpen && (
                  <div
                    role="menu"
                    className="absolute top-full right-0 mt-2 max-h-[70vh] w-64 max-w-[calc(100vw-2rem)] overflow-y-auto rounded-2xl border border-white/60 dark:border-stone-700/60 bg-white/95 dark:bg-stone-900/95 shadow-xl shadow-rose-100/40 dark:shadow-black/40 backdrop-blur-md"
                  >
                    <div className="border-b border-stone-100 dark:border-stone-800 px-4 py-3">
                      <p className="truncate text-sm font-medium text-stone-900 dark:text-stone-100">
                        {user.name}
                      </p>
                      <p className="mt-0.5 truncate text-xs text-stone-500 dark:text-stone-400">
                        {user.email}
                      </p>
                    </div>

                    {canSearchSettings && (
                      <NavSettingsSearch
                        sections={sections}
                        query={navQuery}
                        onQueryChange={setNavQuery}
                        onNavigate={() => {
                          setUserMenuOpen(false);
                          setNavQuery("");
                        }}
                      />
                    )}

                    {(!canSearchSettings || navQuery.trim().length === 0) && (
                      <div className="pb-1.5 bg-white/60 dark:bg-stone-900/60">
                        {sections.map((section, idx) => (
                          <div key={idx}>
                            {section.label && (
                              <p
                                className={`${
                                  idx === 0 ? "mt-1" : "mt-2"
                                } mb-1 px-4 text-[10px] font-semibold tracking-wider text-rose-400 uppercase`}
                              >
                                {section.labelKey
                                  ? menu(section.labelKey)
                                  : section.label}
                              </p>
                            )}
                            {section.links.map((link) => (
                              <MenuItem
                                key={link.href}
                                href={link.href}
                                icon={link.icon}
                                active={isActiveLink(pathname, link)}
                                count={navCounts[link.href]}
                              >
                                {link.labelKey
                                  ? menu(link.labelKey)
                                  : link.label}
                              </MenuItem>
                            ))}
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Theme switch sits above the language switch on desktop. */}
                    <ThemeSwitcher variant="dropdown" />

                    {/* Language switch lives here on desktop — inside the
                        profile dropdown, never as a navbar button. */}
                    {isLocaleScopedPath(pathname) && (
                      <button
                        type="button"
                        onClick={switchLocale}
                        className="flex w-full cursor-pointer items-center gap-2.5 border-t border-stone-100 dark:border-stone-800 px-4 py-2.5 text-sm text-stone-700 dark:text-stone-200 transition hover:bg-rose-50/60 dark:hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400"
                      >
                        <Languages
                          size={15}
                          className="shrink-0 text-stone-400 dark:text-stone-500"
                        />
                        <span>{nav("language")}</span>
                        <span className="ml-auto font-medium">
                          {locale === "hi" ? "English" : "हिंदी"}
                        </span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={handleSignOut}
                      className="flex w-full cursor-pointer items-center gap-2 border-t border-stone-100 dark:border-stone-800 px-4 py-2.5 text-sm text-rose-600 dark:text-rose-400 transition hover:bg-rose-50 dark:hover:bg-rose-500/10"
                    >
                      <LogOut size={16} />
                      {menu("logout")}
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <button
                type="button"
                onClick={handleSignIn}
                aria-label={nav("login")}
                title={nav("login")}
                className="ml-1 flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-rose-200 dark:border-rose-500/30 bg-rose-50/70 dark:bg-rose-500/10 text-rose-600 dark:text-rose-400 transition hover:border-rose-300 dark:hover:border-rose-500/40 hover:bg-rose-100 dark:hover:bg-rose-500/15 active:scale-[0.98]"
              >
                <User size={17} />
              </button>
            )}

            <RightLink
              href="/cart"
              label={nav("cart")}
              active={pathname.startsWith("/cart")}
            >
              <ShoppingCart size={18} />
              <span className="hidden sm:inline">{nav("cart")}</span>
              <CartBadge />
            </RightLink>

            <IconButton
              label={mobileOpen ? menu("closeMenu") : menu("openMenu")}
              onClick={() => setMobileOpen((v) => !v)}
              className="sm:hidden"
            >
              {mobileOpen ? <X size={18} /> : <Menu size={18} />}
            </IconButton>
          </div>
        </div>

        {!searchPage && (
          <form
            onSubmit={submitSearch}
            className={`overflow-hidden border-t border-white/60 dark:border-stone-700/60 transition-all duration-200 md:hidden ${
              searchOpen ? "max-h-20 opacity-100" : "max-h-0 opacity-0"
            }`}
          >
            <div className="mx-auto max-w-7xl px-4 py-2">
              <div className="relative">
                <Search
                  size={15}
                  className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-stone-400 dark:text-stone-500"
                />
                <input
                  autoFocus={searchOpen}
                  type="search"
                  value={searchValue}
                  onChange={(e) => setSearchValue(e.target.value)}
                  placeholder={menu("searchPlaceholderShort")}
                  className="w-full rounded-full border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-800/60 py-2 pr-11 pl-10 text-sm text-stone-900 dark:text-stone-100 outline-none placeholder:text-stone-400 dark:placeholder:text-stone-500 focus:border-rose-300 dark:focus:border-rose-500/40 focus:bg-white dark:focus:bg-stone-800 focus:ring-2 focus:ring-rose-100 dark:focus:ring-rose-500/20"
                />
                <SearchCountdownButton
                  value={searchValue}
                  active={searchValue.trim().length > 0}
                  onComplete={runSearch}
                  label={nav("search")}
                  title="Search (Enter)"
                  size={15}
                  className="absolute top-1/2 right-2 -translate-y-1/2"
                />
              </div>
            </div>
          </form>
        )}
      </header>

      <div
        className={`fixed inset-x-0 top-[calc(4rem+var(--promo-bar-height,0px))] bottom-0 z-30 overflow-x-hidden overflow-y-auto bg-white dark:bg-stone-900 transition-all duration-200 sm:hidden ${
          mobileOpen
            ? "visible translate-y-0 opacity-100"
            : "pointer-events-none invisible -translate-y-2 opacity-0"
        }`}
        role="dialog"
        aria-modal="true"
      >
        <div
          aria-hidden
          className="pointer-events-none absolute -top-24 -left-24 h-64 w-64 rounded-full bg-rose-200/40 dark:bg-rose-500/20 blur-3xl"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -bottom-24 -right-24 h-64 w-64 rounded-full bg-rose-100/60 dark:bg-rose-500/15 blur-3xl"
        />

        <nav className="relative mx-auto flex max-w-7xl flex-col gap-5 p-4 pb-24 ">
          {user && (
            <div className="relative flex items-center gap-3 overflow-hidden rounded-2xl border border-white/60 dark:border-stone-700/60 bg-white/85 dark:bg-stone-900/85 px-3 py-3 backdrop-blur-sm">
              <div
                aria-hidden
                className="pointer-events-none absolute -top-8 -right-8 h-20 w-20 rounded-full bg-rose-200/50 dark:bg-rose-500/20 blur-2xl"
              />
              <UserAvatar name={user.name} image={user.image} size={40} />
              <div className="relative min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-stone-900 dark:text-stone-100">
                  {user.name}
                </p>
                <p className="truncate text-xs text-stone-500 dark:text-stone-400">{user.email}</p>
              </div>
            </div>
          )}

          <SectionDivider size={11} />

          {user && canSearchSettings && (
            <>
              <NavSettingsSearch
                sections={sections}
                query={navQuery}
                onQueryChange={setNavQuery}
                onNavigate={() => {
                  setMobileOpen(false);
                  setNavQuery("");
                }}
              />
              <SectionDivider size={11} />
            </>
          )}

          {user ? (
            (!canSearchSettings || navQuery.trim().length === 0) &&
            sections.map((section, idx) => {
              return (
                <div key={idx}>
                  {section.label && (
                    <p className="mb-1.5 px-3 text-[10px] font-semibold tracking-wider text-rose-400 uppercase">
                      {section.labelKey
                        ? menu(section.labelKey)
                        : section.label}
                    </p>
                  )}
                  <div className="space-y-0.5">
                    {section.links.map((link) => (
                      <MobileLink
                        key={link.href}
                        href={link.href}
                        onClose={() => setMobileOpen(false)}
                        icon={link.icon}
                        count={navCounts[link.href]}
                      >
                        {link.labelKey ? menu(link.labelKey) : link.label}
                      </MobileLink>
                    ))}
                  </div>
                </div>
              );
            })
          ) : (
            <div className="space-y-0.5">
              {GUEST_LINKS.map((link) => (
                <MobileLink
                  key={link.href}
                  href={link.href}
                  onClose={() => setMobileOpen(false)}
                  icon={link.icon}
                >
                  {link.labelKey ? menu(link.labelKey) : link.label}
                </MobileLink>
              ))}
            </div>
          )}

          <ThemeSwitcher variant="mobile" />

          <LanguageSwitcher
            locale={locale}
            visible={isLocaleScopedPath(pathname)}
            onSwitch={switchLocale}
          />

          <div className="mt-2">
            {user ? (
              <button
                type="button"
                onClick={handleSignOut}
                className="flex w-full cursor-pointer items-center gap-3 rounded-lg border border-rose-200 dark:border-rose-500/30 bg-rose-50/60 dark:bg-rose-500/10 px-3 py-3 text-sm text-rose-600 dark:text-rose-400 transition hover:bg-rose-100 dark:hover:bg-rose-500/15"
              >
                <LogOut size={16} />
                {menu("logout")}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setMobileOpen(false);
                  handleSignIn();
                }}
                className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-rose-500 px-3 py-3 text-sm font-medium text-white shadow-sm shadow-rose-500/25 transition hover:bg-rose-600 active:scale-[0.98]"
              >
                <User size={16} />
                {menu("login")}
              </button>
            )}
          </div>

          <SectionDivider className="mt-2" size={11} />
        </nav>
      </div>
    </>
  );
}

/* The storefront lives under [locale]; outside it (studio, admin, login)
   locale URLs do not exist, so the switcher would 404. */
function isLocaleScopedPath(pathname: string): boolean {
  return (
    pathname === "/" ||
    LOCALE_SCOPED_PREFIXES.some(
      (prefix: string) =>
        pathname === prefix || pathname.startsWith(prefix + "/"),
    )
  );
}

/* Mobile only: a full-width row inside the hamburger menu — the compact
   navbar pill is gone, desktop keeps the switch inside the profile menu. */
function LanguageSwitcher({
  locale,
  visible,
  onSwitch,
}: {
  locale: string;
  visible: boolean;
  onSwitch: () => void;
}) {
  if (!visible) return null;

  const nextLabel = locale === "hi" ? "English" : "हिंदी";

  return (
    <button
      type="button"
      onClick={onSwitch}
      className="flex w-full cursor-pointer items-center gap-3 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-3 py-2.5 text-sm text-stone-700 dark:text-stone-200 transition hover:border-rose-200 dark:hover:border-rose-500/30 hover:bg-rose-50/60 dark:hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400"
    >
      <Languages size={16} className="shrink-0" />
      <span className="font-medium">{nextLabel}</span>
    </button>
  );
}

function IconButton({
  label,
  onClick,
  className = "",
  children,
}: {
  label: string;
  onClick: () => void;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={`flex h-9 w-9 cursor-pointer items-center justify-center rounded-full text-stone-600 dark:text-stone-300 transition hover:bg-rose-50/60 dark:hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400 ${className}`}
    >
      {children}
    </button>
  );
}

function RightLink({
  href,
  label,
  active,
  className = "",
  children,
}: {
  href: string;
  label: string;
  active: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      aria-label={label}
      className={`flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-medium transition ${
        active
          ? "bg-rose-50/70 dark:bg-rose-500/10 text-rose-600 dark:text-rose-400"
          : "text-stone-600 dark:text-stone-300 hover:bg-rose-50/60 dark:hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400"
      } ${className}`}
    >
      {children}
    </Link>
  );
}

function MenuItem({
  href,
  icon: Icon,
  active = false,
  count,
  children,
}: {
  href: string;
  icon?: React.ElementType;
  active?: boolean;
  count?: number;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      className={`flex items-center gap-2.5 px-4 py-2 text-sm transition ${
        active
          ? "bg-rose-50/70 dark:bg-rose-500/10 text-rose-600 dark:text-rose-400"
          : "text-stone-700 dark:text-stone-200 hover:bg-rose-50/60 dark:hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400"
      }`}
    >
      {Icon && <Icon size={15} className="shrink-0 text-stone-400 dark:text-stone-500" />}
      <span className="min-w-0 flex-1 truncate">{children}</span>
      <CountBadge count={count} />
    </Link>
  );
}

function MobileLink({
  href,
  onClose,
  icon: Icon,
  count,
  children,
}: {
  href: string;
  onClose: () => void;
  icon?: React.ElementType;
  count?: number;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      onClick={onClose}
      className="flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm text-stone-700 dark:text-stone-200 transition hover:bg-rose-50/60 dark:hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400"
    >
      {Icon && <Icon size={16} className="shrink-0" />}
      <span className="min-w-0 flex-1 truncate">{children}</span>
      <CountBadge count={count} />
    </Link>
  );
}
