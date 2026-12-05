// SPDX-FileCopyrightText: 2026 Jorge Pérez Burgueño and Nodus contributors
// SPDX-License-Identifier: AGPL-3.0-only
/** Citation, note and cross-reference dialogs, and the pickers other parts reuse. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Z, type CitationItemData, type ZoteroItem } from './host';
import { hitFor, itemFromUris, itemUri, LOCATOR_LABELS, parseCitation, searchLibrary, zoteroFormat, type CitationEntry, type ItemHit, type ZoteroCitation } from './citations';
import type { NoteFootnote } from './noteHtml';
import { blocksToMarkdown, markdownToBlocks } from './markdown';
import type { CrossTarget } from './documents';
import { allEntries, type Entry } from './library';
import { Icon } from './shim/ui';
import { tr, type StringKey } from './strings';
import { Modal, Select, Segmented } from './ui';
import { safeHtml } from './safeHtml';

function useDebounced<T>(value: T, ms: number): T {
  const [current, setCurrent] = useState(value);
  useEffect(() => { const timer = setTimeout(() => setCurrent(value), ms); return () => clearTimeout(timer); }, [value, ms]);
  return current;
}

/** Search the Zotero library; the open document's reference is offered first. */
function ItemSearch({ onPick, docItemID, exclude = [] }: { onPick(hit: ItemHit): void; docItemID?: number | null; exclude?: number[] }) {
  const [query, setQuery] = useState('');
  const debounced = useDebounced(query, 180);
  const [hits, setHits] = useState<ItemHit[] | null>(null);
  const [index, setIndex] = useState(0);
  const docHit = useMemo(() => { const item = docItemID ? Z().Items.get(docItemID) : null; return item?.isRegularItem() ? hitFor(item) : null; }, [docItemID]);
  useEffect(() => {
    let live = true;
    if (!debounced.trim()) { setHits(null); return; }
    void searchLibrary(debounced).then(list => { if (live) { setHits(list); setIndex(0); } });
    return () => { live = false; };
  }, [debounced]);
  const list = (hits ?? (docHit ? [docHit] : [])).filter(hit => !exclude.includes(hit.id));
  return <div className="zs-itemsearch">
    <label className="zs-search"><Icon name="search" size={14} /><input autoFocus type="search" value={query} placeholder={tr('cite.search')} aria-label={tr('cite.search')} onChange={event => setQuery(event.target.value)}
      onKeyDown={event => { if (event.key === 'ArrowDown') { event.preventDefault(); setIndex(i => Math.min(list.length - 1, i + 1)); } else if (event.key === 'ArrowUp') { event.preventDefault(); setIndex(i => Math.max(0, i - 1)); } else if (event.key === 'Enter' && list[index]) { event.preventDefault(); onPick(list[index]); setQuery(''); } }} /></label>
    <div className="zs-hits" role="listbox">
      {!hits && !docHit && <p className="zs-muted zs-small">{tr('cite.hint')}</p>}
      {!hits && docHit && <div className="zs-hits-label">{tr('cite.current')}</div>}
      {hits && !list.length && <p className="zs-muted zs-small">{tr('cite.empty')}</p>}
      {list.map((hit, i) => <button key={hit.id} type="button" role="option" aria-selected={i === index} className={`zs-hit${i === index ? ' zs-on' : ''}`} onClick={() => { onPick(hit); setQuery(''); }}>
        <span className="zs-hit-title">{hit.title}</span>
        <span className="zs-hit-meta">{[hit.creators, hit.year, hit.type].filter(Boolean).join(' · ')}</span>
      </button>)}
    </div>
  </div>;
}

