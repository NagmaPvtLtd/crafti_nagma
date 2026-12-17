/* -------------------------------------------------------------------------- */
/*  Password policy — length, breached passwords and identity reuse            */
/* -------------------------------------------------------------------------- */

/**
 * @constant {number} MIN_PASSWORD_LENGTH
 * @description Shortest password the profile form accepts. Eight is the floor,
 *              not a recommendation — the strength meter still nudges towards
 *              twelve and a mixed character set.
 */
export const MIN_PASSWORD_LENGTH = 8;

/** Longest password bcrypt will hash without silently truncating it. */
export const MAX_PASSWORD_LENGTH = 200;

/**
 * Length the checklist aims at. Over this the password only earns strength
 * points — it is a recommendation, never a gate.
 */
export const STRONG_PASSWORD_LENGTH = 12;

/**
 * Passwords that show up at the top of every breach dump. A local list keeps
 * the check offline: the profile form validates in the browser and on the
 * server, and neither should call a third-party API to learn that
 * `password123` is a bad idea. Add to the bottom, keep it alphabetical.
 */
const BREACHED_PASSWORDS: ReadonlySet<string> = new Set([
  "00000000",
  "11111111",
  "12121212",
  "12341234",
  "12344321",
  "12345678",
  "123456789",
  "1234567890",
  "12qwaszx",
  "1q2w3e4r",
  "1qaz2wsx",
  "87654321",
  "987654321",
  "9876543210",
  "aa123456",
  "abc12345",
  "abcd1234",
  "access14",
  "admin123",
  "ak47ak47",
  "alexander",
  "amanda1",
  "andrea1",
  "angel123",
  "animals1",
  "anthony1",
  "asdf1234",
  "asdfghjk",
  "asdfghjkl",
  "ashley1",
  "asshole1",
  "babygirl",
  "bailey1",
  "banana12",
  "baseball",
  "basketball",
  "batman12",
  "beautiful",
  "blahblah",
  "blink182",
  "buster12",
  "butthead",
  "california",
  "changeme",
  "charlie1",
  "cheese12",
  "chelsea1",
  "chocolate",
  "computer1",
  "cookies1",
  "corvette",
  "cricket1",
  "daniel12",
  "darkness",
  "december",
  "default1",
  "diamond1",
  "digital1",
  "dragon12",
  "element1",
  "elephant",
  "eternity",
  "facebook",
  "fakepass",
  "family1",
  "fantasy1",
  "fender12",
  "firebird",
  "flower12",
  "football",
  "forever1",
  "freedom1",
  "friend12",
  "fuckyou1",
  "gandalf1",
  "gateway1",
  "guitar12",
  "hannah12",
  "happy123",
  "hardcore",
  "hello123",
  "helpme12",
  "hockey12",
  "hunter12",
  "iloveyou",
  "iloveyou1",
  "internet",
  "jackson1",
  "jasmine1",
  "jennifer",
  "jessica1",
  "jjjjjjjj",
  "john3161",
  "johnny12",
  "jordan23",
  "joshua12",
  "justin12",
  "killer12",
  "kingdom1",
  "letmein1",
  "letmein123",
  "liverpool",
  "login123",
  "lovely12",
  "madison1",
  "master12",
  "mercedes",
  "michael1",
  "midnight",
  "michael123",
  "monkey12",
  "mountain",
  "mustang1",
  "nathan12",
  "national",
  "nintendo",
  "november",
  "office12",
  "online12",
  "orange12",
  "packers1",
  "pancakes",
  "passport",
  "password1",
  "password12",
  "password123",
  "passw0rd",
  "pepper12",
  "perfect1",
  "phoenix1",
  "please12",
  "pokemon1",
  "princess",
  "princess1",
  "purple12",
  "qwerty12",
  "qwerty123",
  "qwertyui",
  "qwertyuiop",
  "qazwsx12",
  "qazwsxedc",
  "rabbit12",
  "rainbow1",
  "rangers1",
  "rebecca1",
  "redskins",
  "remember",
  "robert12",
  "samantha",
  "samsung1",
  "sarah123",
  "scarface",
  "secret12",
  "security",
  "semperfi",
  "shadow12",
  "shithead",
  "simpson1",
  "soccer12",
  "spiderman",
  "starwars",
  "steelers",
  "student1",
  "sunshine",
  "superman",
  "sweety12",
  "taylor12",
  "temporary",
  "test1234",
  "thomas12",
  "thunder1",
  "tigger12",
  "trustno1",
  "united12",
  "victoria",
  "vincent1",
  "welcome1",
  "welcome123",
  "whatever",
  "william1",
  "windows1",
  "winner12",
  "winter12",
  "yellow12",
  "yankees1",
  "zaq12wsx",
  "zxcvbnm1",
  "zxcvbnm123",
]);

/**
 * What the caller knows about the account, so the password is not a copy of it.
 * Every field is optional because the browser form and the server route see
 * different amounts of it.
 */
export interface PasswordContext {
  email?: string | null;
  firstName?: string | null;
  lastName?: string | null;
}

/**
 * @brief Says what is wrong with a new password, or `null` when it is fine.
 *
 * @function checkNewPassword
 * @description The one policy both the profile form and `POST
 *              /api/auth/profile/update-profile` call, so the browser cannot submit
 *              something the route will reject — and the route cannot be talked
 *              into accepting it either. Checks, in order: length, breached list,
 *              then the account's own email and name.
 *
 * @param {string} password - The candidate password, untrimmed
 * @param {PasswordContext} [context] - Email and name of the account, when known
 *
 * @returns {string | null} A message for the `newPassword` field, or `null`
 */
