export class InputError extends Error {
  constructor(message, field = null) {
    super(message);
    this.name = "InputError";
    this.field = field;
  }
}

export function requiredText(value, field, maxLength = 500) {
  if (typeof value !== "string" || !value.trim()) {
    throw new InputError(`${field} is required.`, field);
  }
  const clean = value.trim();
  if (clean.length > maxLength) {
    throw new InputError(
      `${field} must be at most ${maxLength} characters.`,
      field,
    );
  }
  return clean;
}

export function optionalText(value, field, maxLength = 5000) {
  if (value === undefined || value === null || value === "") return "";
  if (typeof value !== "string")
    throw new InputError(`${field} must be text.`, field);
  const clean = value.trim();
  if (clean.length > maxLength) {
    throw new InputError(
      `${field} must be at most ${maxLength} characters.`,
      field,
    );
  }
  return clean;
}

export function enumValue(value, field, allowed, fallback) {
  const selected = value ?? fallback;
  if (!allowed.includes(selected)) {
    throw new InputError(
      `${field} must be one of: ${allowed.join(", ")}.`,
      field,
    );
  }
  return selected;
}

export function numberInRange(value, field, min, max, fallback = null) {
  if (
    (value === undefined || value === null || value === "") &&
    fallback !== null
  ) {
    return fallback;
  }
  const number = Number(value);
  if (!Number.isFinite(number) || number < min || number > max) {
    throw new InputError(`${field} must be between ${min} and ${max}.`, field);
  }
  return number;
}

export function isoDate(value, field, fallback = null) {
  if (!value && fallback !== null) return fallback;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new InputError(`${field} must use YYYY-MM-DD.`, field);
  }
  const date = new Date(`${value}T00:00:00Z`);
  if (
    Number.isNaN(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value
  ) {
    throw new InputError(`${field} is not a real date.`, field);
  }
  return value;
}

export function positiveId(value) {
  const normalized =
    typeof value === "string" ? value.trim() : value;

  if (
    (typeof normalized === "string" && !/^\d+$/.test(normalized)) ||
    (typeof normalized !== "string" && typeof normalized !== "number")
  ) {
    throw new InputError("Invalid item id.", "id");
  }

  const id = Number(normalized);
  if (!Number.isInteger(id) || id < 1)
    throw new InputError("Invalid item id.", "id");
  return id;
}
