/* One file out of six: inlines every <script src> into index.html.
   Usage: node tools/bundle.mjs [out.html]  (default dist/planet-war.html) */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = resolve(root, process.argv[2] || 'dist/planet-war.html');

const html = readFileSync(resolve(root, 'index.html'), 'utf8');
const inline = html.replace(/<script src="([^"]+)"><\/script>/g, (_, src) => {
  const code = readFileSync(resolve(root, src), 'utf8');
  /* a closing tag inside a string would end the inline block early */
  return `<script>\n${code.replace(/<\/script>/gi, '<\\/script>')}\n</script>`;
});

mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, inline);
console.log(`${out} — ${(inline.length / 1024).toFixed(0)} KB, ${(inline.match(/<script>/g) || []).length} scripts inlined`);
