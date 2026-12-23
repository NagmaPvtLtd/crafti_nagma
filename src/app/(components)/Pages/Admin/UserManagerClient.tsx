"use client";

import axios from "axios";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  KeyRound,
  RefreshCw,
  Search,
  ShieldCheck,
  UserCog,
  UserX,
} from "lucide-react";
import toast from "react-hot-toast";

import getApiErrorMessage from "../../../../utils/Auth/Auth.axiosErrorHelper.util";
import { formatIndianPhone } from "../../../../utils/Auth/Auth.phone.util";
import { useDebouncedValue } from "../../utils/Hooks/useDebouncedValue";
import SearchCountdownButton from "../../utils/SearchCountdownButton";
import ErrorState from "../../utils/ErrorState";
import PageWrapper from "../../utils/PageWrapper";
import ContactModal from "../../utils/ContactModal";
import ConfirmDialog from "../../utils/ConfirmDialog";
import UserAvatar from "../../utils/UserAvatar";
import { SectionDivider, SectionEyebrow } from "../../utils/SectionDiv";
import { formatDateTime } from "../../../../utils/Formator/formatDateTime.util";
import { USER_ROLES } from "../../../../utils/zod/admin/userManager.zod";
import type {
  UserRole,
  UserStatus,
} from "../../../../types/User/UserRow.types";

/* ------------------------------------------------------------------ */
/*  Constants & types                                                  */
/* ------------------------------------------------------------------ */

const BASE = "/api/admin/users";
const PAGE_LIMIT = 25;

const ROLE_LABELS: Record<UserRole, string> = {
  super_admin: "roles.superAdmin",
  admin: "roles.admin",
  manager: "roles.manager",
  customer: "roles.customer",
};

const ROLE_STYLES: Record<UserRole, string> = {
  super_admin: "border-violet-200/70 dark:border-violet-500/30 bg-violet-50 dark:bg-violet-500/10 text-violet-700 dark:text-violet-300",
  admin: "border-rose-200/70 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-300",
  manager: "border-sky-200/70 dark:border-sky-500/30 bg-sky-50 dark:bg-sky-500/10 text-sky-700 dark:text-sky-300",
  customer: "border-stone-200/70 dark:border-stone-700/70 bg-stone-50 dark:bg-stone-800/60 text-stone-600 dark:text-stone-300",
};

const STATUS_STYLES: Record<UserStatus, string> = {
  active: "border-emerald-200/70 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  inactive: "border-stone-200/70 dark:border-stone-700/70 bg-stone-50 dark:bg-stone-800/60 text-stone-600 dark:text-stone-300",
  banned: "border-rose-200/70 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-300",
};

type AdminUser = {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  role: UserRole;
  status: UserStatus;
  emailVerified: boolean;
  profileCompleted: boolean;
  image: string | null;
  hasPassword: boolean;
  createdAt: string;
};

type UsersPayload = {
  ok: true;
  generatedAt: string;
  scope: "admin" | "super_admin";
  selfId: string | null;
  query: {
    search: string;
    role: UserRole | null;
    status: UserStatus | null;
    page: number;
    limit: number;
  };
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
  users: AdminUser[];
  facets: {
    roles: { value: string; count: number }[];
    statuses: { value: string; count: number }[];
  };
};

/* ------------------------------------------------------------------ */
/*  Format helpers                                                     */
/* ------------------------------------------------------------------ */

const roleCount = (payload: UsersPayload | null, role: UserRole) =>
  payload?.facets.roles.find((row) => row.value === role)?.count ?? 0;

/* ------------------------------------------------------------------ */
/*  Page                                                               */
/* ------------------------------------------------------------------ */

