import { beforeAll, describe, expect, test } from 'vitest';
import type { Bundle } from '@answerfield/bundle';
import { workspace } from '@answerfield/compiler/testing';
import { LIBRARY as STD } from '@answerfield/stdlib';
import { createVeronaPlayer, downloadResolver, toIqbResponses, toIqbValue, type PlayerMetadata } from '../src/index.js';

const SOURCE = `
    item p1 "Zwei Seiten" {
      page { a = Gap("Erste Frage") }
      page { b = Choice("Zweite Frage", ["ja", "nein"]) }
    }
    coding p1 { a: correct(a == "42") }`;

const METADATA: PlayerMetadata = {
    id: 'answerfield-player', type: 'PLAYER', version: '0.1.0', specVersion: '6.0', metadataVersion: '3.1', name: [{ lang: 'de', value: 'AF' }]
};

let definition: string;
beforeAll(async () => {
    const { compile } = await workspace({ unit: SOURCE }, undefined, { libraries: [STD] });
    definition = JSON.stringify(compile('unit').bundle satisfies Bundle);
});

const flush = () => new Promise<void>(resolve => queueMicrotask(resolve));
const input = (label: string) => document.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;

/** Player in a fresh document; `sent` collects the messages to the host. */
function setup() {
    document.body.innerHTML = '<main id="unit"></main>';
    const sent: Record<string, any>[] = [];
    const player = createVeronaPlayer(document.getElementById('unit')!, METADATA, m => sent.push(m as Record<string, any>));
    const last = (type: string) => sent.filter(m => m.type === type).at(-1)!;
    return { player, sent, last };
}

