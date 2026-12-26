import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const css =
  fs.readFileSync(
    new URL(
      "../../dashboard/styles.css",
      import.meta.url,
    ),
    "utf8",
  );

const app =
  fs.readFileSync(
    new URL(
      "../../dashboard/app.js",
      import.meta.url,
    ),
    "utf8",
  );


test(
  "layout repair exists",
  () => {

    assert.match(
      css,
      /E13_13_1_ASSISTANT_LAYOUT_REPAIR/,
    );
  },
);


test(
  "duplicate persona control is hidden",
  () => {

    assert.match(
      css,
      /\.assistant-top-shell\s+\.persona-control/,
    );

    assert.match(
      css,
      /display:\s*none\s*!important/,
    );
  },
);


test(
  "current Luminary uses its own glow color",
  () => {

    assert.match(
      css,
      /\.luminary-gallery[\s\S]*\.luminary-token\.current/,
    );

    assert.match(
      css,
      /var\(--luminary-color\)/,
    );
  },
);


test(
  "gallery is compact",
  () => {

    assert.match(
      css,
      /min-height:\s*74px/,
    );

    assert.match(
      css,
      /width:\s*34px/,
    );
  },
);


test(
  "study source solid-surface repair exists",
  () => {

    assert.match(
      css,
      /\.e13-study-source-solid/,
    );

    assert.match(
      app,
      /E13_13_1_STUDY_SOURCE_SOLID/,
    );

    assert.match(
      app,
      /Study Source|study source/i,
    );
  },
);
