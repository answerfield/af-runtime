// Writes AF items as a Testcenter workspace, as `af export verona` does: player, units with their definitions (without
// coding), booklet, logins and media by hashed name; the coding file goes to `<out>.coding.json`, outside the workspace. `sorted` puts the files into the folders of a workspace on the server
// (Resource, Unit, Booklet, Testtakers), which the Testcenter reads when it initializes.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assetFileName, separateCoding } from '@answerfield/bundle';
import { workspace } from '@answerfield/compiler/testing';
import { LIBRARY as STD } from '@answerfield/stdlib';
import { veronaWorkspace } from '../out/workspace.js';

const DIST = join(dirname(fileURLToPath(import.meta.url)), '../dist');
// Name and reference follow the package version (major.minor), as build.mjs names the file.
const [major, minor] = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version.split('.');
export const PLAYER = `answerfield-player-${major}.${minor}.html`;
export const REFERENCE = `answerfield-player@${major}.${minor}`;

/** Compiles `file` in folder `root` and writes the workspace to `out` (emptied first), the coding file to `coding`. */
export async function writeWorkspace(root, file, out, { sorted = false, coding: codingFile = `${out}.coding.json` } = {}) {
    const { compile } = await workspace({}, root, { libraries: [STD] });
    const result = compile(file, { noFeedback: true });
    if (result.errors.length > 0) throw new Error(result.errors.map(e => e.message).join('\n'));
    const files = {};
    for (const [path, uri] of Object.entries(result.assets)) {
        const data = readFileSync(fileURLToPath(uri));
        const info = { hash: `sha256:${createHash('sha256').update(data).digest('hex')}`, size: data.length, type: 'application/octet-stream' };
        (result.bundle.assets ??= {})[path] = info;
        files[assetFileName(path, info)] = data;
    }
    const { bundle, coding } = separateCoding(result.bundle, text => createHash('sha256').update(text).digest('hex'));
    Object.assign(files, veronaWorkspace(bundle, file.replace(/\.af$/, ''), REFERENCE).files);
    files[PLAYER] = readFileSync(join(DIST, PLAYER));

    rmSync(out, { recursive: true, force: true });
    mkdirSync(dirname(codingFile), { recursive: true });
    writeFileSync(codingFile, `${JSON.stringify(coding)}\n`);
    for (const [name, content] of Object.entries(files)) {
        const target = join(out, sorted ? folder(name) : '', name);
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, content);
    }
}

function folder(name) {
    if (name === 'testtakers.xml') return 'Testtakers';
    if (name.endsWith('.booklet.xml')) return 'Booklet';
    if (name.endsWith('.xml')) return 'Unit';
    return 'Resource';
}
