/**
 * @answerfield/verona: AF items as a Verona player (IQB Testcenter, Studio preview). A thin adapter over
 * `@answerfield/player`; `af export verona` writes the matching units, booklet and media.
 */
export { createVeronaPlayer, downloadResolver, RESPONSES_PART, STATE_PART, type VeronaPlayer } from './player.js';
export { SPEC_VERSION, UNIT_STATE_DATA_TYPE, type PlayerMetadata } from './protocol.js';
export { iqbId, presentationProgress, responseProgress, toIqbResponses, toIqbValue, type IqbResponse, type IqbValue, type Progress } from './responses.js';
