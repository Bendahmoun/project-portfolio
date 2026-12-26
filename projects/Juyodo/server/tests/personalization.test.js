import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_PERSONALIZATION,
  PERSONALIZATION_STORAGE_KEY,
  effectivePetalsEnabled,
  loadPersonalization,
  personalizationAttributes,
  savePersonalization,
  validatePersonalization,
} from "../../dashboard/personalization.js";

function memoryStorage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem(key) {
      return values.has(key) ? values.get(key) : null;
    },
    setItem(key, value) {
      values.set(key, String(value));
    },
  };
}

test("personalization persists every supported interface preference", () => {
  const storage = memoryStorage();
  const preferences = {
    theme: "ayoub-midnight",
    petalsEnabled: false,
    petalsUserSet: true,
    backgroundIntensity: "strong",
    textSize: "large",
    cardDensity: "compact",
  };

  savePersonalization(preferences, storage);
  const loaded = loadPersonalization(storage);

  assert.equal(loaded.source, "stored");
  assert.equal(loaded.recovered, false);
  assert.deepEqual(loaded.preferences, preferences);
  assert.deepEqual(
    JSON.parse(storage.getItem(PERSONALIZATION_STORAGE_KEY)),
    { version: 1, preferences },
  );
});

test("corrupted and unsupported personalization safely recover to Emma defaults", () => {
  for (const raw of [
    "not-json",
    JSON.stringify({ version: 99, preferences: {} }),
    JSON.stringify({
      version: 1,
      preferences: { ...DEFAULT_PERSONALIZATION, theme: "unknown" },
    }),
  ]) {
    const loaded = loadPersonalization(
      memoryStorage({ [PERSONALIZATION_STORAGE_KEY]: raw }),
    );
    assert.equal(loaded.source, "defaults");
    assert.equal(loaded.recovered, true);
    assert.deepEqual(loaded.preferences, DEFAULT_PERSONALIZATION);
  }
  assert.equal(validatePersonalization(null), null);
});

test("reduced motion disables default petals but honors an explicit choice", () => {
  assert.equal(effectivePetalsEnabled(DEFAULT_PERSONALIZATION, true), false);
  assert.equal(
    effectivePetalsEnabled(
      { ...DEFAULT_PERSONALIZATION, petalsUserSet: true },
      true,
    ),
    true,
  );
  assert.equal(
    effectivePetalsEnabled(
      {
        ...DEFAULT_PERSONALIZATION,
        petalsEnabled: false,
        petalsUserSet: true,
      },
      false,
    ),
    false,
  );
  assert.deepEqual(personalizationAttributes(DEFAULT_PERSONALIZATION), {
    theme: "emma-sakura",
    backgroundIntensity: "normal",
    textSize: "comfortable",
    cardDensity: "comfortable",
    petals: "on",
    petalsExplicit: "false",
  });
});
