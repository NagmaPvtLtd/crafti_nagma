"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import axios from "axios";
import {
  Loader2,
  Pencil,
  Save,
  ShieldAlert,
  ShieldCheck,
  X,
} from "lucide-react";
import type { ZodError } from "zod";

import getApiErrorMessage from "../../../../utils/Auth/Auth.axiosErrorHelper.util";
import { SectionDivider, SectionEyebrow } from "../../utils/SectionDiv";
import Field from "../../utils/Form/Field";
import TextInput from "../../utils/Form/TextInput";
import PasswordInput from "../../utils/Form/PasswordInput";
import PasswordStrength from "../../utils/Form/PasswordStrength";
import { ProfileResponse } from "../../../../types/User/ProfileClient.types";
import { profileUpdateSchema } from "../../../../utils/zod/auth.profile.zod";
import {
  formatIndianPhone,
  normalizeIndianMobile,
} from "../../../../utils/Auth/Auth.phone.util";
import { checkNewPassword } from "../../../../utils/Auth/Auth.passwordPolicy.util";
import CustomLoader from "../../CustomLoader";
import PageWrapper from "../../utils/PageWrapper";
import UserAvatar from "../../utils/UserAvatar";

type EditFormState = {
  first_name: string;
  last_name: string;
  phone: string;
  address_line_1: string;
  address_line_2: string;
  landmark: string;
  city: string;
  state: string;
  postal_code: string;
  company_name: string;
  gstin: string;
  upi_id: string;
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
};

type FieldErrors = Record<string, string>;

function flattenFieldErrors(
  source: ZodError | Record<string, string[] | undefined> | undefined,
): FieldErrors {
  if (!source) return {};
  const out: FieldErrors = {};

  if (
    typeof source === "object" &&
    "issues" in source &&
    Array.isArray((source as ZodError).issues)
  ) {
    for (const issue of (source as ZodError).issues) {
      const key = issue.path.join(".");
      if (key && !out[key]) out[key] = issue.message;
    }
    return out;
  }

  for (const [field, msgs] of Object.entries(
    source as Record<string, string[] | undefined>,
  )) {
    if (Array.isArray(msgs) && msgs.length > 0) out[field] = msgs[0];
  }
  return out;
}

