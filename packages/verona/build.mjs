// Builds the Verona player as one self-contained HTML file: dist/answerfield-player-<major>.<minor>.html, with its
// metadata (plugin metadata 3.1) as JSON-LD. Testcenter matches units to players by id and major.minor. The file is
// Apache-2.0; the licenses of the bundled third-party packages are appended as a comment.
import * as esbuild from 'esbuild';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const pkg = JSON.parse(readFileSync(join(here, 'package.json'), 'utf8'));
const { BUNDLE_VERSION } = await import('@answerfield/bundle');
const { SPEC_VERSION } = await import('./out/protocol.js');

const ID = 'answerfield-player';
const [major, minor] = pkg.version.split('.');

const metadata = {
    id: ID,
    type: 'PLAYER',
    version: pkg.version,
    specVersion: SPEC_VERSION,
    metadataVersion: '3.1',
    model: `af-bundle@${BUNDLE_VERSION}`,
    name: [{ lang: 'de', value: 'answerfield-Player' }, { lang: 'en', value: 'answerfield player' }],
    description: [
        { lang: 'de', value: `Spielt AF-Aufgaben (Bundle-Format ${BUNDLE_VERSION}).` },
        { lang: 'en', value: `Plays AF items (bundle format ${BUNDLE_VERSION}).` }
    ],
    code: { licenseType: 'Apache-2.0', licenseUrl: 'https://www.apache.org/licenses/LICENSE-2.0' }
};

const result = await esbuild.build({
    entryPoints: [join(here, 'src/main.ts')],
    bundle: true,
    write: false,
    format: 'iife',
    platform: 'browser',
    target: 'es2022',
    conditions: ['af-source'],
    // practice mode is never used here; the dynamic import stays unresolved and is never called
    external: ['@answerfield/practice'],
    minify: true,
    legalComments: 'none',
    metafile: true,
    logLevel: 'warning'
});
// Third-party packages in the bundle and their license texts (MIT and the like require the notice to be kept)
const packages = [...new Set(Object.keys(result.metafile.inputs)
    .map(f => /node_modules\/((?:@[^/]+\/)?[^/]+)\//.exec(f)?.[1]).filter(Boolean))].sort();
const notices = packages.map(name => {
    const dir = join(here, '../../node_modules', name);
    const license = ['LICENSE', 'LICENSE.md', 'LICENSE.txt'].map(f => join(dir, f)).find(f => existsSync(f));
    if (!license) throw new Error(`Keine Lizenzdatei für ${name}`);
    const { version } = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
    return `${name} ${version}\n\n${readFileSync(license, 'utf8').trim()}`;
});
const legal = [
    `answerfield-Player ${pkg.version}. Copyright 2026 indibit GmbH. Licensed under the Apache License, Version 2.0`,
    '(https://www.apache.org/licenses/LICENSE-2.0).',
    ...(notices.length > 0 ? ['', 'Enthaltene Pakete Dritter:', '', notices.join('\n\n---\n\n')] : [])
].join('\n').replace(/--(?=>)/g, '- -');
const script = result.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');

const html = `<!doctype html>
<!--
${legal}
-->
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>answerfield-Player ${pkg.version}</title>
<script type="application/ld+json" id="plugin-metadata">${JSON.stringify(metadata, null, 2)}</script>
<style>
html, body { margin: 0; background: #fff; }
.afv-unit { padding: 16px; }
.afv-nav { display: flex; gap: 8px; justify-content: center; margin-top: 24px; }
.afv-nav button { font: inherit; padding: 6px 14px; }
.afv-notice { margin-top: 16px; padding: 8px 12px; border: 1px solid #c60; background: #fff4e5; }
.afv-error { margin: 16px; color: #a00; }
</style>
</head>
<body>
<main id="unit"></main>
<script>${script}</script>
</body>
</html>
`;

const out = join(here, 'dist');
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const file = join(out, `${ID}-${major}.${minor}.html`);
writeFileSync(file, html);
console.log(`${file} (${Math.round(html.length / 1024)} KB)`);
