import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

// The app's CSP (default-src 'self') drops inline style attributes and inline scripts: colours set through a style
// attribute come out black. Set styles through CSSOM (el.style.x = …), which the CSP allows.
const read = (dir, ext) => readdirSync(new URL(dir, import.meta.url)).filter((f) => f.endsWith(ext)).map((f) => [f, readFileSync(new URL(`${dir}${f}`, import.meta.url), 'utf8')]);

test('no inline style attribute in web code: style: in an attribute object, setAttribute("style"), style= in markup', () => {
  for (const [f, src] of read('../web/', '.js')) {
    const code = src.replace(/^\s*\/\/.*$/gm, '');
    assert.doesNotMatch(code, /setAttribute\(\s*['"]style['"]/, f);
    assert.doesNotMatch(code, /[{,]\s*style\s*:/, f);
    assert.doesNotMatch(code, /\sstyle=/, f);
  }
});

test("the Orca plugin's panel follows the same rule: no style attribute in its code or page", () => {
  for (const [f, src] of [...read('../plugin/src/', '.ts'), ...read('../plugin/src/', '.js'), ...read('../plugin/src/', '.html')]) {
    const code = src.replace(/^\s*\/\/.*$/gm, '');
    assert.doesNotMatch(code, /setAttribute\(\s*['"]style['"]/, f);
    assert.doesNotMatch(code, /[{,]\s*style\s*:/, f);
    assert.doesNotMatch(code, /\sstyle=/, f);
  }
});

test('the preview fixtures have no inline style or script either (the preview sends the same CSP)', () => {
  for (const [f, html] of [...read('../web/', '.html'), ...read('./fixtures/', '.html')]) {
    assert.doesNotMatch(html, /\sstyle=/, f);
    assert.doesNotMatch(html, /<script(?![^>]*\ssrc=)[^>]*>/, f);
  }
});
