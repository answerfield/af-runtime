// Entry of the player file: reads its own metadata, talks to the host window (parent of the iframe).
import { createVeronaPlayer } from './player.js';
import type { PlayerMetadata } from './protocol.js';

const metadata = JSON.parse(document.querySelector('script[type="application/ld+json"]')!.textContent!) as PlayerMetadata;
const post = (message: object) => window.parent.postMessage(message, '*');
const player = createVeronaPlayer(document.getElementById('unit')!, metadata, post);
window.addEventListener('message', e => {
    if (e.source === window.parent) player.receive(e.data);
});
// Verona 6 (dropped in 7.0, still read by Testcenter 19)
for (const [event, hasFocus] of [['focus', true], ['blur', false]] as const) {
    window.addEventListener(event, () => post({ type: 'vopWindowFocusChangedNotification', timeStamp: Date.now(), hasFocus }));
}