export function checkNewPassword(
  password: string,
  context: PasswordContext = {},
): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) {
    return `Password must be at least ${MIN_PASSWORD_LENGTH} characters`;
  }

  if (password.length > MAX_PASSWORD_LENGTH) return "Password is too long";

  const lowered = password.toLowerCase();

  if (BREACHED_PASSWORDS.has(lowered)) {
    return "This password appears in known data breaches — choose another";
  }

  /* The account's own email local part is the password people reach for when
     a strength meter tells them "too common". Short parts are skipped so a
     four-letter handle does not ban a swathe of ordinary words. */
  const emailLocalPart = (context.email ?? "")
    .split("@")[0]
    .trim()
    .toLowerCase();
  if (emailLocalPart.length >= 4 && lowered.includes(emailLocalPart)) {
    return "Password cannot contain your email address";
  }

  for (const name of [context.firstName, context.lastName]) {
    const part = (name ?? "").trim().toLowerCase();
    if (part.length >= 4 && lowered === part) {
      return "Password cannot be your name";
    }
  }

  return null;
}

/* -------------------------------------------------------------------------- */
/*  Checklist shown under the new-password field                             */
/* -------------------------------------------------------------------------- */

/** One line of the checklist beside the strength bar. */
export interface PasswordCheckpoint {
  /** Translation key under `dashboard.profile.checkpoints`. */
  id:
    | "length"
    | "notBreached"
    | "notIdentity"
    | "longer"
    | "case"
    | "number"
    | "symbol"
    | "unique";
  /** Mandatory checkpoints block the submit; optional ones only add strength. */
  required: boolean;
  /** `true` once the typed password satisfies it. */
  met: boolean;
}

/**
 * @brief Turns a typed password into the checklist the customer ticks off.
 *
 * @function passwordCheckpoints
 * @description The three mandatory lines are exactly what `checkNewPassword`
 *              enforces, so a fully ticked mandatory column is a password the
 *              route will accept. The optional lines are what carries the score
 *              from "fair" to "strong" — following all of them lands on the
 *              meter's top mark.
 *
 * @param {string} password - The value currently in the field
 * @param {PasswordContext} [context] - Email and name, when the form knows them
 *
 * @returns {PasswordCheckpoint[]} Mandatory lines first, then optional
 */
export function passwordCheckpoints(
  password: string,
  context: PasswordContext = {},
): PasswordCheckpoint[] {
  const emailLocalPart = (context.email ?? "")
    .split("@")[0]
    .trim()
    .toLowerCase();
  const nameParts = [context.firstName, context.lastName]
    .map((part) => (part ?? "").trim().toLowerCase())
    .filter((part) => part.length >= 4);

  const lowered = password.toLowerCase();
  const usesIdentity =
    (emailLocalPart.length >= 4 && lowered.includes(emailLocalPart)) ||
    nameParts.some((part) => lowered === part);

  return [
    {
      id: "length",
      required: true,
      met: password.length >= MIN_PASSWORD_LENGTH,
    },
    {
      id: "notBreached",
      required: true,
      met: password.length > 0 && !BREACHED_PASSWORDS.has(lowered),
    },
    {
      id: "notIdentity",
      required: true,
      met: password.length > 0 && !usesIdentity,
    },
    {
      id: "longer",
      required: false,
      met: password.length >= STRONG_PASSWORD_LENGTH,
    },
    {
      id: "case",
      required: false,
      met: /[a-z]/.test(password) && /[A-Z]/.test(password),
    },
    { id: "number", required: false, met: /\d/.test(password) },
    { id: "symbol", required: false, met: /[^A-Za-z0-9]/.test(password) },
    {
      id: "unique",
      required: false,
      met:
        password.length >= 3 && new Set(password).size >= password.length / 2,
    },
  ];
}

/** Four buckets the strength meter paints. */
export type PasswordStrengthLabel = "weak" | "fair" | "good" | "strong";

export interface PasswordStrength {
  /** 0-4, where 4 fills every segment of the meter. */
  score: 0 | 1 | 2 | 3 | 4;
  label: PasswordStrengthLabel;
}

/**
 * @brief Scores a password for the live meter under the new-password field.
 *
 * @function passwordStrength
 * @description Length and character variety raise the score; a breached or
 *              single-character password pins it to the bottom so the meter never
 *              shows "strong" for `password123`. This is feedback, not a gate —
 *              `checkNewPassword` is what blocks a submit.
 *
 * @param {string} password - The value currently in the field
 *
 * @returns {PasswordStrength} Score 0-4 plus the matching label
 */
export function passwordStrength(password: string): PasswordStrength {
  if (!password) return { score: 0, label: "weak" };

  const variety = [
    /[a-z]/.test(password),
    /[A-Z]/.test(password),
    /\d/.test(password),
    /[^A-Za-z0-9]/.test(password),
  ].filter(Boolean).length;

  let score = 0;
  if (password.length >= MIN_PASSWORD_LENGTH) score += 1;
  if (password.length >= 12) score += 1;
  if (variety >= 3) score += 1;
  if (variety === 4 && password.length >= 10) score += 1;

  const repeated = /^(.)\1+$/.test(password);
  if (repeated || BREACHED_PASSWORDS.has(password.toLowerCase())) {
    score = Math.min(score, 1);
  }

  const clamped = Math.min(4, Math.max(0, score)) as PasswordStrength["score"];
  const label: PasswordStrengthLabel =
    clamped <= 1
      ? "weak"
      : clamped === 2
        ? "fair"
        : clamped === 3
          ? "good"
          : "strong";

  return { score: clamped, label };
}