export function CitationDialog({ payload, store, docItemID, onInsert, onRemove, onClose }: { payload?: string; store: CitationItemData[]; docItemID: number | null; onInsert(citation: ZoteroCitation): void; onRemove?(): void; onClose(): void }) {
  const initial = payload ? parseCitation(payload) : null;
  const [entries, setEntries] = useState<CitationEntry[]>(() => (initial?.citationItems ?? []).map(({ itemData: _drop, ...entry }) => { void _drop; return entry; }));
  const properties = initial?.properties ?? {};
  const citation: ZoteroCitation = { citationItems: entries, properties };
  const preview = entries.length ? zoteroFormat(citation, store) : '';
  const items = entries.map(entry => itemFromUris(entry.uris));
  const update = (index: number, patch: Partial<CitationEntry>) => setEntries(list => list.map((entry, i) => i === index ? clean({ ...entry, ...patch }) : entry));
  const move = (index: number, delta: number) => setEntries(list => { const next = [...list]; const [entry] = next.splice(index, 1); next.splice(Math.max(0, Math.min(next.length, index + delta)), 0, entry); return next; });
  return <Modal wide title={payload ? tr('cite.edit') : tr('cite.title')} onClose={onClose} className="zs-cite" footer={<>
    {onRemove && <button type="button" className="zs-btn zs-btn--danger zs-left" onClick={onRemove}>{tr('cite.remove')}</button>}
    <button type="button" className="zs-btn" onClick={onClose}>{tr('act.cancel')}</button>
    <button type="button" className="zs-btn zs-btn--primary" disabled={!entries.length} onClick={() => onInsert(citation)}>{payload ? tr('act.save') : tr('act.insert')}</button>
  </>}>
    <ItemSearch docItemID={docItemID} exclude={items.filter(Boolean).map(item => item.id)} onPick={hit => { const item = Z().Items.get(hit.id); if (item) setEntries(list => [...list, { uris: [itemUri(item)] }]); }} />
    {entries.length > 0 && <div className="zs-cite-items">
      <h3>{tr('cite.selected')}</h3>
      {entries.map((entry, index) => {
        const item: ZoteroItem | null = items[index];
        return <div key={entry.uris[0] + index} className="zs-cite-item">
          <div className="zs-cite-item-head">
            <span className="zs-cite-item-title">{item ? item.getDisplayTitle() : tr('cite.unresolved')}</span>
            <span className="zs-row">
              <button type="button" className="zs-icon-btn" title={tr('ms.up')} aria-label={tr('ms.up')} disabled={index === 0} onClick={() => move(index, -1)}><Icon name="chevron-left" size={12} className="zs-rot90" /></button>
              <button type="button" className="zs-icon-btn" title={tr('cite.remove')} aria-label={tr('cite.remove')} onClick={() => setEntries(list => list.filter((_, i) => i !== index))}><Icon name="x" size={12} /></button>
            </span>
          </div>
          <div className="zs-cite-grid">
            <Select label={tr('cite.locator')} value={(entry.label || 'page') as string} onChange={label => update(index, { label })} options={LOCATOR_LABELS.map(value => ({ value, label: tr(`label.${value}` as StringKey) }))} />
            <input className="zs-input" placeholder={tr('cite.locator')} aria-label={tr('cite.locator')} value={entry.locator ?? ''} onChange={event => update(index, { locator: event.target.value })} />
            <input className="zs-input" placeholder={tr('cite.prefix')} aria-label={tr('cite.prefix')} value={entry.prefix ?? ''} onChange={event => update(index, { prefix: event.target.value })} />
            <input className="zs-input" placeholder={tr('cite.suffix')} aria-label={tr('cite.suffix')} value={entry.suffix ?? ''} onChange={event => update(index, { suffix: event.target.value })} />
            <label className="zs-check"><input type="checkbox" checked={Boolean(entry['suppress-author'])} onChange={event => update(index, { 'suppress-author': event.target.checked || undefined })} /><span>{tr('cite.suppress')}</span></label>
          </div>
        </div>;
      })}
      <div className="zs-cite-preview"><span className="zs-muted zs-small">{tr('cite.preview')}</span><span dangerouslySetInnerHTML={{ __html: safeHtml(preview) }} /></div>
    </div>}
  </Modal>;
}
function clean(entry: CitationEntry): CitationEntry {
  const out: CitationEntry = { uris: entry.uris };
  if (entry.locator?.trim()) { out.locator = entry.locator.trim(); if (entry.label && entry.label !== 'page') out.label = entry.label; }
  if (entry.prefix) out.prefix = entry.prefix;
  if (entry.suffix) out.suffix = entry.suffix;
  if (entry['suppress-author']) out['suppress-author'] = true;
  return out;
}

