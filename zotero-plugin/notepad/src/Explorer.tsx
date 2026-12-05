// SPDX-FileCopyrightText: 2026 Jorge Pérez Burgueño and Nodus contributors
// SPDX-License-Identifier: AGPL-3.0-only
/** The notes explorer: the open reference's notes, or every note with filters. */
import { useEffect, useMemo, useState } from 'react';
import { service, Z, type ZoteroItem } from './host';
import { activeFilterCount, allEntries, allTags, collectionTree, EMPTY_FILTERS, filterEntries, itemEntries, libraries, type CollectionNode, type Entry, type Filters, type SortKey } from './library';
import { Icon } from './shim/ui';
import { tr } from './strings';
import { Confirm, Empty, IconButton, Modal, Prompt, Segmented, relativeTime, useMenu, useToast, type MenuItem } from './ui';
import * as actions from './actions';
import { TEMPLATES, templateBlocks } from './templates';

export interface ExplorerProps {
  layout: 'sidebar' | 'window';
  item: ZoteroItem | null;
  activeDocId: string | null;
  pinnedDocId: string | null;
  refreshKey: number;
  onOpen(docId: string, options?: { window?: boolean }): void;
  onExport(docId: string): void;
  onImport(): void;
  onPickReference(): Promise<ZoteroItem | null>;
}

const PAGE = 60;

