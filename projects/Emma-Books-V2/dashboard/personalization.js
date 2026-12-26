export const PERSONALIZATION_STORAGE_KEY = "ayoub-os-personalization-v1";
export const PERSONALIZATION_VERSION = 1;

export const DEFAULT_PERSONALIZATION = Object.freeze({
  theme: "emma-sakura",
  petalsEnabled: true,
  petalsUserSet: false,
  backgroundIntensity: "normal",
  textSize: "comfortable",
  cardDensity: "comfortable",
});

const OPTIONS = Object.freeze({
  theme: new Set(["emma-sakura", "ayoub-midnight"]),
  backgroundIntensity: new Set(["soft", "normal", "strong"]),
  textSize: new Set(["compact", "comfortable", "large"]),
  cardDensity: new Set(["compact", "comfortable"]),
});

function defaults() {
  return { ...DEFAULT_PERSONALIZATION };
}

export function validatePersonalization(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const preferences = value.preferences ?? value;
  if (!preferences || typeof preferences !== "object") return null;
  if (!OPTIONS.theme.has(preferences.theme)) return null;
  if (typeof preferences.petalsEnabled !== "boolean") return null;
  if (typeof preferences.petalsUserSet !== "boolean") return null;
  if (!OPTIONS.backgroundIntensity.has(preferences.backgroundIntensity)) {
    return null;
  }
  if (!OPTIONS.textSize.has(preferences.textSize)) return null;
  if (!OPTIONS.cardDensity.has(preferences.cardDensity)) return null;
  return {
    theme: preferences.theme,
    petalsEnabled: preferences.petalsEnabled,
    petalsUserSet: preferences.petalsUserSet,
    backgroundIntensity: preferences.backgroundIntensity,
    textSize: preferences.textSize,
    cardDensity: preferences.cardDensity,
  };
}

export function loadPersonalization(storage = globalThis.localStorage) {
  try {
    const raw = storage?.getItem?.(PERSONALIZATION_STORAGE_KEY);
    if (!raw) {
      return { preferences: defaults(), source: "defaults", recovered: false };
    }
    const envelope = JSON.parse(raw);
    if (envelope?.version !== PERSONALIZATION_VERSION) {
      return { preferences: defaults(), source: "defaults", recovered: true };
    }
    const preferences = validatePersonalization(envelope);
    if (!preferences) {
      return { preferences: defaults(), source: "defaults", recovered: true };
    }
    return { preferences, source: "stored", recovered: false };
  } catch {
    return { preferences: defaults(), source: "defaults", recovered: true };
  }
}

export function savePersonalization(
  preferences,
  storage = globalThis.localStorage,
) {
  const validated = validatePersonalization(preferences);
  if (!validated) throw new TypeError("Invalid personalization preferences.");
  storage?.setItem?.(
    PERSONALIZATION_STORAGE_KEY,
    JSON.stringify({
      version: PERSONALIZATION_VERSION,
      preferences: validated,
    }),
  );
  return validated;
}

export function effectivePetalsEnabled(
  preferences,
  reducedMotion = false,
) {
  const validated = validatePersonalization(preferences) ?? defaults();
  if (!validated.petalsEnabled) return false;
  return !reducedMotion || validated.petalsUserSet;
}

export function personalizationAttributes(
  preferences,
  { reducedMotion = false } = {},
) {
  const validated = validatePersonalization(preferences) ?? defaults();
  return {
    theme: validated.theme,
    backgroundIntensity: validated.backgroundIntensity,
    textSize: validated.textSize,
    cardDensity: validated.cardDensity,
    petals: effectivePetalsEnabled(validated, reducedMotion) ? "on" : "off",
    petalsExplicit: validated.petalsUserSet ? "true" : "false",
  };
}