describe('Verona-Player', () => {
    test('Start, Seiten, Antworten im IQB-Format, Fortschritt, Wiederaufnahme', async () => {
        const { player, sent, last } = setup();
        // Testcenter reads metadata.specVersion: an object, not a string
        expect(sent[0]).toEqual({ type: 'vopReadyNotification', metadata: METADATA });

        player.receive({ type: 'vopStartCommand', sessionId: 's1', unitDefinition: definition, playerConfig: { pagingMode: 'separate' } });
        await flush();
        let state = last('vopStateChangedNotification');
        expect(state).toMatchObject({
            sessionId: 's1',
            unitState: { presentationProgress: 'some', responseProgress: 'none', unitStateDataType: 'iqb-standard@1.0' },
            playerState: { validPages: [{ id: '1', label: '1' }, { id: '2', label: '2' }], currentPage: '1' }
        });
        expect(typeof state.timeStamp).toBe('number');

        input('Erste Frage').value = '42';
        input('Erste Frage').dispatchEvent(new Event('input'));
        player.receive({ type: 'vopPageNavigationCommand', sessionId: 's1', target: '2' });
        await flush();
        state = last('vopStateChangedNotification');
        expect(state.unitState.presentationProgress).toBe('complete');
        expect(state.unitState.responseProgress).toBe('some');
        expect(state.playerState.currentPage).toBe('2');
        expect(JSON.parse(state.unitState.dataParts.responses)).toEqual([
            { id: 'a', status: 'VALUE_CHANGED', value: '42' },
            { id: 'b', status: 'DISPLAYED', value: [] }
        ]);
        expect(state.log.map((l: { key: string }) => l.key)).toContain('input.bind');
        // our data part carries the response set too, for af code
        expect(JSON.parse(state.unitState.dataParts.answerfield).responses).toMatchObject({ variables: { a: { value: '42', changed: true } } });

        // messages of another session are ignored
        player.receive({ type: 'vopPageNavigationCommand', sessionId: 'fremd', target: '1' });
        await flush();
        expect(last('vopStateChangedNotification').playerState.currentPage).toBe('2');

        // restart with the stored data parts: responses and seen pages come back
        const { player: again, last: lastAgain } = setup();
        again.receive({ type: 'vopStartCommand', sessionId: 's2', unitDefinition: definition, unitState: { dataParts: state.unitState.dataParts } });
        await flush();
        expect(lastAgain('vopStateChangedNotification').playerState.currentPage).toBe('2');
        expect(lastAgain('vopStateChangedNotification').unitState.presentationProgress).toBe('complete');
        expect(JSON.parse(lastAgain('vopStateChangedNotification').unitState.dataParts.responses)[0].value).toBe('42');
        player.dispose();
        again.dispose();
    });

    test('eigene Seitenknöpfe, Bitte um nächste Unit, abgelehnte Navigation (Enums auch in 7.0-Schreibweise)', async () => {
        const { player, last } = setup();
        player.receive({
            type: 'vopStartCommand', sessionId: 's', unitDefinition: definition,
            playerConfig: { pagingMode: 'BUTTONS', enabledNavigationTargets: ['NEXT'], logPolicy: 'DISABLED' }
        });
        await flush();
        expect(last('vopStateChangedNotification').log).toBeUndefined();
        const button = (text: string) => [...document.querySelectorAll('.afv-nav button')].find(b => b.textContent === text) as HTMLButtonElement | undefined;
        button('Weiter')!.click();
        await flush();
        expect(last('vopStateChangedNotification').playerState.currentPage).toBe('2');
        button('Nächste Aufgabe')!.click();
        expect(last('vopUnitNavigationRequestedNotification')).toEqual({ type: 'vopUnitNavigationRequestedNotification', sessionId: 's', target: 'next' });

        player.receive({ type: 'vopNavigationDeniedNotification', sessionId: 's', reason: ['responsesIncomplete'] });
        expect(document.querySelector('.afv-notice')?.textContent).toBe('Bitte beantworte zuerst alle Fragen.');
        player.dispose();
    });

    test('kaputte oder fehlende Definition: Laufzeitfehler an den Host', () => {
        const { player, last } = setup();
        player.receive({ type: 'vopStartCommand', sessionId: 's', unitDefinition: '<xml/>' });
        expect(last('vopRuntimeErrorNotification')).toMatchObject({ sessionId: 's', code: 'UNIT_DEFINITION_NOT_READABLE' });
        player.receive({ type: 'vopStartCommand', sessionId: 's' });
        expect(last('vopRuntimeErrorNotification').code).toBe('UNIT_DEFINITION_MISSING');
        player.receive({ type: 'vopStartCommand', sessionId: 's', unitDefinition: JSON.stringify({ format: 'af-bundle', version: '9.0', items: [] }) });
        expect(last('vopRuntimeErrorNotification').message).toMatch(/Bundle-Version 9.0/);
        player.dispose();
    });
});

describe('IQB-Werte', () => {
    test('Skalare und gleichartige Listen bleiben, Brüche in Zahlenlisten werden Text, Strukturen JSON', () => {
        expect(toIqbValue(3)).toBe(3);
        expect(toIqbValue(['a', null])).toEqual(['a', null]);
        expect(toIqbValue([1, '1/3'])).toEqual(['1', '1/3']);
        expect(toIqbValue({ x: 1, y: 2 })).toBe('{"x":1,"y":2}');
        expect(toIqbValue([[1, 2]])).toBe('[[1,2]]');
        expect(toIqbResponses({ item: 'i', accommodations: [], variables: { 'a.b': { value: null, changed: false, displayed: false } } }))
            .toEqual([{ id: 'a_b', status: 'UNSET', value: null }]);
    });

    test('Medien unter directDownloadUrl nach Hash, sonst nach Pfad', () => {
        const resolve = downloadResolver('/fs/file/tok/ws_1/Resource');
        expect(resolve('bilder/kreis.svg', { hash: 'sha256:abc', size: 1, type: 'image/svg+xml' })).toBe('/fs/file/tok/ws_1/Resource/abc.svg');
        expect(resolve('mein bild.png', undefined)).toBe('/fs/file/tok/ws_1/Resource/mein%20bild.png');
    });
});