export function Explorer(props: ExplorerProps) {
  const { layout, item, activeDocId, pinnedDocId, refreshKey, onOpen } = props;
  const settings = service().getSettings();
  const [scope, setScope] = useState<'item' | 'all'>(settings.scope ?? (item ? 'item' : 'all'));
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<SortKey>((settings.sort as SortKey) ?? 'modified');
  const [filters, setFilters] = useState<Filters>(() => ({ ...EMPTY_FILTERS, ...(settings.filters as Partial<Filters> | undefined) }));
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const [showFilters, setShowFilters] = useState(false);
  const [confirm, setConfirm] = useState<Entry | null>(null);
  const [renaming, setRenaming] = useState<Entry | null>(null);
  const [error, setError] = useState('');
  const menu = useMenu();
  const toast = useToast();

  useEffect(() => { service().setSettings({ scope, sort, filters }); }, [scope, sort, filters]);
  useEffect(() => {
    let live = true;
    setError('');
    const load = scope === 'item' ? itemEntries(item) : allEntries();
    load.then(list => { if (live) setEntries(list); }).catch(e => { if (live) { setEntries([]); setError(String(e?.message ?? e)); } });
    return () => { live = false; };
  }, [scope, item?.id, refreshKey]);
  useEffect(() => setLimit(PAGE), [query, filters, sort, scope]);

  const shown = useMemo(() => entries ? filterEntries(entries, query, scope === 'all' ? filters : EMPTY_FILTERS, sort) : [], [entries, query, filters, sort, scope]);
  const filterCount = scope === 'all' ? activeFilterCount(filters) : 0;

  const run = async (work: () => Promise<unknown>) => { try { await work(); } catch (e) { toast(tr('error.generic', { error: String((e as Error)?.message ?? e) })); } };
  const create = async (kind: 'standalone' | 'child' | 'childOf' | 'advanced', template?: string) => run(async () => {
    const blocks = template ? templateBlocks(template) : undefined;
    let docId = '';
    if (kind === 'advanced') docId = await actions.createAdvanced({ blocks: blocks ?? [], libraryID: item?.libraryID ?? null, links: item ? [{ libraryID: item.libraryID, key: item.key }] : [] });
    else {
      let parentID: number | null = null;
      if (kind === 'child') parentID = item?.id ?? null;
      if (kind === 'childOf') { const chosen = await props.onPickReference(); if (!chosen) return; parentID = chosen.id; }
      const collection = kind === 'standalone' && filters.collections.length === 1 ? filters.collections[0] : null;
      docId = await actions.createNote({ parentID, collectionID: collection, libraryID: filters.libraries[0] ?? null, html: blocks ? (await import('./documents')).noteHtmlFor(blocks, { schemaVersion: null, citationItems: [], extras: {} }, {}) : undefined });
    }
    onOpen(docId);
  });
  const newMenu = (event: React.MouseEvent) => menu([
    ...(item ? [{ label: tr('new.child'), icon: 'note-add', run: () => create('child') }] : []),
    { label: tr('new.standalone'), icon: 'file', run: () => create('standalone') },
    { label: tr('new.childOf'), icon: 'library', run: () => create('childOf') },
    { label: tr('new.advanced'), icon: 'layers', run: () => create('advanced') },
    { label: tr('new.fromTemplate'), icon: 'files', sub: TEMPLATES.map(template => ({ label: tr(template.label), sub: [
      ...(item ? [{ label: tr('new.child'), run: () => create('child', template.id) }] : []),
      { label: tr('new.standalone'), run: () => create('standalone', template.id) },
      { label: tr('new.advanced'), run: () => create('advanced', template.id) },
    ] })) },
    { separator: true, label: '' },
    { label: tr('new.import'), icon: 'upload', run: props.onImport },
  ], event);
  const cardMenu = (entry: Entry, event: React.MouseEvent | DOMRect) => {
    const pinned = pinnedDocId === entry.docId;
    const items: MenuItem[] = [
      { label: tr('act.open'), icon: 'file', run: () => onOpen(entry.docId) },
      layout === 'sidebar' ? { label: tr('act.openWindow'), icon: 'maximize', run: () => onOpen(entry.docId, { window: true }) } : null,
      entry.kind === 'note' ? { label: tr('act.openZotero'), icon: 'external', run: () => actions.openInZotero(entry.docId) } : null,
      entry.itemID || entry.parentID ? { label: tr('act.showItem'), icon: 'library', run: () => actions.showInLibrary(entry.itemID ?? entry.parentID) } : null,
      { separator: true, label: '' },
      { label: pinned ? tr('act.unpin') : tr('act.pin'), icon: 'pin', run: () => { service().setPinned(pinned ? null : { docId: entry.docId, title: entry.title }); toast(pinned ? tr('toast.unpinned') : tr('toast.pinned', { title: entry.title || tr('card.untitled') })); } },
      { label: tr('act.rename'), icon: 'pencil', run: () => setRenaming(entry) },
      { label: tr('act.duplicate'), icon: 'copy', run: () => run(async () => { const id = await actions.duplicate(entry.docId); toast(tr('toast.duplicated', { title: actions.titleOf(id) || entry.title })); }) },
      { label: tr('act.export'), icon: 'download', run: () => props.onExport(entry.docId) },
      entry.kind === 'note' ? { label: tr('act.convertDoc'), icon: 'layers', run: () => run(async () => onOpen(await actions.convertToAdvanced(entry.docId))) } : { label: tr('act.convertNote'), icon: 'notes', run: () => run(async () => { const id = await actions.convertToNote(entry.docId, entry.parentID); toast(tr('convert.done', { title: actions.titleOf(id) })); onOpen(id); }) },
      { separator: true, label: '' },
      { label: entry.kind === 'note' ? tr('act.trash') : tr('act.delete'), icon: 'trash', danger: true, run: () => setConfirm(entry) },
    ].filter(Boolean) as MenuItem[];
    menu(items, event);
  };
  const sortMenu = (event: React.MouseEvent) => menu(([['modified', 'sort.modified'], ['created', 'sort.created'], ['title', 'sort.name']] as const).map(([value, label]) => ({ label: tr(label), checked: sort === value, run: () => setSort(value) })), event);

  const empty = scope === 'item' && !item ? tr('list.empty.noItem') : query || filterCount ? tr('list.empty.search') : scope === 'item' ? tr('list.empty.item') : tr('list.empty.all');

  return <div className={`zs-explorer zs-explorer--${layout}`}>
    <div className="zs-explorer-top">
      <Segmented value={scope} label={tr('scope.all')} onChange={setScope} options={[{ value: 'item', label: tr('scope.item') }, { value: 'all', label: tr('scope.all') }]} />
      <IconButton icon="plus" label={tr('new.note')} className="zs-primary-icon" onClick={newMenu} />
    </div>
    <div className="zs-search-row">
      <label className="zs-search"><Icon name="search" size={14} /><input type="search" value={query} placeholder={tr('search.placeholder')} aria-label={tr('search.placeholder')} onChange={event => setQuery(event.target.value)} /></label>
      {scope === 'all' && <IconButton icon="filter" label={tr('filter.title')} active={filterCount > 0} badge={filterCount || undefined} onClick={() => setShowFilters(true)} />}
      <IconButton icon="sort" label={tr('sort.title')} onClick={sortMenu} />
    </div>
    <div className="zs-list" role="list">
      {entries === null ? <div className="zs-loading">…</div> : error ? <Empty icon="alert" text={error} /> : !shown.length ? <Empty icon="notes" text={empty} /> : <>
        {shown.slice(0, limit).map(entry => <NoteCard key={entry.docId} entry={entry} active={entry.docId === activeDocId} pinned={entry.docId === pinnedDocId} showParent={scope === 'all'}
          onOpen={() => onOpen(entry.docId)} onMenu={event => cardMenu(entry, event)} />)}
        {shown.length > limit && <button type="button" className="zs-btn zs-more" onClick={() => setLimit(value => value + PAGE)}>{tr('list.more')} ({shown.length - limit})</button>}
      </>}
    </div>
    {showFilters && <FilterDialog filters={filters} entries={entries ?? []} onClose={() => setShowFilters(false)} onChange={setFilters} />}
    {confirm && <Confirm danger title={confirm.kind === 'note' ? tr('confirm.delete.title') : tr('confirm.deleteDoc.title')} body={tr(confirm.kind === 'note' ? 'confirm.delete.body' : 'confirm.deleteDoc.body', { title: confirm.title || tr('card.untitled') })} confirm={confirm.kind === 'note' ? tr('act.trash') : tr('act.delete')}
      onCancel={() => setConfirm(null)} onConfirm={() => { const entry = confirm; setConfirm(null); void run(async () => { await actions.remove(entry.docId); toast(tr('toast.deleted')); }); }} />}
    {renaming && <Prompt title={tr('act.rename')} label={tr('rename.prompt')} initial={renaming.title} onCancel={() => setRenaming(null)} onSubmit={value => { const entry = renaming; setRenaming(null); if (value) void run(() => actions.rename(entry.docId, value)); }} />}
  </div>;
}

