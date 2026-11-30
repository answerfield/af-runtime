// Workspace for the IQB Testcenter (unit, booklet and testtaker XML, unit definitions), used by `af export verona`.
// Each item becomes a unit whose definition is a bundle with just that item; the player is this package. Without DOM,
// so Node can load it (`@answerfield/verona/workspace`).

import { assetFileName, type Bundle, type BookletDef, type ItemDef } from '@answerfield/bundle';

/** Schema versions Testcenter 19 accepts (unit 17, booklet 18, testtakers 17–18). */
const SCHEMAS = {
    unit: 'https://w3id.org/iqb/spec/unit-xml/17.6',
    booklet: 'https://w3id.org/iqb/spec/testcenter-booklet-xml/18.0',
    testtakers: 'https://w3id.org/iqb/spec/testcenter-testtaker-xml/18.0'
};

export interface VeronaWorkspace {
    /** File name → content (XML and unit definitions). */
    files: Record<string, string>;
    /** Asset path in the bundle → file name in the workspace (content-hashed). */
    media: Record<string, string>;
    /** What the Testcenter cannot express, for the report. */
    notes: string[];
}

/**
 * Units for the items of `bundle` (of its first booklet if it has one, else all items), a booklet over them and logins
 * for trying it out. `player` is the reference in the unit XML, e.g. `answerfield-player@0.1`.
 */
export function veronaWorkspace(bundle: Bundle, name: string, player: string): VeronaWorkspace {
    const files: Record<string, string> = {};
    const media: Record<string, string> = {};
    const notes: string[] = [];
    const booklet = bundle.booklets?.[0];
    if ((bundle.booklets?.length ?? 0) > 1) notes.push(`Nur das erste Testheft (${booklet!.name}) wird exportiert.`);
    const names = booklet ? new Set(booklet.parts.flatMap(p => p.entries)) : undefined;
    const items = bundle.items.filter(i => (names ? names.has(i.name) : !i.instruction));

    // Every unit carries all media of the bundle: paths may be computed (parameters), and the entries are small
    for (const [path, info] of Object.entries(bundle.assets ?? {})) {
        const file = assetFileName(path, info);
        if (file) media[path] = file;
    }
    const { booklets: _booklets, feedback: _feedback, ...shared } = bundle;
    for (const item of items) {
        const unit: Bundle = { ...shared, items: [item], codings: bundle.codings.filter(c => c.item === item.name) };
        files[`${item.name}.voud`] = JSON.stringify(unit);
        files[`${item.name}.xml`] = unitXml(item, player, Object.values(media));
    }
    const id = booklet?.name ?? name;
    files[`${id}.booklet.xml`] = booklet ? bookletXml(booklet, bundle.items, notes) : plainBookletXml(id, items);
    files['testtakers.xml'] = testtakersXml(id);

    if (bundle.items.some(i => i.params)) notes.push('Fassungen (Parameter): jede Unit läuft mit den Standardwerten.');
    if (bundle.items.some(i => i.accommodations) || booklet?.accommodations) {
        notes.push('Anpassungen: Verona kennt kein Bedarfsprofil, alle Units laufen ohne Anpassungen.');
    }
    if (bundle.codings.length > 0) notes.push('Kodierung bleibt im Bundle (.voud) und damit im Browser; ein IQB-Kodierschema wird nicht erzeugt.');
    else if (bundle.coding === 'separate') notes.push('Ein IQB-Kodierschema wird nicht erzeugt; kodiert wird mit der Kodierdatei.');
    return { files, media, notes };
}

function unitXml(item: ItemDef, player: string, media: string[]): string {
    return xml('Unit', SCHEMAS.unit, [
        `  <Metadata>`,
        `    <Id>${esc(item.name)}</Id>`,
        `    <Label>${esc(item.title ?? item.name)}</Label>`,
        `  </Metadata>`,
        `  <DefinitionRef player="${esc(player)}">${esc(item.name)}.voud</DefinitionRef>`,
        ...(media.length > 0 ? ['  <Dependencies>', ...media.map(f => `    <File>${esc(f)}</File>`), '  </Dependencies>'] : [])
    ]);
}

const CONFIG = ['  <BookletConfig>', '    <Config key="pagingMode">separate</Config>', '  </BookletConfig>'];

function plainBookletXml(id: string, items: ItemDef[]): string {
    return xml('Booklet', SCHEMAS.booklet, [
        '  <Metadata>', `    <Id>${esc(id)}</Id>`, `    <Label>${esc(id)}</Label>`, '  </Metadata>',
        ...CONFIG,
        '  <Units>', ...items.map(i => unitRef(i)), '  </Units>'
    ]);
}

/** Parts become testlets: time limit → TimeMax, `navigation: forward` → units locked after leaving. */
function bookletXml(booklet: BookletDef, items: ItemDef[], notes: string[]): string {
    const lines: string[] = [];
    for (const part of booklet.parts) {
        const restrictions = [
            ...(part.time !== undefined ? [`        <TimeMax minutes="${+(part.time / 60).toFixed(2)}"/>`] : []),
            ...(part.navigation === 'forward' ? ['        <LockAfterLeaving scope="unit" confirm="true"/>'] : [])
        ];
        if (part.start === 'released') notes.push(`Teil ${part.name}: Freigabe durch die Testleitung entfällt (im Testcenter nur Code-Eingabe).`);
        lines.push(`    <Testlet id="${esc(part.name)}"${part.title ? ` label="${esc(part.title)}"` : ''}>`,
            ...(restrictions.length > 0 ? ['      <Restrictions>', ...restrictions, '      </Restrictions>'] : []),
            ...part.entries.map(e => `  ${unitRef(items.find(i => i.name === e) ?? { name: e })}`),
            '    </Testlet>');
    }
    if (booklet.parts.some(p => p.time !== undefined)) notes.push('Zeitverlängerung aus Anpassungen entfällt; TimeMax gilt für alle.');
    return xml('Booklet', SCHEMAS.booklet, [
        '  <Metadata>', `    <Id>${esc(booklet.name)}</Id>`, `    <Label>${esc(booklet.title ?? booklet.name)}</Label>`, '  </Metadata>',
        ...CONFIG,
        '  <Units>', ...lines, '  </Units>'
    ]);
}

function unitRef(item: Pick<ItemDef, 'name' | 'title'>): string {
    return `    <Unit id="${esc(item.name)}" label="${esc(item.title ?? item.name)}"/>`;
}

/** Logins to try the booklet: demo (no saving), hot (saved responses, restrictions apply), review. */
function testtakersXml(booklet: string): string {
    const login = (name: string, mode: string) => `    <Login name="${name}" pw="${name}" mode="${mode}"><Booklet>${esc(booklet)}</Booklet></Login>`;
    return xml('Testtakers', SCHEMAS.testtakers, [
        '  <Metadata/>',
        '  <Group id="af" label="answerfield">',
        login('af-demo', 'run-demo'), login('af-test', 'run-hot-return'), login('af-review', 'run-review'),
        '  </Group>'
    ]);
}

function xml(root: string, schema: string, body: string[]): string {
    return [
        '<?xml version="1.0" encoding="UTF-8"?>',
        `<${root} xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="${schema}">`,
        ...body,
        `</${root}>`,
        ''
    ].join('\n');
}

function esc(text: string): string {
    return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
