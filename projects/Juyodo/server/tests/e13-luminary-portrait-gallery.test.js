import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const here =
  path.dirname(
    new URL(import.meta.url).pathname
      .replace(/^\/([A-Za-z]:)/, "$1"),
  );

const root =
  path.resolve(
    here,
    "../..",
  );

const html =
  fs.readFileSync(
    path.join(
      root,
      "dashboard",
      "index.html",
    ),
    "utf8",
  );

const css =
  fs.readFileSync(
    path.join(
      root,
      "dashboard",
      "styles.css",
    ),
    "utf8",
  );

const app =
  fs.readFileSync(
    path.join(
      root,
      "dashboard",
      "app.js",
    ),
    "utf8",
  );


test(
  "E13.13 gallery is present",
  () => {

    assert.match(
      html,
      /E13_13_LUMINARY_PORTRAIT_GALLERY/,
    );
  },
);


test(
  "gallery moved above assistant top shell",
  () => {

    const card =
      html.indexOf(
        '<article class="assistant-card card">',
      );

    const gallery =
      html.indexOf(
        "E13_13_LUMINARY_PORTRAIT_GALLERY",
      );

    const shell =
      html.indexOf(
        'class="assistant-top-shell"',
      );

    assert.ok(card >= 0);
    assert.ok(gallery > card);
    assert.ok(shell > gallery);
  },
);


test(
  "all ten portrait cards exist",
  () => {

    const cards =
      html.match(
        /class="luminary-token luminary-card/g,
      ) ?? [];

    assert.equal(
      cards.length,
      10,
    );
  },
);


test(
  "seven active portrait assets exist",
  () => {

    const files = [
      "dashboard/assets/emma-portrait.svg",
      "dashboard/assets/personas/fujioka.svg",
      "dashboard/assets/personas/isshin.svg",
      "dashboard/assets/personas/hanbei.svg",
      "dashboard/assets/personas/kuro.svg",
      "dashboard/assets/personas/tengu.svg",
      "dashboard/assets/personas/sculptor.svg",
    ];

    for (const file of files) {
      assert.ok(
        fs.existsSync(
          path.join(root, file),
        ),
        file,
      );
    }
  },
);


test(
  "future sealed portrait assets exist",
  () => {

    for (
      const file
      of [
        "wolf-sealed.svg",
        "owl-sealed.svg",
        "divine-child-sealed.svg",
      ]
    ) {

      assert.ok(
        fs.existsSync(
          path.join(
            root,
            "dashboard",
            "assets",
            "personas",
            file,
          ),
        ),
        file,
      );
    }
  },
);


test(
  "future three remain disabled",
  () => {

    for (
      const name
      of [
        "wolf",
        "owl",
        "divine-child",
      ]
    ) {

      const pattern =
        new RegExp(
          `data-luminary="${name}"[\\s\\S]{0,500}data-status="future"[\\s\\S]{0,500}disabled`,
        );

      assert.match(
        html,
        pattern,
      );
    }
  },
);


test(
  "portrait gallery style exists",
  () => {

    assert.match(
      css,
      /E13_13_LUMINARY_GALLERY_STYLE/,
    );

    assert.match(
      css,
      /\.luminary-portrait-frame/,
    );
  },
);


test(
  "active gallery cards can select personas",
  () => {

    assert.match(
      app,
      /E13_13_LUMINARY_GALLERY_INTERACTION/,
    );

    assert.match(
      app,
      /applyAssistantPersona/,
    );
  },
);