function NoteCard({ entry, active, pinned, showParent, onOpen, onMenu }: { entry: Entry; active: boolean; pinned: boolean; showParent: boolean; onOpen(): void; onMenu(event: React.MouseEvent | DOMRect): void }) {
  return <div role="listitem" className={`zs-card${active ? ' zs-card--active' : ''}`} tabIndex={0} onClick={onOpen} onContextMenu={onMenu}
    onKeyDown={event => { if (event.key === 'Enter') onOpen(); if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) onMenu((event.currentTarget as HTMLElement).getBoundingClientRect()); }}
    draggable onDragStart={event => { event.dataTransfer.setData('application/x-nodus-notepad-doc', entry.docId); event.dataTransfer.effectAllowed = 'copyLink'; }}>
    <div className="zs-card-head">
      <Icon name={entry.kind === 'doc' ? 'layers' : 'notes'} size={14} className="zs-card-kind" />
      <span className="zs-card-title">{entry.title || tr('card.untitled')}</span>
      {pinned && <span className="zs-card-pin" title={tr('card.pinned')}><Icon name="pin" size={12} /></span>}
      <button type="button" className="zs-card-menu" aria-label={tr('act.more')} title={tr('act.more')} onClick={event => { event.stopPropagation(); onMenu(event.currentTarget.getBoundingClientRect()); }}><Icon name="more" size={14} /></button>
    </div>
    {entry.preview && <p className="zs-card-preview">{entry.preview}</p>}
    <div className="zs-card-foot">
      {showParent && <span className="zs-card-ref" title={entry.parentLabel || tr('card.standalone')}>{entry.parentLabel || (entry.kind === 'doc' ? tr('card.advanced') : tr('card.standalone'))}</span>}
      <span className="zs-card-date" title={new Date(entry.modified).toLocaleString()}>{relativeTime(entry.modified)}</span>
    </div>
  </div>;
}

