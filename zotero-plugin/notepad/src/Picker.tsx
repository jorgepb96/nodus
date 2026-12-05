// SPDX-FileCopyrightText: 2026 Jorge Pérez Burgueño and Nodus contributors
// SPDX-License-Identifier: AGPL-3.0-only
/**
 * "Add to Notepad": the small modal window that asks where the selected
 * passages, annotations or items go and how they are inserted. It only
 * answers; the Notepad service writes the content.
 */
import { useEffect, useMemo, useState } from 'react';
import { Icon } from './shim/ui';
import { Select } from './ui';
import { allEntries, referenceLabel, type Entry } from './library';
import { Z, type AddTarget } from './host';
import { tr, type StringKey } from './strings';

interface PickerArgs {
  payloads: Array<{ kind: string; libraryID?: number; key?: string; id?: number; text?: string; html?: string }>;
  active: { docId: string; title: string } | null;
  pinned: { docId: string; title: string } | null;
  readerItemID: number | null;
  settings: { lastMode?: string };
  result: null | { target: AddTarget; mode: string; open: boolean; title: string };
}

function args(): PickerArgs {
  const raw = (window as any).arguments?.[0];
  return (raw?.wrappedJSObject ?? raw ?? { payloads: [], active: null, pinned: null, readerItemID: null, settings: {}, result: null }) as PickerArgs;
}

/** Insertion modes that make sense for what is being added. */
function modesFor(payloads: PickerArgs['payloads']): string[] {
  const kinds = new Set(payloads.map(payload => payload.kind));
  const isNoteItem = payloads.some(payload => payload.kind === 'item' && Z().Items.get(payload.id)?.isNote?.());
  const isAnnotationItem = payloads.some(payload => payload.kind === 'item' && Z().Items.get(payload.id)?.isAnnotation?.());
  if (kinds.has('annotation') || isAnnotationItem) return ['fragmentCite', 'fragment', 'annotationComment', 'comment', 'cite', 'image'];
  if (kinds.has('selection')) return ['fragmentCite', 'fragment', 'cite'];
  if (isNoteItem) return ['note', 'link'];
  if (kinds.has('item')) return ['cite'];
  return ['fragment'];
}

type Choice = 'active' | 'pinned' | 'child' | 'standalone' | 'doc' | 'existing';

