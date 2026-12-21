/* Baut die App nach docs/ (nicht im Repository; der Workflow .github/workflows/pages.yml lädt docs/ zu GitHub Pages hoch).
   Aufruf: npm run build
   - setzt den Katalog (data/catalog.json) in index.html ein
   - kopiert Bibliotheken aus node_modules nach docs/vendor, verkleinert die großen mit terser, legt Lizenzen bei
   - erzeugt den Service Worker mit Prüfsumme und Liste aller Dateien
   - zählt die Versionsnummer hoch, wenn sich die App gegenüber der veröffentlichten geändert hat (siehe unten)
   - bricht ab, wenn in den Texten Gedankenstriche stehen */
import { readFile, writeFile, mkdir, rm, copyFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { minify } from 'terser';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'src');
const OUT = path.join(ROOT, 'docs');
const NM = path.join(ROOT, 'node_modules');

const read = p => readFile(p, 'utf8');
const PKG = JSON.parse(await readFile(path.join(ROOT, 'package.json'), 'utf8'));
async function put(rel, data){
  const p = path.join(OUT, rel);
  await mkdir(path.dirname(p), { recursive: true });
  await writeFile(p, data);
}
async function copy(from, rel){
  const p = path.join(OUT, rel);
  await mkdir(path.dirname(p), { recursive: true });
  await copyFile(from, p);
}
async function mini(code, module){
  const r = await minify(code, { module, compress: { passes: 2 }, mangle: true, format: { comments: /@license|@preserve|^!/ } });
  return r.code;
}
async function walk(dir, base = dir){
  const out = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...await walk(p, base));
    else out.push(path.relative(base, p).split(path.sep).join('/'));
  }
  return out.sort();
}

/* Texte ohne Gedankenstriche (Regel des Projekts); der Katalog wird extra geprüft */
function noDashes(name, text){
  const hits = [...text.matchAll(/[–—]/g)];
  if (hits.length) throw new Error(`${name}: ${hits.length} Gedankenstrich(e), zum Beispiel bei Zeichen ${hits[0].index}`);
}

await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });

/* Katalog */
const catalog = JSON.parse(await read(path.join(ROOT, 'data', 'catalog.json')));
const catJs = JSON.stringify(catalog).replace(/</g, '\\u003c');
noDashes('data/catalog.json', catJs);

/* Seite */
let html = await read(path.join(SRC, 'index.html'));
noDashes('src/index.html', html);
if (!html.includes('/*CATALOG*/')) throw new Error('Platzhalter /*CATALOG*/ fehlt');
if (!html.includes('/*APPVERSION*/')) throw new Error('Platzhalter /*APPVERSION*/ fehlt');
html = html.replace('/*CATALOG*/', () => catJs);
await put('index.html', html);
/* Klaus-Dieters Stimme: je Datei ein Fingerabdruck des Inhalts, hummel.js hängt ihn an die Adresse (?v=...) */
const TON = {};
for (const f of await readdir(path.join(SRC, 'ton'))) TON[f] = createHash('sha256').update(await readFile(path.join(SRC, 'ton', f))).digest('hex').slice(0, 10);
for (const f of ['app.css', 'app.js', 'scene.js', 'reader.js', 'melden.js', 'hummel.js', 'hummel3d.js']) {
  let code = await read(path.join(SRC, f));
  if (f === 'hummel.js') {
    if (!code.includes('/*TON*/{}')) throw new Error('Platzhalter /*TON*/{} fehlt in hummel.js');
    code = code.replace('/*TON*/{}', JSON.stringify(TON));
  }
  noDashes('src/' + f, code);
  if (f === 'app.css') await put(f, code);
  else await put(f, await mini(code, f !== 'app.js'));
}
await copy(path.join(SRC, 'manifest.webmanifest'), 'manifest.webmanifest');
for (const f of await readdir(path.join(SRC, 'icons'))) await copy(path.join(SRC, 'icons', f), 'icons/' + f);
/* Klaus-Dieters Stimme: kommt in die Prüfsumme, wird aber nicht vorgeladen (knapp 2 MB), sondern erst beim Abspielen geholt */
for (const f of await readdir(path.join(SRC, 'ton'))) await copy(path.join(SRC, 'ton', f), 'ton/' + f);
await put('.nojekyll', '');

