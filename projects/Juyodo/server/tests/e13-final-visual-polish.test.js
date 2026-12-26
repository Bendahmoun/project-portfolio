import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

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
  "E13.9 visual polish CSS exists",
  () => {

    assert.match(
      css,
      /E13_9_FINAL_VISUAL_POLISH/,
    );
  },
);

test(
  "conversation viewport uses persona palette",
  () => {

    assert.match(
      css,
      /conversation-history|chat-history|message-list/,
    );

    assert.match(
      css,
      /var\(--persona-atmosphere\)/,
    );
  },
);

test(
  "navigation icons consume persona accent",
  () => {

    assert.match(
      css,
      /nav-icon|sidebar-icon/,
    );

    assert.match(
      css,
      /var\(--persona-accent\)/,
    );
  },
);

test(
  "composer title follows active companion",
  () => {

    assert.match(
      app,
      /E13_9_DYNAMIC_COMPOSER_LABEL/,
    );

    assert.match(
      app,
      /Message \$\{name\}/,
    );

    assert.match(
      app,
      /MutationObserver/,
    );
  },
);
