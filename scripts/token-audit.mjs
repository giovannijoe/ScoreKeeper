#!/usr/bin/env node
// v0.9.5 (B-115): measure design-token debt in src/styles.css and inline TSX styles.
//   node scripts/token-audit.mjs          report counts and the remaining literal values
//   node scripts/token-audit.mjs --fix    replace exact token-equivalent font sizes, weights and radii in styles.css
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const root = process.cwd();
const cssPath = join(root, 'src/styles.css');
const tsxFiles = [];
const walk = dir => { for (const entry of readdirSync(dir, { withFileTypes: true })) { const p = join(dir, entry.name); if (entry.isDirectory()) walk(p); else if (/\.tsx$/.test(entry.name)) tsxFiles.push(p); } };
walk(join(root, 'src'));

const SIZE = { '0.625rem': '--text-3xs', '.625rem': '--text-3xs', '0.6875rem': '--text-2xs', '.6875rem': '--text-2xs', '0.75rem': '--text-xs', '.75rem': '--text-xs', '0.875rem': '--text-sm', '.875rem': '--text-sm', '1rem': '--text-md', '16px': '--text-md', '1.125rem': '--text-lg', '1.25rem': '--text-xl', '1.5rem': '--text-2xl', '2rem': '--display-sm', '2.5rem': '--display-md', '3rem': '--display-lg', '3.5rem': '--display-xl' };
const WEIGHT = { 400: '--weight-regular', 500: '--weight-medium', 600: '--weight-semibold', 700: '--weight-bold', 800: '--weight-heavy' };
const RADIUS = { '6px': '--radius-xs', '10px': '--radius-sm', '12px': '--radius-md', '16px': '--radius-lg', '999px': '--radius-pill' };

const declarations = (css, property) => [...css.matchAll(new RegExp(`${property}\\s*:\\s*([^;}]+)`, 'g'))].map(m => m[1].trim());
const literals = values => values.filter(v => !v.startsWith('var('));
function counts(css) {
  return {
    colourLiterals: (css.match(/#[0-9a-fA-F]{3,8}\b/g) ?? []).length + (css.match(/\b(?:rgb|hsl)a?\(/g) ?? []).length,
    fontSizeLiterals: literals(declarations(css, 'font-size')).length,
    fontWeightLiterals: declarations(css, 'font-weight').filter(v => /^\d+$/.test(v)).length,
    radiusLiterals: literals(declarations(css, 'border-radius')).length,
    pxValues: (css.match(/\b\d*\.?\d+px\b/g) ?? []).length,
    inlineStyles: tsxFiles.reduce((n, f) => n + (readFileSync(f, 'utf8').match(/style=\{\{/g) ?? []).length, 0),
    remaining: {
      fontSizes: [...new Set(literals(declarations(css, 'font-size')))],
      fontWeights: [...new Set(declarations(css, 'font-weight').filter(v => /^\d+$/.test(v)))],
      radii: [...new Set(literals(declarations(css, 'border-radius')))],
    },
  };
}

let css = readFileSync(cssPath, 'utf8');
if (process.argv.includes('--fix')) {
  const before = counts(css);
  css = css.replace(/font-size:\s*([^;}]+)/g, (all, value) => {
    const token = SIZE[value.trim()];
    return token ? `font-size: var(${token})` : all;
  });
  css = css.replace(/font-weight:\s*(\d+)/g, (all, value) => {
    const token = WEIGHT[Number(value)];
    return token ? `font-weight: var(${token})` : all;
  });
  css = css.replace(/border-radius:\s*([^;}]+)/g, (all, value) => {
    const token = RADIUS[value.trim()];
    return token ? `border-radius: var(${token})` : all;
  });
  writeFileSync(cssPath, css);
  console.log(JSON.stringify({ before, after: counts(css) }, null, 2));
} else {
  console.log(JSON.stringify(counts(css), null, 2));
}