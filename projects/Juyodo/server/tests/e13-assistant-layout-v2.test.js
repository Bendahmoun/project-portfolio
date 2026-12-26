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


test(
  "E13.13.4 exists",
  () => {

    assert.match(
      css,
      /E13_13_4_ASSISTANT_LAYOUT_V2/,
    );
  },
);


test(
  "focus mode forces a single full-width column",
  () => {

    assert.match(
      css,
      /\.assistant-workspace\.focus-mode[\s\S]*grid-template-columns:[\s\S]*minmax\(0,\s*1fr\)/,
    );

    assert.match(
      css,
      /\.assistant-workspace\.focus-mode[\s\S]*\.assistant-card[\s\S]*grid-column/,
    );
  },
);


test(
  "source panel is targeted directly and opaque",
  () => {

    assert.match(
      css,
      /#assistant-source-panel/,
    );

    assert.match(
      css,
      /background-color:[\s\S]*var\(--panel-solid\)/,
    );

    assert.match(
      css,
      /opacity:[\s\S]*1\s*!important/,
    );
  },
);


test(
  "conversation viewport is enlarged",
  () => {

    assert.match(
      css,
      /#chat,[\s\S]*\.chat[\s\S]*min-height:[\s\S]*430px/,
    );

    assert.match(
      css,
      /max-height:[\s\S]*none\s*!important/,
    );
  },
);


test(
  "composer is compact",
  () => {

    assert.match(
      css,
      /#chat-form textarea[\s\S]*height:[\s\S]*48px/,
    );
  },
);


test(
  "desktop gallery remains ten columns",
  () => {

    assert.match(
      css,
      /repeat\(10,\s*minmax\(0,\s*1fr\)\)/,
    );
  },
);


test(
  "saved-chat rail is narrower",
  () => {

    assert.match(
      css,
      /max-width:[\s\S]*198px/,
    );
  },
);
