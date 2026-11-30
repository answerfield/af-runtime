import { assetFileName, bundleProblem, type Bundle, type ResponseSet, type StateSnapshot } from '@answerfield/bundle';
import { mountItem, type AssetResolver, type ItemPlayer } from '@answerfield/player';
import {
    UNIT_STATE_DATA_TYPE, enumValue, isHostMessage, type HostMessage, type PlayerConfig, type PlayerMetadata, type StartCommand
} from './protocol.js';
import { presentationProgress, responseProgress, toIqbResponses } from './responses.js';

/** Data part with the IQB responses (read by IQB tools). */
export const RESPONSES_PART = 'responses';
/**
 * Data part with our resumable state and the pages seen (read by this player), and the responses as a response set
 * with version parameters and item hash (read by `af code`, which codes the Testcenter's results).
 */
export const STATE_PART = 'answerfield';

interface SavedState {
    state: StateSnapshot;
    seen: number[];
    responses?: ResponseSet;
}

/** A Verona player around one AF item; `receive` takes messages from the host, `post` sends to it. */
export interface VeronaPlayer {
    receive(data: unknown): void;
    dispose(): void;
}

/**
 * Starts the player in `element` and announces it with `vopReadyNotification`. The unit definition is an AF release
 * bundle (JSON) with one item; media are loaded from `directDownloadUrl` by their content-hashed file names.
 */
export function createVeronaPlayer(element: HTMLElement, metadata: PlayerMetadata, post: (message: object) => void): VeronaPlayer {
    const doc = element.ownerDocument;
    let session: Session | undefined;

    // Testcenter reads `metadata.specVersion`, so the metadata go as an object (as in Aspect), not as a string (7.0)
    post({ type: 'vopReadyNotification', metadata });

    const fail = (sessionId: string, code: string, message: string) => {
        post({ type: 'vopRuntimeErrorNotification', sessionId, code, message });
        element.replaceChildren(Object.assign(doc.createElement('p'), { className: 'afv-error', textContent: message }));
    };

    return {
        receive(data) {
            if (!isHostMessage(data)) return;
            if (data.type === 'vopStartCommand') {
                session?.dispose();
                session = undefined;
                if (!data.sessionId) return;
                const bundle = parseDefinition(data);
                if (typeof bundle === 'string') return fail(data.sessionId, bundle === MISSING ? 'UNIT_DEFINITION_MISSING' : 'UNIT_DEFINITION_NOT_READABLE', bundle);
                const item = bundle.items.find(i => !i.instruction) ?? bundle.items[0];
                if (!item) return fail(data.sessionId, 'UNIT_DEFINITION_NOT_READABLE', 'Die Unit enthält keine Aufgabe.');
                try {
                    session = new Session(element, bundle, item.name, data, post);
                } catch (e) {
                    fail(data.sessionId, 'RUNTIME_ERROR', e instanceof Error ? e.message : String(e));
                }
                return;
            }
            if (session && data.sessionId === session.id) session.receive(data);
        },
        dispose() {
            session?.dispose();
            session = undefined;
        }
    };
}

const MISSING = 'Die Unit hat keine Definition.';

/** The bundle in the unit definition, or why it cannot be run. */
function parseDefinition(start: StartCommand): Bundle | string {
    if (!start.unitDefinition) return MISSING;
    let value: unknown;
    try {
        value = JSON.parse(start.unitDefinition);
    } catch {
        return 'Die Unit-Definition ist kein answerfield-Bundle (kein JSON).';
    }
    return bundleProblem(value) ?? value as Bundle;
}

/** One started unit. */
class Session {
    readonly id: string;
    private readonly player: ItemPlayer;
    private readonly root: HTMLElement;
    private readonly notice: HTMLElement;
    private readonly nav: HTMLElement;
    private config: PlayerConfig;
    private readonly seen = new Set<number>();
    private logged: number;
    /** Start of the item: log times (`t`) count from here. */
    private readonly started = Date.now();
    private pending = false;
    private disposed = false;

    constructor(element: HTMLElement, bundle: Bundle, item: string, start: StartCommand, private readonly post: (message: object) => void) {
        this.id = start.sessionId;
        this.config = start.playerConfig ?? {};
        const saved = readSaved(start.unitState?.dataParts?.[STATE_PART]);
        const doc = element.ownerDocument;
        this.root = Object.assign(doc.createElement('div'), { className: 'afv-unit' });
        const host = doc.createElement('div');
        this.notice = Object.assign(doc.createElement('div'), { className: 'afv-notice', role: 'alert', hidden: true });
        this.nav = Object.assign(doc.createElement('nav'), { className: 'afv-nav' });
        this.nav.setAttribute('aria-label', 'Seiten');
        this.root.append(host, this.notice, this.nav);
        element.replaceChildren(this.root);

        const base = this.config.directDownloadUrl;
        this.player = mountItem(host, bundle, item, {
            ...(saved ? { restore: saved.state } : {}),
            ...(base !== undefined ? { asset: downloadResolver(base) } : {})
        });
        saved?.seen.forEach(p => this.seen.add(p));
        if (start.unitState?.presentationProgress === 'complete') for (let p = 0; p < this.player.state.pageCount; p++) this.seen.add(p);
        // a restored log was reported before
        this.logged = this.player.log().length;
        const startPage = Number(this.config.startPage);
        if (!saved && Number.isInteger(startPage) && startPage >= 1) this.player.page(startPage - 1);
        this.seen.add(this.player.state.page);

        this.player.on('change', s => {
            this.seen.add(s.page);
            this.renderNav();
            this.schedule();
        });
        this.player.on('snapshot', () => this.schedule());
        this.renderNav();
        this.schedule();
    }