export default function ProfileClient() {
  const t = useTranslations("dashboard.profile");
  const router = useRouter();

  /* The recovery page lands here with `?changePassword=1` after a stranger's
     guesses cooled the address (ticket N5). Opening straight into the edit form
     is the whole point of the prompt: the change-password flow already lives in
     this form, so nothing is duplicated. */
  const sp = useSearchParams();
  const recoveryPrompt = sp.get("changePassword") === "1";

  const [profile, setProfile] = useState<ProfileResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [editing, setEditing] = useState(recoveryPrompt);
  const [securityNotice, setSecurityNotice] = useState(recoveryPrompt);

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      try {
        const { data } = await axios.get<ProfileResponse>("/api/auth/profile");
        if (!cancelled) setProfile(data);
      } catch (err) {
        if (cancelled) return;
        if (axios.isAxiosError(err) && err.response?.status === 401) {
          router.replace("/login?callbackUrl=/profile");
          return;
        }
        setLoadError(getApiErrorMessage(err, t("loadFailed")));
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [router, t]);

  async function refetchProfile() {
    try {
      const { data } = await axios.get<ProfileResponse>("/api/auth/profile");
      setProfile(data);
    } catch {}
  }

  if (loading) {
    return <CustomLoader />;
  }

  if (loadError || !profile) {
    return (
      <PageWrapper variant="plain">
        <div className="flex min-h-[calc(100vh-4rem)] items-center justify-center px-4 text-center">
          <div className="space-y-2">
            <p className="text-sm text-rose-600 dark:text-rose-400">
              {loadError ?? t("unavailable")}
            </p>
            <Link
              href="/"
              className="inline-block text-xs text-stone-500 dark:text-stone-400 hover:text-rose-600 dark:hover:text-rose-400"
            >
              {t("backHome")}
            </Link>
          </div>
        </div>
      </PageWrapper>
    );
  }

  return (
    <PageWrapper variant="form">
      <div className="mx-auto w-full max-w-7xl px-4 pt-6 pb-12 sm:px-6 sm:pt-10 sm:pb-16">
        <div className="w-full max-w-7xl">
          <div className="flex items-center justify-between gap-3">
            <div>
              <SectionEyebrow href="/dashboard">
                {t("dashboard")}
              </SectionEyebrow>
              <h1 className="mt-2 text-2xl font-semibold tracking-tight text-stone-900 dark:text-stone-100 sm:text-3xl md:text-4xl">
                {t("title")}
              </h1>
              <p className="mt-0.5 text-sm text-stone-500 dark:text-stone-400">{t("subtitle")}</p>
            </div>

            {!editing ? (
              <button
                type="button"
                onClick={() => setEditing(true)}
                className="flex cursor-pointer items-center gap-1.5 rounded-full bg-rose-500 px-4 py-2 text-xs font-medium text-white shadow-sm shadow-rose-500/25 transition hover:bg-rose-600 active:scale-[0.98]"
              >
                <Pencil size={13} />
                {t("edit")}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="flex cursor-pointer items-center gap-1.5 rounded-full border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-4 py-2 text-xs font-medium text-stone-700 dark:text-stone-200 transition hover:bg-stone-50 dark:hover:bg-stone-800/60"
              >
                <X size={13} />
                {t("cancel")}
              </button>
            )}
          </div>

          <SectionDivider className="my-6" size={11} />

          {securityNotice && (
            <div
              role="status"
              className="mb-6 flex items-start gap-2 rounded-2xl border border-amber-200 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 px-3 py-2.5 text-sm text-amber-800 dark:text-amber-300"
            >
              <ShieldAlert size={16} className="mt-0.5 shrink-0" />
              <div className="min-w-0 space-y-1">
                <p>{t("securityNotice")}</p>
                <button
                  type="button"
                  onClick={() => setSecurityNotice(false)}
                  className="cursor-pointer text-xs font-medium text-amber-900/70 dark:text-amber-200/70 underline underline-offset-2 transition-colors hover:text-amber-900 dark:hover:text-amber-200"
                >
                  {t("securityNoticeDismiss")}
                </button>
              </div>
            </div>
          )}

          {editing ? (
            <EditForm
              profile={profile}
              onSaved={async () => {
                setEditing(false);
                await refetchProfile();
              }}
              onCancel={() => setEditing(false)}
            />
          ) : (
            <ViewMode profile={profile} />
          )}
        </div>
      </div>
    </PageWrapper>
  );
}

function ViewMode({ profile }: { profile: ProfileResponse }) {
  const t = useTranslations("dashboard.profile");
  const displayName =
    profile.full_name ||
    `${profile.first_name} ${profile.last_name}`.trim() ||
    profile.email;

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        <UserAvatar name={displayName} image={profile.image} size={56} />
        <div className="min-w-0">
          <p className="truncate text-base font-medium text-stone-900 dark:text-stone-100">
            {displayName}
          </p>
          <p className="flex items-center gap-2 truncate text-sm text-stone-500 dark:text-stone-400">
            {profile.email}{" "}
            {profile.email_verified ? (
              <span className="inline-flex items-center gap-1 rounded-full text-xs font-medium text-emerald-700 dark:text-emerald-300">
                <ShieldCheck size={14} />
              </span>
            ) : null}
          </p>
        </div>
      </div>

      <Group title={t("groupPersonal")}>
        <Row label={t("firstName")} value={profile.first_name} />
        <Row label={t("lastName")} value={profile.last_name} />
        <Row
          label={t("phone")}
          value={formatIndianPhone(profile.phone)}
          badge={
            profile.phone && profile.phone_verified ? (
              <span className="inline-flex items-center gap-1 rounded-full text-xs font-medium text-emerald-700 dark:text-emerald-300">
                <ShieldCheck size={14} />
              </span>
            ) : profile.phone ? (
              <span className="inline-flex rounded-full bg-stone-100 dark:bg-stone-800 px-2 py-0.5 text-xs font-medium text-stone-500 dark:text-stone-400">
                {t("notVerified")}
              </span>
            ) : null
          }
        />
        <Row label={t("upiId")} value={profile.upi_id} />
      </Group>

      <Group title={t("groupShipping")}>
        <Row label={t("address1")} value={profile.address_line_1} />
        <Row label={t("address2")} value={profile.address_line_2} />
        <Row label={t("landmark")} value={profile.landmark} />
        <Row label={t("city")} value={profile.city} />
        <Row label={t("state")} value={profile.state} />
        <Row label={t("postalCode")} value={profile.postal_code} />
        <Row label={t("country")} value={profile.country} />
      </Group>

      <Group title={t("groupBusiness")}>
        <Row label={t("company")} value={profile.company_name} />
        <Row label="GSTIN" value={profile.gstin} />
      </Group>

      <Group title={t("groupSecurity")}>
        <Row
          label={t("password")}
          value={profile.has_password ? "••••••••" : t("notSet")}
        />
      </Group>
    </div>
  );
}

