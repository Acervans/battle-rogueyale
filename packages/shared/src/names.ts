import { NAME_MAX_LENGTH, NAME_MIN_LENGTH } from "./constants.js";

const CONTROL_AND_INVISIBLE =
  /[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g;
const WHITESPACE = /\s+/g;
const ALLOWED_NAME = /^[\p{L}\p{N}][\p{L}\p{N}\p{M} _.'-]*$/u;
const MAX_SUFFIX = 99;

function truncateCodePoints(value: string, max: number): string {
  const points = Array.from(value);
  if (points.length <= max) return value;
  return points.slice(0, max).join("").trimEnd();
}

export function sanitizeName(raw: string): string {
  const cleaned = raw
    .normalize("NFC")
    .replace(CONTROL_AND_INVISIBLE, "")
    .replace(WHITESPACE, " ")
    .trim();

  return truncateCodePoints(cleaned, NAME_MAX_LENGTH);
}

export type NameValidation =
  | { ok: true; name: string }
  | { ok: false; reason: string };

export function validateName(raw: string): NameValidation {
  const name = sanitizeName(raw);
  const length = Array.from(name).length;

  if (length < NAME_MIN_LENGTH) {
    return {
      ok: false,
      reason: `Name must be at least ${NAME_MIN_LENGTH} characters.`,
    };
  }

  if (length > NAME_MAX_LENGTH) {
    return {
      ok: false,
      reason: `Name must be at most ${NAME_MAX_LENGTH} characters.`,
    };
  }

  if (!ALLOWED_NAME.test(name)) {
    return {
      ok: false,
      reason: "Use letters, numbers, spaces, underscores, hyphens, dots, or apostrophes.",
    };
  }

  return { ok: true, name };
}

export function nameKey(name: string): string {
  return name.normalize("NFC").toLocaleLowerCase("en-US");
}

export function uniqueName(base: string, taken: Iterable<string>): string {
  const used = new Set<string>();
  for (const name of taken) used.add(nameKey(name));

  if (!used.has(nameKey(base))) return base;

  for (let suffixNumber = 2; suffixNumber <= MAX_SUFFIX; suffixNumber += 1) {
    const suffix = `#${suffixNumber}`;
    const stem = truncateCodePoints(base, NAME_MAX_LENGTH - suffix.length);
    const candidate = `${stem}${suffix}`;
    if (!used.has(nameKey(candidate))) return candidate;
  }

  const suffix = `#${Math.random().toString(36).slice(2, 5)}`;
  return `${truncateCodePoints(base, NAME_MAX_LENGTH - suffix.length)}${suffix}`;
}
