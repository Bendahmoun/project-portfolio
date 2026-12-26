import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const html = fs.readFileSync(
  new URL(
    "../../dashboard/index.html",
    import.meta.url,
  ),
  "utf8",
);

const css = fs.readFileSync(
  new URL(
    "../../dashboard/styles.css",
    import.meta.url,
  ),
  "utf8",
);

const app = fs.readFileSync(
  new URL(
    "../../dashboard/app.js",
    import.meta.url,
  ),
  "utf8",
);


test(
  "visible Juyodo branding is installed",
  () => {

    assert.match(
      html,
      /幽玄/,
    );

    assert.match(
      html,
      /十曜堂/,
    );

    assert.match(
      html,
      /Jūyō-dō/,
    );
  },
);


test(
  "old Emma-only sidebar subtitle is gone",
  () => {

    assert.doesNotMatch(
      html,
      /with Emma\s*·\s*private/i,
    );
  },
);


test(
  "ten Luminaries are present",
  () => {

    const matches =
      html.match(
        /data-luminary=/g,
      ) ?? [];

    assert.equal(
      matches.length,
      10,
    );
  },
);


test(
  "future three are visual only",
  () => {

    assert.match(
      html,
      /data-luminary="wolf"[\s\S]*data-status="future"/,
    );

    assert.match(
      html,
      /data-luminary="owl"[\s\S]*data-status="future"/,
    );

    assert.match(
      html,
      /data-luminary="divine-child"[\s\S]*data-status="future"/,
    );
  },
);


test(
  "Juyodo visual system styles exist",
  () => {

    assert.match(
      css,
      /E13_12_JUYODO_BRANDING/,
    );

    assert.match(
      css,
      /\.luminary-roster/,
    );

    assert.match(
      css,
      /\.luminary-token/,
    );
  },
);


test(
  "active companion syncs into roster",
  () => {

    assert.match(
      app,
      /E13_12_LUMINARY_ROSTER_SYNC/,
    );

    assert.match(
      app,
      /syncLuminaryRoster/,
    );
  },
);
