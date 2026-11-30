/**
 * Verona player interface as spoken by today's hosts (IQB Testcenter 19 accepts Verona 2–6). Messages go out in the
 * 6.x form (lowercase enums, `timeStamp` in ms, metadata as an object in `vopReadyNotification`); incoming enums are
 * accepted in the 7.0 form (uppercase, `_`) too.
 */

/** Verona version this player implements. */
export const SPEC_VERSION = '6.0';
/** Data type of the `responses` data part (as the Aspect player declares it). */
export const UNIT_STATE_DATA_TYPE = 'iqb-standard@1.0';

export type NavigationTarget = 'next' | 'previous' | 'first' | 'last' | 'end';
export type PagingMode = 'separate' | 'buttons' | 'concat-scroll' | 'concat-scroll-snap';
export type LogPolicy = 'disabled' | 'lean' | 'rich' | 'debug';

export interface UnitState {
    dataParts?: Record<string, string>;
    presentationProgress?: string;
    responseProgress?: string;
    unitStateDataType?: string;
}

export interface PlayerConfig {
    unitNumber?: number;
    unitTitle?: string;
    unitId?: string;
    logPolicy?: string;
    pagingMode?: string;
    printMode?: string;
    enabledNavigationTargets?: string[];
    startPage?: string;
    directDownloadUrl?: string;
}

export interface StartCommand {
    type: 'vopStartCommand';
    sessionId: string;
    unitDefinition?: string;
    unitDefinitionType?: string;
    unitState?: UnitState;
    playerConfig?: PlayerConfig;
}

export type HostMessage =
    | StartCommand
    | { type: 'vopPageNavigationCommand'; sessionId: string; target: string }
    | { type: 'vopPlayerConfigChangedNotification'; sessionId: string; playerConfig: PlayerConfig }
    | { type: 'vopNavigationDeniedNotification'; sessionId: string; reason?: string[] };

/** Player metadata (plugin metadata 3.1), embedded as JSON-LD in the player file. */
export interface PlayerMetadata {
    id: string;
    type: 'PLAYER';
    version: string;
    specVersion: string;
    metadataVersion: '3.1';
    model?: string;
    name: { lang: string; value: string }[];
    description?: { lang: string; value: string }[];
    code?: { repositoryType?: string; repositoryUrl?: string; licenseType?: string; licenseUrl?: string };
}

/** Enum value in 6.x form: `CONCAT_SCROLL` → `concat-scroll`. */
export function enumValue(value: string | undefined): string | undefined {
    return value?.toLowerCase().replace(/_/g, '-');
}

export function isHostMessage(data: unknown): data is HostMessage {
    return typeof data === 'object' && data !== null && typeof (data as { type?: unknown }).type === 'string'
        && /^vop\w+(Command|Notification)$/.test((data as { type: string }).type);
}