function FilterDialog({ filters, entries, onChange, onClose }: { filters: Filters; entries: Entry[]; onChange(filters: Filters): void; onClose(): void }) {
  const [draft, setDraft] = useState(filters);
  const libs = useMemo(libraries, []);
  const tags = useMemo(() => allTags(entries), [entries]);
  const [tagQuery, setTagQuery] = useState('');
  const toggle = <K extends 'libraries' | 'collections' | 'tags'>(key: K, value: Filters[K][number]) => setDraft(current => ({ ...current, [key]: (current[key] as unknown[]).includes(value) ? (current[key] as unknown[]).filter(v => v !== value) : [...current[key], value] }));
  const tree = (nodes: CollectionNode[], depth = 0): React.ReactNode => nodes.map(node => <div key={node.id}>
    <label className="zs-check" style={{ paddingInlineStart: 4 + depth * 14 }}><input type="checkbox" checked={draft.collections.includes(node.id)} onChange={() => toggle('collections', node.id)} /><Icon name="folder" size={13} /><span>{node.name}</span></label>
    {tree(node.children, depth + 1)}
  </div>);
  return <Modal title={tr('filter.title')} onClose={onClose} className="zs-filters" footer={<>
    <button type="button" className="zs-btn" onClick={() => { onChange(EMPTY_FILTERS); onClose(); }}>{tr('filter.clear')}</button>
    <button type="button" className="zs-btn zs-btn--primary" onClick={() => { onChange(draft); onClose(); }}>{tr('act.apply')}</button>
  </>}>
    <section><h3>{tr('filter.type')}</h3>
      <Segmented value={draft.type} onChange={type => setDraft({ ...draft, type })} options={[{ value: 'all', label: tr('type.all') }, { value: 'child', label: tr('type.child') }, { value: 'standalone', label: tr('type.standalone') }, { value: 'advanced', label: tr('type.advanced') }]} />
    </section>
    <section><h3>{tr('filter.libraries')}</h3>
      {libs.map(lib => <label key={lib.id} className="zs-check"><input type="checkbox" checked={draft.libraries.includes(lib.id)} onChange={() => toggle('libraries', lib.id)} /><Icon name="library" size={13} /><span>{lib.name}</span></label>)}
    </section>
    <section><h3>{tr('filter.collections')}</h3>
      <label className="zs-check zs-check--switch"><input type="checkbox" checked={draft.subcollections} onChange={event => setDraft({ ...draft, subcollections: event.target.checked })} /><span>{tr('filter.subcollections')}</span></label>
      <div className="zs-tree">{libs.filter(lib => !draft.libraries.length || draft.libraries.includes(lib.id)).map(lib => { const nodes = collectionTree(lib.id); return nodes.length ? <div key={lib.id}><div className="zs-tree-lib">{lib.name}</div>{tree(nodes)}</div> : null; })}</div>
    </section>
    {tags.length > 0 && <section><h3>{tr('filter.tags')}</h3>
      {tags.length > 12 && <input className="zs-input" value={tagQuery} placeholder={tr('search.placeholder')} onChange={event => setTagQuery(event.target.value)} />}
      <div className="zs-chips">{tags.filter(tag => !tagQuery || tag.toLowerCase().includes(tagQuery.toLowerCase())).slice(0, 200).map(tag => <button key={tag} type="button" className={`zs-chip${draft.tags.includes(tag) ? ' zs-on' : ''}`} onClick={() => toggle('tags', tag)}>{tag}</button>)}</div>
    </section>}
    <section className="zs-dates"><h3>{tr('filter.created')}</h3>
      <div className="zs-row"><label>{tr('filter.from')}<input type="date" className="zs-input" value={draft.createdFrom ?? ''} onChange={event => setDraft({ ...draft, createdFrom: event.target.value || undefined })} /></label><label>{tr('filter.to')}<input type="date" className="zs-input" value={draft.createdTo ?? ''} onChange={event => setDraft({ ...draft, createdTo: event.target.value || undefined })} /></label></div>
      <h3>{tr('filter.modified')}</h3>
      <div className="zs-row"><label>{tr('filter.from')}<input type="date" className="zs-input" value={draft.modifiedFrom ?? ''} onChange={event => setDraft({ ...draft, modifiedFrom: event.target.value || undefined })} /></label><label>{tr('filter.to')}<input type="date" className="zs-input" value={draft.modifiedTo ?? ''} onChange={event => setDraft({ ...draft, modifiedTo: event.target.value || undefined })} /></label></div>
    </section>
  </Modal>;
}
void Z;
