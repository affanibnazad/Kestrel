// Periwinkle brand blue (Affan, 9 Dec 2026, mockup "app B"): readable in light and dark, one blue everywhere.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const lum = (hex) => {
  const [r, g, b] = hex.replace("#", "").match(/../g).map((h) => parseInt(h, 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

test("periwinkle passes WCAG AA where it is used", () => {
  assert.ok(contrast("#376DBE", "#FFFFFF") >= 4.5, "blue text on white");
  assert.ok(contrast("#FFFFFF", "#376DBE") >= 4.5, "white text on a blue button");
  assert.ok(contrast("#7EA5DE", "#161616") >= 4.5, "blue text on the dark page");
  assert.ok(contrast("#7EA5DE", "#1B1B1B") >= 4.5, "blue text on a dark card");
  assert.ok(contrast("#0F1F38", "#7EA5DE") >= 4.5, "dark text on a blue button in dark theme");
});

test("light theme tokens are periwinkle", () => {
  const css = read("src/app/globals.css");
  assert.match(css, /--k-accent: #376DBE;/);
  assert.match(css, /--k-btn: #376DBE;/);
  assert.match(css, /--mark-tile: #7EA5DE;/);
  assert.match(css, /--u-accent: #376DBE;/);
});

test("the old blues are gone from the theme files", () => {
  for (const f of ["src/app/globals.css", "src/styles/tokens.css"]) {
    assert.doesNotMatch(read(f), /#3B82F6|#007AFF|#0A84FF|#2F6BFF/i, f);
  }
});

test("the app logo is the K-with-wing mark", () => {
  assert.doesNotMatch(read("src/app/app/shell.tsx"), /logo: "K"/);
});