    receive(message: HostMessage): void {
        switch (message.type) {
            case 'vopPageNavigationCommand': {
                const page = Number(message.target);
                if (Number.isInteger(page)) this.player.page(page - 1);
                break;
            }
            case 'vopPlayerConfigChangedNotification':
                this.config = { ...this.config, ...message.playerConfig };
                this.renderNav();
                break;
            case 'vopNavigationDeniedNotification':
                this.denied(message.reason ?? []);
                break;
        }
    }

    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        this.player.dispose();
        this.root.remove();
    }

    /** Coalesces changes of one task into one state message. */
    private schedule(): void {
        if (this.pending) return;
        this.pending = true;
        queueMicrotask(() => {
            this.pending = false;
            if (!this.disposed) this.report();
        });
    }

    private report(): void {
        const responses = this.player.responses();
        const { pageCount, page } = this.player.state;
        const saved: SavedState = { state: this.player.snapshot(), seen: [...this.seen].sort((a, b) => a - b), responses };
        const log = this.player.log();
        const fresh = enumValue(this.config.logPolicy) === 'disabled' ? [] : log.slice(this.logged);
        this.logged = log.length;
        const now = Date.now();
        this.post({
            type: 'vopStateChangedNotification',
            sessionId: this.id,
            timeStamp: now,
            unitState: {
                dataParts: { [RESPONSES_PART]: JSON.stringify(toIqbResponses(responses)), [STATE_PART]: JSON.stringify(saved) },
                presentationProgress: presentationProgress(this.seen.size, pageCount),
                responseProgress: responseProgress(responses),
                unitStateDataType: UNIT_STATE_DATA_TYPE
            },
            playerState: {
                validPages: Array.from({ length: pageCount }, (_, i) => ({ id: String(i + 1), label: String(i + 1) })),
                currentPage: String(page + 1)
            },
            ...(fresh.length > 0 ? {
                log: fresh.map(e => ({ timeStamp: this.started + e.t, key: e.event, content: JSON.stringify({ path: e.path, value: e.value }) }))
            } : {})
        });
    }

    /** Own page buttons unless the host pages (`separate`); scrolled modes are shown as buttons too. */
    private renderNav(): void {
        const doc = this.root.ownerDocument;
        const { page, pageCount, navigation } = this.player.state;
        const paging = enumValue(this.config.pagingMode) ?? 'separate';
        const next = (this.config.enabledNavigationTargets ?? []).map(enumValue).includes('next');
        const buttons: HTMLButtonElement[] = [];
        const button = (label: string, action: () => void, disabled = false) => {
            const b = Object.assign(doc.createElement('button'), { type: 'button', textContent: label, disabled });
            b.addEventListener('click', action);
            buttons.push(b);
        };
        if (paging !== 'separate' && pageCount > 1) {
            button('Zurück', () => this.player.page(page - 1), page === 0 || !navigation);
            button(`Seite ${page + 1} von ${pageCount}`, () => undefined, true);
            if (page < pageCount - 1) button('Weiter', () => this.player.page(page + 1), !navigation);
        }
        if (paging !== 'separate' && next && page === pageCount - 1) {
            button('Nächste Aufgabe', () => this.post({ type: 'vopUnitNavigationRequestedNotification', sessionId: this.id, target: 'next' }), !navigation);
        }
        this.nav.replaceChildren(...buttons);
        this.nav.hidden = buttons.length === 0;
    }

    /** The host refused to leave the unit: say why and show the first page not seen yet. */
    private denied(reasons: string[]): void {
        const texts: string[] = [];
        if (reasons.includes('presentationIncomplete')) {
            texts.push('Bitte sieh dir zuerst alle Seiten an.');
            const unseen = Array.from({ length: this.player.state.pageCount }, (_, i) => i).find(i => !this.seen.has(i));
            if (unseen !== undefined) this.player.page(unseen);
        }
        if (reasons.includes('responsesIncomplete')) texts.push('Bitte beantworte zuerst alle Fragen.');
        this.notice.textContent = texts.join(' ');
        this.notice.hidden = texts.length === 0;
    }
}

function readSaved(part: string | undefined): SavedState | undefined {
    if (!part) return undefined;
    try {
        const value = JSON.parse(part) as Partial<SavedState>;
        return value && typeof value.state === 'object' && value.state !== null
            ? { state: value.state, seen: Array.isArray(value.seen) ? value.seen.filter(Number.isInteger) : [] }
            : undefined;
    } catch {
        return undefined;
    }
}

/** Media under the host's download URL: `<url>/<hash><extension>` (release bundle), else `<url>/<path>`. */
export function downloadResolver(base: string): AssetResolver {
    const prefix = base.replace(/\/$/, '');
    return (path, info) => `${prefix}/${(info && assetFileName(path, info)) ?? path.split('/').map(encodeURIComponent).join('/')}`;
}