export function Picker() {
  const input = useMemo(args, []);
  const modes = useMemo(() => modesFor(input.payloads), [input]);
  const [mode, setMode] = useState(modes.includes(input.settings.lastMode ?? '') ? input.settings.lastMode! : modes[0]);
  const parent = useMemo(() => {
    const reader = input.readerItemID ? Z().Items.get(input.readerItemID) : null;
    const fromPayload = input.payloads.map(payload => payload.kind === 'annotation' ? Z().Items.getByLibraryAndKey(payload.libraryID, payload.key) : payload.id ? Z().Items.get(payload.id) : null).find(Boolean);
    let item = reader ?? fromPayload ?? null;
    while (item && !item.isRegularItem()) item = item.parentID ? Z().Items.get(item.parentID) : null;
    return item;
  }, [input]);
  const pinned = input.pinned && input.pinned.docId !== input.active?.docId ? input.pinned : null;
  const [choice, setChoice] = useState<Choice>(input.active ? 'active' : pinned ? 'pinned' : parent ? 'child' : 'standalone');
  const [existing, setExisting] = useState<Entry | null>(null);
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [query, setQuery] = useState('');
  const [openAfter, setOpenAfter] = useState(false);

  useEffect(() => { if (choice === 'existing' && !entries) void allEntries().then(setEntries); }, [choice]);
  useEffect(() => {
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') window.close(); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);

  const fold = (value: string) => value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const shown = (entries ?? []).filter(entry => !query || fold(`${entry.title} ${entry.parentSearch}`).includes(fold(query))).sort((a, b) => b.modified - a.modified).slice(0, 60);

  const preview = input.payloads.length === 1
    ? input.payloads[0].text || (input.payloads[0].kind === 'item' ? referenceLabel(Z().Items.get(input.payloads[0].id)) : '') || input.payloads[0].html?.replace(/<[^>]+>/g, ' ').trim() || ''
    : tr('add.items', { n: input.payloads.length });

  const submit = (picked: Entry | null = existing) => {
    let target: AddTarget | null = null, title = '';
    if (choice === 'active' && input.active) { target = { docId: input.active.docId }; title = input.active.title; }
    else if (choice === 'pinned' && pinned) { target = { docId: pinned.docId }; title = pinned.title; }
    else if (choice === 'child' && parent) target = { newNote: { parentID: parent.id } };
    else if (choice === 'standalone') target = { newNote: {} };
    else if (choice === 'doc') target = { newDoc: true };
    else if (choice === 'existing' && picked) { target = { docId: picked.docId }; title = picked.title; }
    if (!target) return;
    input.result = { target, mode, open: openAfter, title };
    window.close();
  };

  const option = (value: Choice, icon: string, label: string, detail?: string) => <label className={`zs-target${choice === value ? ' is-active' : ''}`}>
    <input type="radio" name="target" checked={choice === value} onChange={() => setChoice(value)} />
    <Icon name={icon} size={14} />
    <span><b>{label}</b>{detail && <small>{detail}</small>}</span>
  </label>;

  return <div className="zs-picker">
    <header className="zs-picker-head"><h1>{tr('add.title')}</h1></header>
    <section className="zs-picker-preview" title={preview}><small>{tr('add.preview')}</small><p>{preview}</p></section>
    <section className="zs-picker-section">
      <h2>{tr('add.target')}</h2>
      {input.active && option('active', 'pencil', tr('add.current', { title: input.active.title || tr('card.untitled') }))}
      {pinned && option('pinned', 'pin', tr('add.pinned', { title: pinned.title || tr('card.untitled') }))}
      {parent && option('child', 'note-add', tr('add.newChild', { title: referenceLabel(parent) }))}
      {option('standalone', 'notes', tr('add.new'))}
      {option('doc', 'layers', tr('add.newDoc'))}
      {option('existing', 'search', tr('add.existing'), existing ? existing.title || tr('card.untitled') : undefined)}
      {choice === 'existing' && <div className="zs-picker-search">
        <label className="zs-search"><Icon name="search" size={14} /><input autoFocus type="search" value={query} placeholder={tr('add.searchNotes')} onChange={event => setQuery(event.target.value)} /></label>
        <div className="zs-pick-list">
          {entries === null && <p className="zs-muted">…</p>}
          {shown.map(entry => <button key={entry.docId} type="button" className={`zs-pick-row${existing?.docId === entry.docId ? ' is-active' : ''}`} onClick={() => setExisting(entry)} onDoubleClick={() => submit(entry)}>
            <Icon name={entry.kind === 'doc' ? 'layers' : 'notes'} size={14} />
            <span><b>{entry.title || tr('card.untitled')}</b><small>{entry.parentLabel || (entry.kind === 'doc' ? tr('card.advanced') : tr('card.standalone'))}</small></span>
          </button>)}
        </div>
      </div>}
    </section>
    <section className="zs-picker-section">
      <h2>{tr('add.mode')}</h2>
      <Select value={mode} label={tr('add.mode')} onChange={setMode} options={modes.map(value => ({ value, label: tr(`ins.${value}` as StringKey) }))} />
      <label className="zs-check"><input type="checkbox" checked={openAfter} onChange={event => setOpenAfter(event.target.checked)} />{tr('add.openAfter')}</label>
    </section>
    <footer className="zs-picker-foot">
      <button type="button" className="zs-btn" onClick={() => window.close()}>{tr('act.cancel')}</button>
      <button type="button" className="zs-btn zs-btn--primary" disabled={choice === 'existing' && !existing} onClick={() => submit()}>{tr('add.confirm')}</button>
    </footer>
  </div>;
}
