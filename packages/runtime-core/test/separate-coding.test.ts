import { createHash } from 'node:crypto';
import { beforeAll, describe, expect, test } from 'vitest';
import { separateCoding, type Bundle, type CodingFile } from '@answerfield/bundle';
import { codeResponses, createBookletInstance, createItemInstance } from '../src/index.js';
import { workspace } from './workspace.js';
import { all, find } from './tree.js';

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');

let combined: Bundle;
let delivered: Bundle;
let coding: CodingFile;

beforeAll(async () => {
    combined = (await workspace()).compile('booklet.af').bundle;
    ({ bundle: delivered, coding } = separateCoding(combined, sha256));
});

describe('Kodierung getrennt vom Bundle', () => {
    test('das ausgelieferte Bundle hat keine Kodierung und keine Rückmeldungen, jede Aufgabe einen Hash', () => {
        expect(delivered.coding).toBe('separate');
        expect(delivered.codings).toEqual([]);
        expect(delivered.feedback).toBeUndefined();
        expect(delivered.items.every(i => /^sha256:[0-9a-f]{64}$/.test(i.hash ?? ''))).toBe(true);
        // apart from the hash the items are unchanged
        expect(delivered.items.map(({ hash: _hash, ...rest }) => rest)).toEqual(combined.items);
    });

    test('die Kodierdatei trägt Regeln, Antwortschema und Hash je Aufgabe, dazu die Aufgaben des Testhefts', () => {
        expect(coding.format).toBe('af-coding');
        expect(coding.version).toBe(combined.version);
        const first = coding.items.find(i => i.name === 'fraction1')!;
        const def = combined.codings.find(c => c.item === 'fraction1')!;
        expect(first.rules).toEqual(def.rules);
        expect(first.scores).toEqual(def.scores);
        expect(first.variables).toEqual(combined.items.find(i => i.name === 'fraction1')!.variables);
        expect(first.hash).toBe(delivered.items.find(i => i.name === 'fraction1')!.hash);
        expect(coding.booklets).toEqual([{ name: 'brueche', items: ['fraction1', 'fraction2', 'fraction3'] }]);
        expect(coding.items.map(i => i.name)).toEqual(['fraction1', 'fraction2', 'fraction3']);
    });

    test('mit der Kodierdatei entstehen dieselben Codes wie mit dem gemeinsamen Bundle', () => {
        const run = (bundle: Bundle) => {
            const instance = createItemInstance(bundle, 'fraction1');
            find(instance.nodes, 'input', 'gekürzter Bruch').emit('bind', '6/8');
            all(instance.nodes, 'toggle')[1].emit('check');
            return instance.responses();
        };
        const responses = run(delivered);
        expect(responses.hash).toBe(delivered.items.find(i => i.name === 'fraction1')!.hash);
        expect(codeResponses(coding, responses)).toEqual(codeResponses(combined, run(combined)));
        expect(codeResponses(coding, responses).variables.reduce).toEqual({ code: 2, label: 'richtig, nicht gekürzt', score: 0 });
    });

    test('ein Bundle mit getrennter Kodierung kodiert nicht, auch nicht im Testheft', () => {
        const instance = createItemInstance(delivered, 'fraction1');
        expect(() => codeResponses(delivered, instance.responses())).toThrow(/eigenen Kodierdatei/);
        const booklet = createBookletInstance(delivered, 'brueche', { now: () => 0 });
        expect(() => booklet.coding()).toThrow(/eigenen Kodierdatei/);
        expect(booklet.responses().map(r => codeResponses(coding, r).item)).toEqual(['fraction1', 'fraction2', 'fraction3']);
    });

    test('Antworten einer anderen Fassung der Aufgabe passen nicht zur Kodierdatei', () => {
        const responses = createItemInstance(delivered, 'fraction1').responses();
        expect(() => codeResponses(coding, { ...responses, hash: 'sha256:0' })).toThrow(/verschiedenen Fassungen/);
        // without a hash (e.g. responses from a bundle with its coding) there is nothing to compare
        const { hash: _hash, ...plain } = responses;
        expect(codeResponses(coding, plain).variables.reduce).toEqual({ missing: 'omitted' });
    });

    test('nicht trennbar: Dev-Bundle und schon getrenntes Bundle', () => {
        expect(() => separateCoding({ ...combined, dev: true }, sha256)).toThrow(/Dev-Bundle/);
        expect(() => separateCoding(delivered, sha256)).toThrow(/schon getrennt/);
    });
});
