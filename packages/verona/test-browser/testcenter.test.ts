// The test page plays the IQB Testcenter: it loads the built player via `srcdoc`, sends the messages the Testcenter
// sends (sessionId = unit alias, relative directDownloadUrl, stateReportPolicy for old players) and reads the replies.
import { afterEach, describe, expect, inject, test } from 'vitest';

type Message = Record<string, any>;

/** Workspace folder as served by Vite; relative like the Testcenter's directDownloadUrl. */
const WORKSPACE = inject('workspace');
const PLAYER = `${WORKSPACE}/${inject('player')}`;
const frames: HTMLIFrameElement[] = [];
afterEach(() => frames.splice(0).forEach(f => f.remove()));

/** A player in a fresh iframe, started once it reports ready. */
async function startPlayer(dataParts: Record<string, string> = {}, definition?: string) {
    const frame = document.createElement('iframe');
    frame.style.width = '800px';
    frame.style.height = '600px';
    document.body.append(frame);
    frames.push(frame);
    const messages: Message[] = [];
    window.addEventListener('message', e => {
        if (e.source === frame.contentWindow) messages.push(e.data);
    });
    /** The first message from index `from` on that matches. */
    const next = (match: (m: Message) => boolean, from = 0) =>
        expect.poll(() => messages.slice(from).find(match), { timeout: 5000 }).toBeTruthy().then(() => messages.slice(from).find(match)!);
    const latestState = () => messages.filter(m => m.type === 'vopStateChangedNotification').at(-1)!;
    const post = (message: Message) => frame.contentWindow!.postMessage(message, '*');

    frame.srcdoc = await (await fetch(PLAYER)).text();
    const ready = await next(m => m.type === 'vopReadyNotification');
    post({
        type: 'vopStartCommand',
        sessionId: 'kreis',
        unitDefinition: definition ?? await (await fetch(`${WORKSPACE}/kreis.voud`)).text(),
        unitDefinitionType: inject('player').replace(/\.html$/, ''),
        unitState: { dataParts },
        playerConfig: {
            stateReportPolicy: 'eager', pagingMode: 'separate', logPolicy: 'rich', unitNumber: 1, unitTitle: 'Test',
            unitId: 'kreis', enabledNavigationTargets: ['next', 'previous', 'first', 'last', 'end'], directDownloadUrl: WORKSPACE
        }
    });
    const doc = () => frame.contentDocument!;
    const type = (label: string, value: string) => {
        const input = doc().querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
        input.value = value;
        input.dispatchEvent(new (frame.contentWindow as unknown as typeof window).Event('input'));
    };
    return { ready, messages, next, latestState, post, doc, type };
}

const responses = (state: Message) => JSON.parse(state.unitState.dataParts.responses) as { id: string; status: string; value: unknown }[];

describe('Verona-Player im Testcenter-Ablauf', () => {
    test('Metadaten, Start, Medien über directDownloadUrl, Antworten, Seiten, Wiederaufnahme', async () => {
        const p = await startPlayer();
        expect(p.ready.metadata).toMatchObject({ id: 'answerfield-player', type: 'PLAYER', specVersion: '6.0', metadataVersion: '3.1' });

        const first = await p.next(m => m.type === 'vopStateChangedNotification');
        expect(first).toMatchObject({
            sessionId: 'kreis',
            unitState: { presentationProgress: 'some', responseProgress: 'none', unitStateDataType: 'iqb-standard@1.0' },
            playerState: { validPages: [{ id: '1', label: '1' }, { id: '2', label: '2' }], currentPage: '1' }
        });

        // the image comes from the workspace by its content-hashed name
        await expect.poll(() => {
            const img = p.doc().querySelector<HTMLImageElement>('img[alt="Ein Kreis"]');
            return img?.complete && img.naturalWidth > 0;
        }).toBe(true);

        p.type('Erste Frage', '42');
        await expect.poll(() => responses(p.latestState())[0]).toEqual({ id: 'a', status: 'VALUE_CHANGED', value: '42' });

        p.post({ type: 'vopPageNavigationCommand', sessionId: 'kreis', target: '2' });
        await expect.poll(() => p.latestState().playerState.currentPage).toBe('2');
        expect(p.latestState().unitState.presentationProgress).toBe('complete');
        expect(p.messages.some(m => m.type === 'vopStateChangedNotification' && m.log?.length > 0)).toBe(true);

        // the Testcenter sends the stored data parts back on return
        const again = await startPlayer(p.latestState().unitState.dataParts);
        const resumed = await again.next(m => m.type === 'vopStateChangedNotification');
        expect(resumed.playerState.currentPage).toBe('2');
        expect(resumed.unitState.presentationProgress).toBe('complete');
        expect(responses(resumed)[0].value).toBe('42');
    });

    test('abgelehnte Navigation: Hinweis und erste ungesehene Seite', async () => {
        const p = await startPlayer();
        await p.next(m => m.type === 'vopStateChangedNotification');
        p.post({ type: 'vopNavigationDeniedNotification', sessionId: 'kreis', reason: ['presentationIncomplete', 'responsesIncomplete'] });
        await expect.poll(() => p.doc().querySelector('.afv-notice')?.textContent)
            .toBe('Bitte sieh dir zuerst alle Seiten an. Bitte beantworte zuerst alle Fragen.');
        await expect.poll(() => p.latestState().playerState.currentPage).toBe('2');
    });

    test('unlesbare Definition: Laufzeitfehler an den Host', async () => {
        const p = await startPlayer({}, '{"kein": "Bundle"}');
        expect(await p.next(m => m.type === 'vopRuntimeErrorNotification')).toMatchObject({ sessionId: 'kreis', code: 'UNIT_DEFINITION_NOT_READABLE' });
    });
});
