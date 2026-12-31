const IST_OFFSET_MINUTES = 330;

function parsePlainDateTime(value: string): number | null {
  const match =
    /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(value.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6] ?? "0");
  return Date.UTC(year, month - 1, day, hour, minute, second);
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

function formatUtcSql(ms: number): string {
  const date = new Date(ms);
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}`;
}

export function istSqlToUtcSql(
  value: string | null | undefined,
): string | null {
  if (!value) return null;
  const ms = parsePlainDateTime(value);
  if (ms === null) return null;
  return formatUtcSql(ms - IST_OFFSET_MINUTES * 60_000);
}

export function utcSqlToIstInput(value: string | null | undefined): string {
  if (!value) return "";
  const ms = parsePlainDateTime(value);
  if (ms === null) return "";
  const date = new Date(ms + IST_OFFSET_MINUTES * 60_000);
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}T${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`;
}