function EditForm({
  profile,
  onSaved,
  onCancel,
}: {
  profile: ProfileResponse;
  onSaved: () => void | Promise<void>;
  onCancel: () => void;
}) {
  const t = useTranslations("dashboard.profile");
  const [form, setForm] = useState<EditFormState>({
    first_name: profile.first_name,
    last_name: profile.last_name,
    /* The `+91` is a fixed prefix next to the input, so the field itself holds
       only the ten national digits the customer types. */
    phone: normalizeIndianMobile(profile.phone),
    address_line_1: profile.address_line_1,
    address_line_2: profile.address_line_2,
    landmark: profile.landmark,
    city: profile.city,
    state: profile.state,
    postal_code: profile.postal_code,
    company_name: profile.company_name,
    gstin: profile.gstin,
    upi_id: profile.upi_id,
    currentPassword: "",
    newPassword: "",
    confirmPassword: "",
  });

  const [errors, setErrors] = useState<FieldErrors>({});
  const [generalError, setGeneralError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  function set<K extends keyof EditFormState>(key: K, value: string) {
    setForm((prev) => ({ ...prev, [key]: value }));

    if (errors[key as string]) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next[key as string];
        return next;
      });
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setGeneralError(null);

    const local = profileUpdateSchema.safeParse(form);
    if (!local.success) {
      setErrors(flattenFieldErrors(local.error));
      return;
    }

    /* The schema knows the password itself, not who it belongs to. The account
       half of the policy runs here so the customer sees the refusal under the
       field instead of in a 400 after the round trip — the route repeats it. */
    const policyError = form.newPassword
      ? checkNewPassword(form.newPassword, {
          email: profile.email,
          firstName: form.first_name,
          lastName: form.last_name,
        })
      : null;

    if (policyError) {
      setErrors({ newPassword: policyError });
      return;
    }

    setErrors({});
    setSaving(true);

    try {
      const res = await axios.post("/api/auth/profile/update-profile", form, {
        headers: { "Content-Type": "application/json" },
      });
      if (res.data?.ok) {
        await onSaved();
      }
    } catch (err) {
      const status = axios.isAxiosError(err) ? err.response?.status : undefined;
      const payload = axios.isAxiosError(err) ? err.response?.data : null;

      if (status === 400 && payload?.details) {
        const flat = flattenFieldErrors(
          payload.details as Record<string, string[] | undefined>,
        );
        if (Object.keys(flat).length > 0) {
          setErrors(flat);
          return;
        }
      }

      if (status === 400 && payload?.error === "current_password_required") {
        setErrors({ currentPassword: t("currentRequired") });
        return;
      }
      if (status === 400 && payload?.error === "invalid_current_password") {
        setErrors({ currentPassword: t("currentWrong") });
        return;
      }

      setGeneralError(getApiErrorMessage(err, t("saveFailed")));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-6" noValidate>
      {generalError && (
        <div className="rounded-2xl border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 px-3 py-2.5 text-sm text-rose-700 dark:text-rose-300">
          {generalError}
        </div>
      )}

      <Section title={t("groupPersonal")}>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label={t("firstName")} required error={errors.first_name}>
            <TextInput
              value={form.first_name}
              onChange={(e) => set("first_name", e.target.value)}
              autoComplete="given-name"
              maxLength={100}
              invalid={Boolean(errors.first_name)}
            />
          </Field>
          <Field label={t("lastName")} required error={errors.last_name}>
            <TextInput
              value={form.last_name}
              onChange={(e) => set("last_name", e.target.value)}
              autoComplete="family-name"
              maxLength={100}
              invalid={Boolean(errors.last_name)}
            />
          </Field>
        </div>

        <Field label={t("email")} hint={t("emailHint")}>
          <TextInput value={profile.email} disabled readOnly />
        </Field>

        <Field
          label={t("phone")}
          required
          error={errors.phone}
          hint={t("phoneHint")}
          prefix="+91"
        >
          <TextInput
            type="tel"
            inputMode="numeric"
            value={form.phone}
            onChange={(e) =>
              set("phone", e.target.value.replace(/\D/g, "").slice(0, 10))
            }
            autoComplete="tel-national"
            maxLength={10}
            placeholder="123456"
            className="pl-10"
            invalid={Boolean(errors.phone)}
          />
        </Field>

        <Field label={t("upiId")} hint={t("upiIdHint")} error={errors.upi_id}>
          <TextInput
            value={form.upi_id}
            onChange={(e) => set("upi_id", e.target.value)}
            autoComplete="off"
            maxLength={100}
            placeholder="name@bank"
            invalid={Boolean(errors.upi_id)}
          />
        </Field>
      </Section>

      <Section title={t("groupShipping")}>
        <Field label={t("address1")} required error={errors.address_line_1}>
          <TextInput
            value={form.address_line_1}
            onChange={(e) => set("address_line_1", e.target.value)}
            autoComplete="address-line1"
            invalid={Boolean(errors.address_line_1)}
          />
        </Field>
        <Field label={t("address2")} required error={errors.address_line_2}>
          <TextInput
            value={form.address_line_2}
            onChange={(e) => set("address_line_2", e.target.value)}
            autoComplete="address-line2"
            invalid={Boolean(errors.address_line_2)}
          />
        </Field>
        <Field label={t("landmark")} required error={errors.landmark}>
          <TextInput
            value={form.landmark}
            onChange={(e) => set("landmark", e.target.value)}
            placeholder={t("landmarkPlaceholder")}
            invalid={Boolean(errors.landmark)}
          />
        </Field>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label={t("city")} required error={errors.city}>
            <TextInput
              value={form.city}
              onChange={(e) => set("city", e.target.value)}
              autoComplete="address-level2"
              invalid={Boolean(errors.city)}
            />
          </Field>
          <Field label={t("state")} required error={errors.state}>
            <TextInput
              value={form.state}
              onChange={(e) => set("state", e.target.value)}
              autoComplete="address-level1"
              invalid={Boolean(errors.state)}
            />
          </Field>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label={t("postalCode")} required error={errors.postal_code}>
            <TextInput
              inputMode="numeric"
              maxLength={6}
              value={form.postal_code}
              onChange={(e) => set("postal_code", e.target.value)}
              autoComplete="postal-code"
              invalid={Boolean(errors.postal_code)}
            />
          </Field>
          <Field label={t("country")}>
            <TextInput value={profile.country} disabled readOnly />
          </Field>
        </div>
      </Section>

      <Section title={t("groupBusiness")}>
        <Field label={t("companyName")} error={errors.company_name}>
          <TextInput
            value={form.company_name}
            onChange={(e) => set("company_name", e.target.value)}
            autoComplete="organization"
            invalid={Boolean(errors.company_name)}
          />
        </Field>
        <Field label="GSTIN" error={errors.gstin}>
          <TextInput
            value={form.gstin}
            onChange={(e) => set("gstin", e.target.value.toUpperCase())}
            maxLength={15}
            placeholder="22AAAAA0000A1Z5"
            invalid={Boolean(errors.gstin)}
          />
        </Field>
      </Section>

      <Section title={t("groupSecurity")}>
        {profile.has_password ? (
          <>
            <Field label={t("currentPassword")} error={errors.currentPassword}>
              <PasswordInput
                value={form.currentPassword}
                onChange={(e) => set("currentPassword", e.target.value)}
                autoComplete="current-password"
                invalid={Boolean(errors.currentPassword)}
              />
            </Field>
            <div>
              <Field label={t("newPassword")} error={errors.newPassword}>
                <PasswordInput
                  value={form.newPassword}
                  onChange={(e) => set("newPassword", e.target.value)}
                  autoComplete="new-password"
                  invalid={Boolean(errors.newPassword)}
                />
              </Field>
              <PasswordStrength
                password={form.newPassword}
                email={profile.email}
                firstName={form.first_name}
                lastName={form.last_name}
              />
            </div>
            <Field label={t("confirmPassword")} error={errors.confirmPassword}>
              <PasswordInput
                value={form.confirmPassword}
                onChange={(e) => set("confirmPassword", e.target.value)}
                autoComplete="new-password"
                invalid={Boolean(errors.confirmPassword)}
              />
            </Field>
          </>
        ) : (
          <>
            <p className="rounded-xl border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 px-3 py-2 text-xs text-rose-600 dark:text-rose-400">
              {t("googleNote")}
            </p>
            <div>
              <Field label={t("newPassword")} error={errors.newPassword}>
                <PasswordInput
                  value={form.newPassword}
                  onChange={(e) => set("newPassword", e.target.value)}
                  autoComplete="new-password"
                  invalid={Boolean(errors.newPassword)}
                />
              </Field>
              <PasswordStrength
                password={form.newPassword}
                email={profile.email}
                firstName={form.first_name}
                lastName={form.last_name}
              />
            </div>
            <Field label={t("confirmPassword")} error={errors.confirmPassword}>
              <PasswordInput
                value={form.confirmPassword}
                onChange={(e) => set("confirmPassword", e.target.value)}
                autoComplete="new-password"
                invalid={Boolean(errors.confirmPassword)}
              />
            </Field>
          </>
        )}
      </Section>

      <div className="flex flex-wrap items-center justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          disabled={saving}
          className="cursor-pointer rounded-full border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-4 py-2 text-xs font-medium text-stone-700 dark:text-stone-200 transition hover:bg-stone-50 dark:hover:bg-stone-800/60 disabled:opacity-60"
        >
          {t("cancel")}
        </button>
        <button
          type="submit"
          disabled={saving}
          className="flex cursor-pointer items-center gap-1.5 rounded-full bg-rose-500 px-4 py-2 text-xs font-medium text-white shadow-sm shadow-rose-500/25 transition hover:bg-rose-600 disabled:opacity-60 active:scale-[0.98]"
        >
          {saving ? (
            <Loader2 size={13} className="animate-spin" />
          ) : (
            <Save size={13} />
          )}
          {t("save")}
        </button>
      </div>
    </form>
  );
}

function Group({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section>
      <h2 className="mb-2 text-[10px] font-semibold tracking-wider text-rose-400 uppercase">
        {title}
      </h2>
      <dl className="space-y-2">{children}</dl>
    </section>
  );
}

function Row({
  label,
  value,
  badge,
  action,
}: {
  label: string;
  value: string;
  badge?: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-stone-100 dark:border-stone-800 pb-2 last:border-0 last:pb-0">
      <dt className="w-32 shrink-0 text-xs font-medium text-stone-500 dark:text-stone-400">
        {label}
      </dt>
      <dd className="flex flex-1 flex-wrap items-center justify-end gap-2 text-sm text-stone-900 dark:text-stone-100">
        <span className={value ? "" : "text-stone-400 dark:text-stone-500"}>{value || "—"}</span>
        {badge}
        {action}
      </dd>
    </div>
  );
}

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-3">
      <h2 className="text-[10px] font-semibold tracking-wider text-rose-400 uppercase">
        {title}
      </h2>
      {children}
    </section>
  );
}