export default function UserManagerClient() {
  const t = useTranslations("admin.users");
  const [data, setData] = useState<UsersPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebouncedValue(searchInput);
  const [role, setRole] = useState<UserRole | "">("");
  const [status, setStatus] = useState<UserStatus | "">("");
  const [page, setPage] = useState(1);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [statusPrompt, setStatusPrompt] = useState<{
    user: AdminUser;
    next: UserStatus;
  } | null>(null);
  const [statusSaving, setStatusSaving] = useState(false);
  const [contact, setContact] = useState<{
    phone: string;
    name: string;
  } | null>(null);

  /* The ring on the arrow and the debounce land together; Enter or a click
     runs the same search now instead of waiting the 1.5 s out. */
  useEffect(() => {
    const apply = () => setSearch(debouncedSearch.trim());
    apply();
  }, [debouncedSearch]);

  const runSearch = () => {
    setSearch(searchInput.trim());
    setPage(1);
  };

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setLoading(true);
      setError(null);
      try {
        const res = await axios.get<UsersPayload>(BASE, {
          params: {
            search: search || undefined,
            role: role || undefined,
            status: status || undefined,
            page,
            limit: PAGE_LIMIT,
          },
        });
        if (!cancelled) setData(res.data);
      } catch (err) {
        if (!cancelled) {
          setError(getApiErrorMessage(err, t("loadFailed")));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [search, role, status, page, reloadToken, t]);

  const isSuperAdmin = data?.scope === "super_admin";

  function canEdit(user: AdminUser): boolean {
    if (!data || user.id === data.selfId) return false;
    if (isSuperAdmin) return true;
    return user.role !== "admin" && user.role !== "super_admin";
  }

  async function changeRole(user: AdminUser, nextRole: UserRole) {
    if (nextRole === user.role) return;

    setSavingId(user.id);
    try {
      const res = await axios.patch<{ message?: string }>(
        `${BASE}/${user.id}`,
        { role: nextRole },
      );
      toast.success(res.data?.message ?? t("roleUpdated"));
      setReloadToken((token) => token + 1);
    } catch (err) {
      toast.error(getApiErrorMessage(err, t("roleFailed")));
    } finally {
      setSavingId(null);
    }
  }

  /**
   * Writes `users.status`. The API drops the account's `user_sessions` rows for
   * `inactive` and `banned`, so the change signs the user out on every device.
   */
  async function changeStatus(user: AdminUser, nextStatus: UserStatus) {
    if (nextStatus === user.status) return;

    setStatusSaving(true);
    try {
      const res = await axios.patch<{ message?: string }>(
        `${BASE}/${user.id}`,
        { status: nextStatus },
      );
      toast.success(res.data?.message ?? t("statusUpdated"));
      setStatusPrompt(null);
      setReloadToken((token) => token + 1);
    } catch (err) {
      toast.error(getApiErrorMessage(err, t("statusFailed")));
    } finally {
      setStatusSaving(false);
    }
  }

  /* Reactivating is safe in one click; suspending or banning signs the account
     out everywhere, so it asks first. */
  function requestStatus(user: AdminUser, nextStatus: UserStatus) {
    if (nextStatus === user.status) return;
    if (nextStatus === "active") {
      void changeStatus(user, nextStatus);
      return;
    }
    setStatusPrompt({ user, next: nextStatus });
  }

  return (
    <PageWrapper variant="content" position="fixed">
      <div className="mx-auto w-full max-w-7xl px-4 pt-6 pb-12 sm:px-6 sm:pt-10 sm:pb-16">
        {/* Below `sm` the refresh control takes its own full-width line under the
            description, so the title keeps the full width instead of fighting it. */}
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-start sm:justify-between">
          <div className="min-w-0">
            <SectionEyebrow href="/admin/dashboard">
              {t("eyebrow")}
            </SectionEyebrow>
            <h1 className="mt-2 text-2xl font-semibold tracking-tight text-stone-900 dark:text-stone-100 sm:text-3xl md:text-4xl">
              {t("title")}
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-stone-600 dark:text-stone-300">
              {t("desc")}
              {isSuperAdmin ? ` ${t("descSuper")}` : ` ${t("descAdmin")}`}
            </p>
          </div>

          {/* A labelled pill, not a lonely 3.5px icon: on a phone the icon-only
              version floated in the middle of its own line and read as stray
              glyph. The label is always there and the button sits at the end
              of whichever axis the header uses. */}
          <button
            type="button"
            onClick={() => setReloadToken((token) => token + 1)}
            disabled={loading}
            className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-rose-200/70 dark:border-rose-500/30 bg-white/70 dark:bg-stone-900/70 px-3 py-2 text-xs font-semibold text-rose-600 dark:text-rose-400 backdrop-blur-sm transition-colors hover:border-rose-300 dark:hover:border-rose-500/40 hover:bg-rose-50 dark:hover:bg-rose-500/10 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto sm:justify-start sm:rounded-full sm:py-1.5"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
            />
            <span>{t("refresh")}</span>
          </button>
        </div>

        {/* Summary + filters */}
        <div className="mt-5 rounded-2xl sm:rounded-3xl">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2 rounded-full border border-rose-200/70 dark:border-rose-500/30 bg-rose-50/60 dark:bg-rose-500/10 px-3 py-1 text-xs font-semibold text-rose-600 dark:text-rose-400">
              <UserCog className="h-3.5 w-3.5" />
              {data
                ? t("accountsCount", { count: data.pagination.total })
                : "—"}
            </div>
            <div className="flex items-center gap-2 rounded-full border border-violet-200/70 dark:border-violet-500/30 bg-violet-50/60 dark:bg-violet-500/10 px-3 py-1 text-xs font-semibold text-violet-700 dark:text-violet-300">
              <ShieldCheck className="h-3.5 w-3.5" />
              {t("superAdminCount", { count: roleCount(data, "super_admin") })}
            </div>
            <span className="text-[11px] text-stone-500 dark:text-stone-400">
              {t("adminManagerSplit", {
                admins: roleCount(data, "admin"),
                managers: roleCount(data, "manager"),
              })}
            </span>
          </div>

          <div className="mt-3 grid grid-cols-2 gap-2.5 sm:flex sm:flex-row sm:items-center">
            <form
              onSubmit={(event) => {
                event.preventDefault();
                runSearch();
              }}
              className="relative col-span-2 sm:flex-1"
            >
              <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-stone-400 dark:text-stone-500" />
              <input
                value={searchInput}
                onChange={(event) => {
                  setSearchInput(event.target.value);
                  setPage(1);
                }}
                placeholder={t("searchPlaceholder")}
                aria-label={t("searchAria")}
                className="w-full rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 py-2 pr-12 pl-9 text-xs text-stone-900 dark:text-stone-100 placeholder:text-stone-400 dark:placeholder:text-stone-500 transition-colors focus:border-rose-300 dark:focus:border-rose-500/40 focus:outline-none focus:ring-1 focus:ring-rose-300 dark:focus:ring-rose-500/40"
              />
              <SearchCountdownButton
                value={searchInput}
                active={
                  searchInput.trim().length > 0 && searchInput.trim() !== search
                }
                onComplete={runSearch}
                label={t("searchAria")}
                title={t("searchTitle")}
                size={14}
                className="absolute top-1/2 right-2 -translate-y-1/2"
              />
            </form>

            <select
              value={role}
              onChange={(event) => {
                setRole(event.target.value as UserRole | "");
                setPage(1);
              }}
              aria-label={t("filterRole")}
              className="w-full cursor-pointer rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-2.5 py-2 text-xs text-stone-700 dark:text-stone-200 transition-colors focus:border-rose-300 dark:focus:border-rose-500/40 focus:outline-none focus:ring-1 focus:ring-rose-300 dark:focus:ring-rose-500/40 sm:w-auto"
            >
              <option value="">{t("allRoles")}</option>
              {USER_ROLES.map((value) => (
                <option key={value} value={value}>
                  {t(ROLE_LABELS[value])}
                </option>
              ))}
            </select>

            <select
              value={status}
              onChange={(event) => {
                setStatus(event.target.value as UserStatus | "");
                setPage(1);
              }}
              aria-label={t("filterStatus")}
              className="w-full cursor-pointer rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-2.5 py-2 text-xs text-stone-700 dark:text-stone-200 transition-colors focus:border-rose-300 dark:focus:border-rose-500/40 focus:outline-none focus:ring-1 focus:ring-rose-300 dark:focus:ring-rose-500/40 sm:w-auto"
            >
              <option value="">{t("allStatuses")}</option>
              <option value="active">{t("status.active")}</option>
              <option value="inactive">{t("status.inactive")}</option>
              <option value="banned">{t("status.banned")}</option>
            </select>
          </div>
        </div>

        <SectionDivider className="my-6" size={11} />

        {loading && !data && <ListSkeleton />}

        {error && !loading && (
          <ErrorState
            title={t("errorTitle")}
            message={error}
            onRetry={() => setReloadToken((token) => token + 1)}
          />
        )}

        {data && !error && (
          <div className="space-y-3">
            <div className="flex items-center justify-between px-1 text-xs text-stone-500 dark:text-stone-400">
              <span>
                {data.pagination.total === 0
                  ? t("noAccounts")
                  : t("accountCount", { count: data.pagination.total })}
              </span>
              <span>
                {t("pageOf", {
                  page: data.pagination.page,
                  total: data.pagination.totalPages,
                })}
              </span>
            </div>

            {data.users.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-rose-200 dark:border-rose-500/30 bg-white/70 dark:bg-stone-900/70 px-6 py-14 text-center backdrop-blur-sm sm:rounded-3xl">
                <span className="flex h-12 w-12 items-center justify-center rounded-full border border-rose-200/70 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 text-rose-400">
                  <UserX className="h-5 w-5" />
                </span>
                <h3 className="mt-3 text-sm font-semibold text-stone-900 dark:text-stone-100">
                  {t("emptyTitle")}
                </h3>
                <p className="mt-1 max-w-sm text-xs leading-relaxed text-stone-600 dark:text-stone-300">
                  {t("emptyBody")}
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-stone-100 dark:divide-stone-800 overflow-hidden rounded-2xl border border-white/60 dark:border-stone-700/60 bg-white/85 dark:bg-stone-900/85 backdrop-blur-sm sm:rounded-3xl">
                {data.users.map((user) => {
                  const editable = canEdit(user);
                  const busy = savingId === user.id;

                  return (
                    <li
                      key={user.id}
                      className="grid grid-cols-1 gap-1.5 px-3 py-3.5 sm:grid-cols-[1.5fr_1fr_auto] sm:items-center sm:gap-4 sm:px-5 sm:py-4"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <UserAvatar
                          name={user.name}
                          image={user.image}
                          size={36}
                        />
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-stone-900 dark:text-stone-100">
                            {user.name}
                            {user.id === data.selfId && (
                              <span className="ml-1.5 text-[10px] font-medium text-stone-400 dark:text-stone-500">
                                {t("you")}
                              </span>
                            )}
                          </p>
                          <p className="truncate text-[11px] text-stone-500 dark:text-stone-400">
                            {user.email}
                          </p>
                          {user.phone && (
                            <button
                              type="button"
                              onClick={() =>
                                setContact({
                                  phone: user.phone!,
                                  name: user.name,
                                })
                              }
                              aria-label={t("contactAria", { name: user.name })}
                              className="cursor-pointer text-left text-[11px] text-stone-400 dark:text-stone-500 transition-colors hover:text-rose-600 dark:hover:text-rose-400"
                            >
                              {formatIndianPhone(user.phone)}
                            </button>
                          )}
                        </div>
                      </div>

                      <div>
                        <div className="flex flex-wrap items-center gap-1 text-[9px] sm:gap-1.5 sm:text-[10px]">
                          <span
                            className={`whitespace-nowrap rounded-full border px-1.5 py-0.5 font-semibold sm:px-2 ${ROLE_STYLES[user.role]}`}
                          >
                            {t(ROLE_LABELS[user.role])}
                          </span>
                          <span
                            className={`whitespace-nowrap rounded-full border px-1.5 py-0.5 font-semibold capitalize sm:px-2 ${STATUS_STYLES[user.status]}`}
                          >
                            {t(`status.${user.status}`)}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 font-semibold ${
                              user.profileCompleted
                                ? "border-emerald-200/70 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                                : "border-amber-200/70 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 text-amber-700 dark:text-amber-300"
                            }`}
                          >
                            {user.profileCompleted ? (
                              <CheckCircle2 className="h-2.5 w-2.5" />
                            ) : (
                              <AlertCircle className="h-2.5 w-2.5" />
                            )}
                            {user.profileCompleted
                              ? t("profileCompleted")
                              : t("profileIncomplete")}
                          </span>
                          {user.hasPassword && (
                            <span
                              title={t("passwordOn")}
                              className="inline-flex items-center gap-1 rounded-full border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-1.5 py-0.5 text-stone-500 dark:text-stone-400"
                            >
                              <KeyRound className="h-2.5 w-2.5" />
                              {t("password")}
                            </span>
                          )}
                        </div>
                        <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[10px]">
                          {user.emailVerified && (
                            <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                              <CheckCircle2 className="h-2.5 w-2.5" />
                              {t("verified")}
                            </span>
                          )}
                          <span className="text-stone-400 dark:text-stone-500">
                            {t("joined", {
                              date: formatDateTime(user.createdAt, {
                                format: "date-long",
                              }),
                            })}
                          </span>
                        </div>
                      </div>

                      {/* Phones get two even columns: status + role side by side,
                          then the destructive action with room for its label. */}
                      <div className="mt-1 grid grid-cols-2 items-center gap-2 sm:mt-0 sm:flex sm:justify-self-end">
                        <select
                          value={user.status}
                          onChange={(event) =>
                            requestStatus(
                              user,
                              event.target.value as UserStatus,
                            )
                          }
                          disabled={!editable || busy || statusSaving}
                          aria-label={t("statusAria", { name: user.name })}
                          className={`w-full cursor-pointer rounded-xl border px-2.5 py-1.5 text-xs font-semibold capitalize transition-colors focus:outline-none focus:ring-1 focus:ring-rose-300 dark:focus:ring-rose-500/40 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto ${STATUS_STYLES[user.status]}`}
                        >
                          <option value="active">{t("status.active")}</option>
                          <option value="inactive">
                            {t("status.inactive")}
                          </option>
                          <option value="banned">{t("status.banned")}</option>
                        </select>

                        <select
                          value={user.role}
                          onChange={(event) =>
                            void changeRole(
                              user,
                              event.target.value as UserRole,
                            )
                          }
                          disabled={!editable || busy}
                          aria-label={t("roleAria", { name: user.name })}
                          className="w-full cursor-pointer rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-2.5 py-1.5 text-xs text-stone-700 dark:text-stone-200 transition-colors focus:border-rose-300 dark:focus:border-rose-500/40 focus:outline-none focus:ring-1 focus:ring-rose-300 dark:focus:ring-rose-500/40 disabled:cursor-not-allowed disabled:bg-stone-50 dark:disabled:bg-stone-800/60 disabled:text-stone-400 dark:disabled:text-stone-500 sm:w-auto"
                        >
                          {USER_ROLES.filter(
                            (value) => isSuperAdmin || value !== "super_admin",
                          ).map((value) => (
                            <option key={value} value={value}>
                              {t(ROLE_LABELS[value])}
                            </option>
                          ))}
                        </select>

                        <button
                          type="button"
                          onClick={() => void changeRole(user, "customer")}
                          disabled={
                            !editable || busy || user.role === "customer"
                          }
                          title={t("removeAccessTitle")}
                          className="inline-flex w-full cursor-pointer items-center justify-center gap-1 rounded-full border border-rose-200/70 dark:border-rose-500/30 bg-rose-50/60 dark:bg-rose-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-rose-600 dark:text-rose-400 transition-colors hover:border-rose-300 dark:hover:border-rose-500/40 hover:bg-rose-100 dark:hover:bg-rose-500/15 disabled:cursor-not-allowed disabled:opacity-40 sm:w-auto"
                        >
                          <UserX className="h-3 w-3" />
                          {t("removeAccess")}
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}

            {data.pagination.totalPages > 1 && (
              <div className="hidden items-center justify-end gap-2 sm:flex">
                <button
                  type="button"
                  onClick={() => setPage((value) => Math.max(1, value - 1))}
                  disabled={page <= 1 || loading}
                  className="cursor-pointer rounded-full border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-3 py-1.5 text-xs font-medium text-stone-600 dark:text-stone-300 transition-colors hover:border-rose-200 dark:hover:border-rose-500/30 hover:text-rose-600 dark:hover:text-rose-400 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {t("previous")}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setPage((value) =>
                      Math.min(data.pagination.totalPages, value + 1),
                    )
                  }
                  disabled={page >= data.pagination.totalPages || loading}
                  className="cursor-pointer rounded-full border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-3 py-1.5 text-xs font-medium text-stone-600 dark:text-stone-300 transition-colors hover:border-rose-200 dark:hover:border-rose-500/30 hover:text-rose-600 dark:hover:text-rose-400 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {t("next")}
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      <ConfirmDialog
        open={statusPrompt !== null}
        title={
          statusPrompt
            ? t("statusConfirmTitle", {
                name: statusPrompt.user.name,
                status: t(`status.${statusPrompt.next}`),
              })
            : ""
        }
        description={t("statusConfirmBody")}
        confirmLabel={t("statusConfirm")}
        cancelLabel={t("cancel")}
        loading={statusSaving}
        onConfirm={() => {
          if (statusPrompt) {
            void changeStatus(statusPrompt.user, statusPrompt.next);
          }
        }}
        onClose={() => {
          if (!statusSaving) setStatusPrompt(null);
        }}
      />

      <ContactModal
        phone={contact?.phone ?? null}
        contactName={contact?.name}
        onClose={() => setContact(null)}
      />
    </PageWrapper>
  );
}

/* ------------------------------------------------------------------ */
/*  Skeleton                                                           */
/* ------------------------------------------------------------------ */

function ListSkeleton() {
  return (
    <div className="space-y-2">
      {Array.from({ length: 6 }).map((_, index) => (
        <div
          key={index}
          className="h-16 animate-pulse rounded-2xl border border-white/60 dark:border-stone-700/60 bg-white/70 dark:bg-stone-900/70 backdrop-blur-sm sm:rounded-3xl"
        />
      ))}
    </div>
  );
}