/* Schrift */
const FONT = path.join(NM, '@fontsource-variable', 'hanken-grotesk');
await copy(path.join(FONT, 'files', 'hanken-grotesk-latin-wght-normal.woff2'), 'fonts/hanken-grotesk-latin-wght-normal.woff2');

/* Bibliotheken */
const THREE = path.join(NM, 'three');
await put('vendor/three.module.js', await mini(await read(path.join(THREE, 'build', 'three.module.js')), true));
await put('vendor/three.core.js', await mini(await read(path.join(THREE, 'build', 'three.core.js')), true));
for (const a of ['geometries/RoundedBoxGeometry.js', 'environments/RoomEnvironment.js']) {
  await put('vendor/addons/' + a, await mini(await read(path.join(THREE, 'examples', 'jsm', a)), true));
}
await copy(path.join(NM, 'lenis', 'dist', 'lenis.min.js'), 'vendor/lenis.min.js');
await copy(path.join(NM, 'marked', 'lib', 'marked.esm.js'), 'vendor/marked.esm.js');
await copy(path.join(NM, 'dompurify', 'dist', 'purify.es.mjs'), 'vendor/purify.es.mjs');
/* KaTeX für Formeln: nur die woff2-Schriften (können alle aktuellen Browser), die CSS-Zeilen für woff und ttf fallen weg */
const KATEX = path.join(NM, 'katex', 'dist');
await put('vendor/katex/katex.mjs', await mini(await read(path.join(KATEX, 'katex.mjs')), true));
const katexCss = (await read(path.join(KATEX, 'katex-swap.min.css'))).replace(/,url\(fonts\/[^)]+\.(woff|ttf)\) format\("(woff|truetype)"\)/g, '');
if (/\.(woff|ttf)\)/.test(katexCss)) throw new Error('KaTeX-CSS: woff- oder ttf-Schrift übrig, Muster in build.mjs anpassen');
await put('vendor/katex/katex.min.css', katexCss);
for (const f of await readdir(path.join(KATEX, 'fonts'))) if (f.endsWith('.woff2')) await copy(path.join(KATEX, 'fonts', f), 'vendor/katex/fonts/' + f);

/* Mermaid für Diagramme: nur die .mjs-Dateien (ohne Source-Maps, rund 3,5 MB). Sie kommen NICHT in den Vorlade-Speicher,
   sondern lädt der Service Worker erst beim ersten Diagramm und behält sie danach (eigener Speicher, siehe sw.js) */
const MERMAID = path.join(NM, 'mermaid', 'dist');
const MERMAID_VERSION = JSON.parse(await read(path.join(NM, 'mermaid', 'package.json'))).version;
await copy(path.join(MERMAID, 'mermaid.esm.min.mjs'), 'vendor/mermaid/mermaid.esm.min.mjs');
for (const f of await readdir(path.join(MERMAID, 'chunks', 'mermaid.esm.min'))) {
  if (f.endsWith('.mjs')) await copy(path.join(MERMAID, 'chunks', 'mermaid.esm.min', f), 'vendor/mermaid/chunks/mermaid.esm.min/' + f);
}
await copy(path.join(NM, 'mermaid', 'LICENSE'), 'vendor/LICENSES/mermaid.txt');

