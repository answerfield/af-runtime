// Node side of the browser test: writes the fixture as a Testcenter workspace into dist/e2e (testcenter/workspace.mjs,
// as `af export verona` does) and hands the folder to the test, which loads it via /@fs/.
import { join } from 'node:path';
import type { TestProject } from 'vitest/node';
import { PLAYER, writeWorkspace } from '../testcenter/workspace.mjs';

declare module 'vitest' {
    export interface ProvidedContext {
        workspace: string;
        /** File name of the built player, e.g. answerfield-player-0.2.html */
        player: string;
    }
}

export default async function setup(project: TestProject): Promise<void> {
    const out = join(__dirname, '../dist/e2e');
    await writeWorkspace(join(__dirname, 'fixtures'), 'kreis.af', out);
    project.provide('workspace', `/@fs${out}`);
    project.provide('player', PLAYER);
}
