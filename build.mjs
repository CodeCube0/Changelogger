// Genera dist/ a partire da app/: index.html, style.css e app.js
// minificati, con il JavaScript anche offuscato.
// Uso: npm run build
import { readFile, writeFile, rm, mkdir } from 'node:fs/promises';
import { minify as minifyHtml } from 'html-minifier-terser';
import { minify as minifyJs } from 'terser';
import { transform as transformCss } from 'lightningcss';
import JavaScriptObfuscator from 'javascript-obfuscator';

const SRC = new URL('./app/', import.meta.url);
const OUT = new URL('./dist/', import.meta.url);
const read = (name) => readFile(new URL(name, SRC), 'utf8');

await rm(OUT, { recursive: true, force: true });
await mkdir(OUT);

// JS: prompts.js e app.js uniti in un'unica funzione, così nessun nome
// finisce nello scope globale e l'offuscatore può rinominarli tutti.
const source = `(function () {\n'use strict';\n${await read('prompts.js')}\n${await read('app.js')}\n})();`;
const { code: minified } = await minifyJs(source, { compress: { passes: 2 }, mangle: true });
const obfuscated = JavaScriptObfuscator.obfuscate(minified, {
  compact: true,
  identifierNamesGenerator: 'hexadecimal',
  stringArray: true,
  stringArrayEncoding: ['base64'],
  stringArrayThreshold: 0.75,
  stringArrayRotate: true,
  stringArrayShuffle: true,
  splitStrings: true,
  splitStringsChunkLength: 8,
  controlFlowFlattening: true,
  controlFlowFlatteningThreshold: 0.3,
  deadCodeInjection: false,
  selfDefending: false,
  unicodeEscapeSequence: false,
}).getObfuscatedCode();
await writeFile(new URL('app.js', OUT), obfuscated);

// CSS: solo minificazione (le classi sono usate da HTML e JS).
const { code: css } = transformCss({
  filename: 'style.css',
  code: Buffer.from(await read('style.css')),
  minify: true,
});
await writeFile(new URL('style.css', OUT), css);

// HTML: i due <script> diventano uno solo, poi minificazione.
const html = (await read('index.html')).replace(
  /\s*<script src="prompts\.js"><\/script>\s*<script src="app\.js"><\/script>/,
  '\n  <script src="app.js"></script>',
);
if (!html.includes('<script src="app.js"></script>') || html.includes('prompts.js')) {
  throw new Error('index.html: tag <script> non trovati, aggiorna build.mjs');
}
await writeFile(new URL('index.html', OUT), await minifyHtml(html, {
  collapseWhitespace: true,
  removeComments: true,
  removeAttributeQuotes: true,
  removeRedundantAttributes: true,
  collapseBooleanAttributes: true,
  minifyCSS: true,
  minifyJS: true,
}));

console.log('dist/ generata: index.html, style.css, app.js');