/* Lizenzen der mitgelieferten Bibliotheken und der Schrift */
const pkgs = PKG.dependencies;
await copy(path.join(THREE, 'LICENSE'), 'vendor/LICENSES/three.txt');
await copy(path.join(NM, 'lenis', 'LICENSE'), 'vendor/LICENSES/lenis.txt');
await copy(path.join(NM, 'marked', 'LICENSE.md'), 'vendor/LICENSES/marked.md');
await copy(path.join(NM, 'dompurify', 'LICENSE'), 'vendor/LICENSES/dompurify.txt');
await copy(path.join(NM, 'katex', 'LICENSE'), 'vendor/LICENSES/katex.txt');
await copy(path.join(FONT, 'LICENSE'), 'vendor/LICENSES/hanken-grotesk-OFL.txt');
await put('vendor/LICENSES/README.txt', 'Mitgelieferte Bibliotheken und Schrift:\n' +
  Object.entries(pkgs).map(([k, v]) => `- ${k} ${v}`).join('\n') + '\n');

/* Service Worker: Prüfsumme über alle Dateien, Liste zum Vorladen */
const files = (await walk(OUT)).filter(f => f !== '.nojekyll' && !f.startsWith('vendor/LICENSES/'));
const vorladen = files.filter(f => !f.startsWith('ton/') && !f.startsWith('vendor/mermaid/'));
const basis = PKG.version.split('.').slice(0, 2).join('.');
const hash = createHash('sha256');
hash.update(basis);
for (const f of files) { hash.update(f); hash.update(await readFile(path.join(OUT, f))); }
const version = hash.digest('hex').slice(0, 12);

/* Versionsnummer für Menschen, zum Beispiel 1.0.7. Die ersten zwei Stellen stehen in package.json ("version": "1.0.0"),
   die letzte zählt der Build selbst: Er liest version.json der veröffentlichten App (APP_URL, im Workflow gesetzt).
   Gleiche Prüfsumme heißt gleiche Nummer, sonst eins höher. Damit steigt sie genau dann, wenn die App "Neu laden" anbietet,
   auch wenn nur neue Artikel dazugekommen sind. Wer in package.json 1.1.0 einträgt, fängt bei 1.1.0 wieder an.
   Ohne APP_URL (lokal) heißt sie 1.0.x-lokal. */
async function liveVersion(url){
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(new URL('version.json', url), { cache: 'no-store' });
      if (r.status === 404) return null;
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return await r.json();
    } catch (e) {
      if (i === 3) throw new Error(`version.json der veröffentlichten App nicht lesbar (${e.message}), ohne sie könnte die Versionsnummer zurückspringen`);
      await new Promise(ok => setTimeout(ok, 3000 * i));
    }
  }
}
let appVersion = basis + '.x-lokal', vorher = null;
if (process.env.APP_URL) {
  vorher = await liveVersion(process.env.APP_URL);
  const m = vorher && /^(\d+\.\d+)\.(\d+)$/.exec(vorher.version);
  appVersion = !m || m[1] !== basis ? basis + '.0' : vorher.hash === version ? vorher.version : `${basis}.${Number(m[2]) + 1}`;
}
await put('index.html', (await read(path.join(OUT, 'index.html'))).replace('/*APPVERSION*/', appVersion));

let sw = await read(path.join(SRC, 'sw.js'));
noDashes('src/sw.js', sw);
sw = sw.replace("'/*VERSION*/'", `'${version}'`).replace("'/*MERMAID*/'", `'${MERMAID_VERSION}'`).replace('/*PRECACHE*/[]', JSON.stringify(['./', ...vorladen]));
await put('sw.js', await mini(sw, false));
/* nicht vorgeladen: der nächste Build und die App selbst (Hinweis "Neu laden") fragen sie frisch ab */
await put('version.json', JSON.stringify({ version: appVersion, hash: version, stand: catalog.stand, artikel: catalog.artikel.length }) + '\n');

let total = 0;
for (const f of await walk(OUT)) total += (await readFile(path.join(OUT, f))).length;
console.log(`docs/ gebaut: ${files.length + 1} Dateien vorgeladen, ${(total / 1024).toFixed(0)} KB gesamt, Version ${appVersion} (Prüfsumme ${version}` +
  `${vorher ? `, veröffentlicht ist ${vorher.version}` : process.env.APP_URL ? ', erste Version mit Nummer' : ''}), ${catalog.artikel.length} Artikel (Stand ${catalog.stand})`);
