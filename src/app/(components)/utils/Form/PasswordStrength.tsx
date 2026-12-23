"use client";

import { useTranslations } from "next-intl";
import { Circle, CircleCheck } from "lucide-react";

import {
  MIN_PASSWORD_LENGTH,
  STRONG_PASSWORD_LENGTH,
  passwordCheckpoints,
  passwordStrength,
} from "../../../../utils/Auth/Auth.passwordPolicy.util";

/** One colour per filled segment; the bar never gets longer than the score. */
const SEGMENT_COLORS = [
  "bg-rose-400",
  "bg-amber-400",
  "bg-lime-500",
  "bg-emerald-500",
];

/** Labels carry the numbers the policy uses, so the copy cannot drift from it. */
const CHECKPOINT_VALUES = {
  min: MIN_PASSWORD_LENGTH,
  strong: STRONG_PASSWORD_LENGTH,
};

/**
 * @brief Live strength bar and checklist under the "new password" field.
 *
 * @component PasswordStrength
 * @description Four segments plus a label while the customer types, then two
 *              columns of checkpoints: the mandatory ones (what
 *              `checkNewPassword` enforces, so a fully ticked column is a
 *              password the route accepts) and the optional ones that carry the
 *              score to "strong". A satisfied line is struck through and
 *              greyed out instead of disappearing, so the shoppers can still
 *              read what is left to do. Purely advisory — the field is empty,
 *              the whole block is gone.
 *
 * @param {string} password - Current value of the new-password field
 * @param {string} [email] - The account email, to catch a password built from it
 * @param {string} [firstName] - Account first name, same reason
 * @param {string} [lastName] - Account last name, same reason
 *
 * @returns {JSX.Element | null} The meter, or `null` before typing starts
 */
export default function PasswordStrength({
  password,
  email,
  firstName,
  lastName,
}: {
  password: string;
  email?: string;
  firstName?: string;
  lastName?: string;
}) {
  const t = useTranslations("dashboard.profile");

  if (!password) return null;

  const { score, label } = passwordStrength(password);
  const checkpoints = passwordCheckpoints(password, { email, firstName, lastName });

  const labelClass =
    score <= 1
      ? "text-rose-600 dark:text-rose-400"
      : score === 2
        ? "text-amber-600 dark:text-amber-400"
        : "text-emerald-700 dark:text-emerald-300";

  return (
    <div className="mt-1.5" aria-live="polite">
      <div className="flex gap-1" aria-hidden>
        {[0, 1, 2, 3].map((index) => (
          <span
            key={index}
            className={`h-1 flex-1 rounded-full transition-colors ${
              index < score
                ? SEGMENT_COLORS[Math.max(0, score - 1)]
                : "bg-stone-200 dark:bg-stone-700"
            }`}
          />
        ))}
      </div>
      <p className="mt-1 text-[11px] text-stone-500 dark:text-stone-400">
        {t("strengthLabel")}:{" "}
        <span className={`font-medium ${labelClass}`}>
          {t(`strength.${label}`)}
        </span>
      </p>

      <div className="mt-2 grid grid-cols-1 gap-x-4 gap-y-2 sm:grid-cols-2">
        <CheckpointColumn
          title={t("checkpoints.requiredTitle")}
          items={checkpoints.filter((item) => item.required)}
        />
        <CheckpointColumn
          title={t("checkpoints.optionalTitle")}
          items={checkpoints.filter((item) => !item.required)}
        />
      </div>
    </div>
  );
}

/**
 * Lays out one heading and its lines. Parses nothing — the caller decided
 * which checkpoints belong here.
 */
function CheckpointColumn({
  title,
  items,
}: {
  title: string;
  items: ReturnType<typeof passwordCheckpoints>;
}) {
  const t = useTranslations("dashboard.profile");

  return (
    <div>
      <p className="text-[10px] font-semibold uppercase tracking-wider text-stone-400 dark:text-stone-500">
        {title}
      </p>
      <ul className="mt-1 space-y-1">
        {items.map((item) => (
          <li
            key={item.id}
            className={`flex items-start gap-1.5 text-[11px] leading-snug transition-colors ${
              item.met ? "text-stone-400 dark:text-stone-500 line-through" : "text-stone-600 dark:text-stone-300"
            }`}
          >
            {item.met ? (
              <CircleCheck size={12} className="mt-0.5 shrink-0 text-emerald-500 dark:text-emerald-400" />
            ) : (
              <Circle size={12} className="mt-0.5 shrink-0 text-stone-300 dark:text-stone-500" />
            )}
            <span>
              {t(`checkpoints.${item.id}`, {
                ...CHECKPOINT_VALUES,
                name: t("checkpoints.identityHint"),
              })}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