export function FootnoteDialog({ note, number, onSave, onRemove, onClose }: { note: NoteFootnote; number?: number; onSave(note: NoteFootnote): void; onRemove(): void; onClose(): void }) {
  const [text, setText] = useState(() => blocksToMarkdown(note.blocks));
  const [placement, setPlacement] = useState(note.placement);
  const area = useRef<HTMLTextAreaElement>(null);
  return <Modal title={`${tr(placement === 'endnote' ? 'tool.endnote' : 'tool.footnote')}${number ? ` ${number}` : ''}`} onClose={onClose} footer={<>
    <button type="button" className="zs-btn zs-btn--danger zs-left" onClick={onRemove}>{tr('note.remove')}</button>
    <button type="button" className="zs-btn" onClick={onClose}>{tr('act.cancel')}</button>
    <button type="button" className="zs-btn zs-btn--primary" onClick={() => onSave({ blocks: markdownToBlocks(text, note.blocks), placement })}>{tr('act.save')}</button>
  </>}>
    <label className="zs-field"><span>{tr('note.edit')}</span><textarea ref={area} autoFocus className="zs-input zs-textarea" rows={6} value={text} onChange={event => setText(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) onSave({ blocks: markdownToBlocks(text, note.blocks), placement }); }} /></label>
    <div className="zs-field"><span>{tr('note.placement')}</span><Segmented value={placement} onChange={setPlacement} options={[{ value: 'footnote', label: tr('note.footnote') }, { value: 'endnote', label: tr('note.endnote') }]} /></div>
  </Modal>;
}

export function CrossReferenceDialog({ targets, onInsert, onClose }: { targets: CrossTarget[]; onInsert(target: CrossTarget): void; onClose(): void }) {
  return <Modal title={tr('xref.pick')} onClose={onClose}>
    {!targets.length ? <p className="zs-muted">{tr('xref.none')}</p> : <div className="zs-pick-list">
      {targets.map(target => <button key={target.id} type="button" className="zs-pick-row" onClick={() => onInsert(target)}>
        <Icon name={target.kind === 'heading' ? 'outline' : target.kind === 'table' ? 'table' : 'image'} size={14} />
        <span><b>{target.label}</b>{target.text && target.text !== target.label && <small>{target.text}</small>}</span>
      </button>)}
    </div>}
  </Modal>;
}

export function ReferencePicker({ onPick, onClose }: { onPick(item: ZoteroItem): void; onClose(): void }) {
  return <Modal title={tr('pick.reference')} onClose={onClose}>
    <ItemSearch onPick={hit => { const item = Z().Items.get(hit.id); if (item) onPick(item); }} />
  </Modal>;
}

export function DocumentPicker({ title, onPick, onClose, exclude = [] }: { title: string; onPick(entry: Entry): void; onClose(): void; exclude?: string[] }) {
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [query, setQuery] = useState('');
  useEffect(() => { void allEntries().then(setEntries); }, []);
  const fold = (value: string) => value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const shown = (entries ?? []).filter(entry => !exclude.includes(entry.docId) && (!query || fold(`${entry.title} ${entry.parentSearch}`).includes(fold(query)))).sort((a, b) => b.modified - a.modified).slice(0, 80);
  return <Modal title={title} onClose={onClose}>
    <label className="zs-search"><Icon name="search" size={14} /><input autoFocus type="search" value={query} placeholder={tr('add.searchNotes')} onChange={event => setQuery(event.target.value)} /></label>
    <div className="zs-pick-list">
      {entries === null && <p className="zs-muted">…</p>}
      {shown.map(entry => <button key={entry.docId} type="button" className="zs-pick-row" onClick={() => onPick(entry)}>
        <Icon name={entry.kind === 'doc' ? 'layers' : 'notes'} size={14} />
        <span><b>{entry.title || tr('card.untitled')}</b><small>{entry.parentLabel || (entry.kind === 'doc' ? tr('card.advanced') : tr('card.standalone'))}</small></span>
      </button>)}
    </div>
  </Modal>;
}
