/**
 * Key-parity check for the storefront translations.
 *
 * English (`en.json`) is the source of truth — every key it carries must
 * exist in every other message file, or a Hindi visitor sees raw keys.
 *
 * Run: `npm run i18n:check` (exit 1 on a missing key, CI-friendly).
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const messagesDir = path.join(here, "..", "src", "i18n", "messages");

/** The source-of-truth locale is first; the rest must match its keys. */
const FILES = ["en.json", "hi.json"];

function flatKeys(object, prefix = "") {
  return Object.entries(object).flatMap(([key, value]) =>
    typeof value === "object" && value !== null
      ? flatKeys(value, `${prefix}${key}.`)
      : [`${prefix}${key}`],
  );
}

const [baseFile, ...rest] = FILES;
const base = JSON.parse(readFileSync(path.join(messagesDir, baseFile), "utf8"));
const baseKeys = new Set(flatKeys(base));

let missing = 0;
for (const file of rest) {
  const messages = JSON.parse(
    readFileSync(path.join(messagesDir, file), "utf8"),
  );
  const keys = new Set(flatKeys(messages));

  const absent = [...baseKeys].filter((key) => !keys.has(key));
  const extra = [...keys].filter((key) => !baseKeys.has(key));

  for (const key of absent) {
    console.error(`✗ ${file}: missing "${key}"`);
    missing += 1;
  }
  for (const key of extra) {
    console.warn(`• ${file}: unused key "${key}"`);
  }
}

if (missing > 0) {
  console.error(`\n${missing} key(s) missing against ${baseFile}`);
  process.exit(1);
}

console.log(`✓ i18n key parity OK — ${baseKeys.size} keys in ${baseFile}`);
