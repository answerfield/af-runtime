import { join } from 'node:path';
import { workspace as workspaceIn } from '@answerfield/compiler/testing';
import { LIBRARY as STD } from '@answerfield/stdlib';

/** Loads this package's own fixtures (`test/fixtures`) plus inline sources into one workspace, with std (the official libraries test themselves against the runtime). */
export const workspace = (extra: Record<string, string> = {}) => workspaceIn(extra, join(__dirname, 'fixtures'), { libraries: [STD] });
