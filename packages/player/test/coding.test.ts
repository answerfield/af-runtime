// @vitest-environment node
import { createHash } from 'node:crypto';
import { describe, expect, test } from 'vitest';
import { separateCoding } from '@answerfield/bundle';
import { workspace } from './workspace.js';

// A server codes without DOM: the coding entry point must load in Node, the main entry point (Web Components) cannot.
describe('Kodieren ohne Anzeige', () => {
    test('@answerfield/player/coding lädt in Node und kodiert mit der Kodierdatei, der Einstieg mit der Anzeige lädt nicht', async () => {
        expect(typeof globalThis.HTMLElement).toBe('undefined');
        const { codeResponses } = await import('@answerfield/player/coding');
        const { compile } = await workspace({ 'server.af': 'item s1 "Server" { a = Gap("Frage") }\ncoding s1 { a: correct(a == "42") }\n' });
        const { bundle, coding } = separateCoding(compile('server.af').bundle, text => createHash('sha256').update(text).digest('hex'));
        const responses = { item: 's1', hash: bundle.items[0].hash, accommodations: [], variables: { a: { value: '42', changed: true, displayed: true } } };
        expect(codeResponses(coding, responses).variables.a).toEqual({ code: 1, label: 'richtig', score: 1 });
        await expect(import('@answerfield/player')).rejects.toThrow(/HTMLElement/);
    });
});
