// SPDX-FileCopyrightText: 2026 Jorge Pérez Burgueño and Nodus contributors
// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Small controls in the visual language of Nodus for Zotero (sidebar.css
 * tokens). Menus are drawn by the page, not native popups: inside a sidebar
 * <browser> native <select> popups do not open, and every menu must stay
 * inside the visible area.
 */
import { Component, createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ErrorInfo, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './shim/ui';
import { tr } from './strings';

/** Last resort when a view throws while rendering: explain what happened and
 * offer a way out (back to the notes, retry) instead of a blank frame. */
export class ErrorBoundary extends Component<{ children: ReactNode; onError?(error: Error): void; fallback?(error: Error, reset: () => void): ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error, info: ErrorInfo) {
    try { console.error('Notepad: ' + String(error?.stack || error), info?.componentStack || ''); } catch (e) { /* no console */ }
    try { this.props.onError?.(error); } catch (e) { /* logging must not throw */ }
  }
  reset = () => this.setState({ error: null });
  render() {
    const error = this.state.error;
    if (!error) return this.props.children;
    if (this.props.fallback) return this.props.fallback(error, this.reset);
    return <div className="zs-doc zs-doc--failed" role="alert">
      <p>{tr('editor.failed')}</p>
      <code>{String(error.message || error)}</code>
      <button type="button" className="zs-btn" onClick={this.reset}>{tr('act.retry')}</button>
    </div>;
  }
}

export function IconButton({ icon, label, onClick, active, disabled, size = 16, className = '', badge }: { icon: string; label: string; onClick?(event: React.MouseEvent<HTMLButtonElement>): void; active?: boolean; disabled?: boolean; size?: number; className?: string; badge?: string | number }) {
  return <button type="button" className={`zs-icon-btn${active ? ' zs-on' : ''} ${className}`} title={label} aria-label={label} aria-pressed={active ?? undefined} disabled={disabled} onClick={onClick}>
    <Icon name={icon} size={size} />{badge ? <span className="zs-badge">{badge}</span> : null}
  </button>;
}

export function Segmented<T extends string>({ value, options, onChange, compact, label }: { value: T; options: Array<{ value: NoInfer<T>; label: string; icon?: string }>; onChange(value: NoInfer<T>): void; compact?: boolean; label?: string }) {
  return <div className={`zs-seg${compact ? ' zs-seg--compact' : ''}`} role="tablist" aria-label={label}>
    {options.map(option => <button key={option.value} type="button" role="tab" aria-selected={value === option.value} className={value === option.value ? 'zs-on' : ''} title={option.label} onClick={() => onChange(option.value)}>
      {option.icon && <Icon name={option.icon} size={14} />}{(!compact || !option.icon) && <span>{option.label}</span>}
    </button>)}
  </div>;
}

export interface MenuItem { label: string; icon?: string; run?(): void; danger?: boolean; disabled?: boolean; checked?: boolean; separator?: boolean; sub?: MenuItem[]; hint?: string }
interface MenuState { items: MenuItem[]; x: number; y: number; anchor?: DOMRect }
const MenuContext = createContext<(state: MenuState | null) => void>(() => {});

export function MenuHost({ children }: { children: ReactNode }) {
  const [menu, setMenu] = useState<MenuState | null>(null);
  return <MenuContext.Provider value={setMenu}>{children}{menu && <MenuView state={menu} close={() => setMenu(null)} />}</MenuContext.Provider>;
}
export function useMenu() {
  const open = useContext(MenuContext);
  return useCallback((items: MenuItem[], at: React.MouseEvent | DOMRect | { x: number; y: number }) => {
    if ('preventDefault' in at) { at.preventDefault(); at.stopPropagation(); }
    const rect = at instanceof DOMRect ? at : 'currentTarget' in at && at.type === 'click' ? (at.currentTarget as HTMLElement).getBoundingClientRect() : null;
    const point = 'clientX' in at ? { x: at.clientX, y: at.clientY } : 'x' in at && !(at instanceof DOMRect) ? at : { x: 0, y: 0 };
    open({ items: items.filter(Boolean), x: rect ? rect.left : point.x, y: rect ? rect.bottom + 2 : point.y, anchor: rect ?? undefined });
  }, [open]);
}
function MenuView({ state, close, parent }: { state: MenuState; close(): void; parent?: HTMLElement }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x: state.x, y: state.y, ready: false });
  const [sub, setSub] = useState<{ index: number; rect: DOMRect } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current; if (!el) return;
    const box = el.getBoundingClientRect(), vw = window.innerWidth, vh = window.innerHeight;
    let x = state.x, y = state.y;
    if (x + box.width > vw - 6) x = Math.max(6, (parent ? state.x - box.width - (state.anchor?.width ?? 0) : vw - box.width - 6));
    if (y + box.height > vh - 6) y = state.anchor && !parent ? Math.max(6, state.anchor.top - box.height - 2) : Math.max(6, vh - box.height - 6);
    setPos({ x, y, ready: true });
  }, [state]);
  useEffect(() => {
    if (parent) return;
    const away = (event: Event) => { if (!(event.target instanceof Node) || !document.querySelector('.zs-menu-layer')?.contains(event.target)) close(); };
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.stopPropagation(); close(); } };
    const timer = setTimeout(() => { document.addEventListener('mousedown', away, true); window.addEventListener('blur', close); window.addEventListener('resize', close); }, 0);
    document.addEventListener('keydown', key, true);
    return () => { clearTimeout(timer); document.removeEventListener('mousedown', away, true); document.removeEventListener('keydown', key, true); window.removeEventListener('blur', close); window.removeEventListener('resize', close); };
  }, [close, parent]);
  const body = <div ref={ref} className="zs-menu" role="menu" style={{ left: pos.x, top: pos.y, visibility: pos.ready ? 'visible' : 'hidden' }}>
    {state.items.map((item, index) => item.separator ? <div key={index} className="zs-menu-sep" role="separator" /> :
      <button key={index} type="button" role="menuitem" className={`zs-menu-item${item.danger ? ' zs-danger' : ''}`} disabled={item.disabled}
        onMouseEnter={event => setSub(item.sub ? { index, rect: event.currentTarget.getBoundingClientRect() } : null)}
        onClick={event => { if (item.sub) { setSub({ index, rect: event.currentTarget.getBoundingClientRect() }); return; } close(); item.run?.(); }}>
        <span className="zs-menu-ico">{item.checked ? <Icon name="check" size={14} /> : item.icon ? <Icon name={item.icon} size={14} /> : null}</span>
        <span className="zs-menu-label">{item.label}</span>
        {item.hint && <span className="zs-menu-hint">{item.hint}</span>}
        {item.sub && <Icon name="chevron-right" size={12} />}
      </button>)}
    {sub && state.items[sub.index]?.sub && <MenuView state={{ items: state.items[sub.index].sub!, x: sub.rect.right, y: sub.rect.top, anchor: sub.rect }} close={close} parent={ref.current ?? undefined} />}
  </div>;
  return parent ? body : createPortal(<div className="zs-menu-layer">{body}</div>, document.body);
}

export function Modal({ title, children, onClose, footer, wide, className = '' }: { title: string; children: ReactNode; onClose(): void; footer?: ReactNode; wide?: boolean; className?: string }) {
  useEffect(() => {
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape' && !document.querySelector('.zs-menu-layer')) { event.stopPropagation(); onClose(); } };
    document.addEventListener('keydown', key, true);
    return () => document.removeEventListener('keydown', key, true);
  }, [onClose]);
  return createPortal(<div className="zs-modal-back" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
    <div className={`zs-modal${wide ? ' zs-modal--wide' : ''} ${className}`} role="dialog" aria-modal="true" aria-label={title}>
      <header className="zs-modal-head"><h2>{title}</h2><IconButton icon="x" label={tr('act.close')} onClick={onClose} /></header>
      <div className="zs-modal-body">{children}</div>
      {footer && <footer className="zs-modal-foot">{footer}</footer>}
    </div>
  </div>, document.body);
}

export function Confirm({ title, body, confirm, danger, onConfirm, onCancel }: { title: string; body: ReactNode; confirm: string; danger?: boolean; onConfirm(): void; onCancel(): void }) {
  return <Modal title={title} onClose={onCancel} footer={<>
    <button type="button" className="zs-btn" onClick={onCancel}>{tr('act.cancel')}</button>
    <button type="button" className={`zs-btn ${danger ? 'zs-btn--danger' : 'zs-btn--primary'}`} autoFocus onClick={onConfirm}>{confirm}</button>
  </>}><div className="zs-confirm-body">{body}</div></Modal>;
}

export function Prompt({ title, label, initial, onSubmit, onCancel }: { title: string; label: string; initial: string; onSubmit(value: string): void; onCancel(): void }) {
  const [value, setValue] = useState(initial);
  return <Modal title={title} onClose={onCancel} footer={<>
    <button type="button" className="zs-btn" onClick={onCancel}>{tr('act.cancel')}</button>
    <button type="button" className="zs-btn zs-btn--primary" onClick={() => onSubmit(value.trim())}>{tr('act.save')}</button>
  </>}>
    <label className="zs-field"><span>{label}</span><input className="zs-input" autoFocus value={value} onChange={event => setValue(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') onSubmit(value.trim()); }} /></label>
  </Modal>;
}

/** A custom dropdown (native select popups do not open in the sidebar browser). */
export function Select<T extends string>({ value, options, onChange, label, className = '' }: { value: T; options: Array<{ value: NoInfer<T>; label: string }>; onChange(value: NoInfer<T>): void; label: string; className?: string }) {
  const menu = useMenu();
  const current = options.find(option => option.value === value);
  return <button type="button" className={`zs-select ${className}`} aria-label={label} title={label} onClick={event => menu(options.map(option => ({ label: option.label, checked: option.value === value, run: () => onChange(option.value) })), event)}>
    <span className="zs-select-label">{current?.label ?? label}</span><Icon name="chevron" size={12} />
  </button>;
}

type Toast = { id: number; text: string; action?: { label: string; run(): void } };
const ToastContext = createContext<(text: string, action?: Toast['action']) => void>(() => {});
export function ToastHost({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const show = useCallback((text: string, action?: Toast['action']) => {
    const id = Date.now() + Math.random();
    setToasts(list => [...list.slice(-2), { id, text, action }]);
    setTimeout(() => setToasts(list => list.filter(toast => toast.id !== id)), action ? 7000 : 3200);
  }, []);
  return <ToastContext.Provider value={show}>{children}
    {createPortal(<div className="zs-toasts" role="status" aria-live="polite">{toasts.map(toast => <div key={toast.id} className="zs-toast"><span>{toast.text}</span>{toast.action && <button type="button" className="zs-linkbtn" onClick={() => { toast.action!.run(); setToasts(list => list.filter(item => item.id !== toast.id)); }}>{toast.action.label}</button>}</div>)}</div>, document.body)}
  </ToastContext.Provider>;
}
export function useToast() { return useContext(ToastContext); }

export function Empty({ icon, text, children }: { icon?: string; text: string; children?: ReactNode }) {
  return <div className="zs-empty">{icon && <Icon name={icon} size={22} />}<p>{text}</p>{children}</div>;
}

/** A pane edge the user drags to resize. */
export function Resizer({ side, onResize }: { side: 'left' | 'right'; onResize(delta: number): void }) {
  return <div className={`zs-resizer zs-resizer--${side}`} role="separator" aria-orientation="vertical" onPointerDown={event => {
    event.preventDefault();
    const target = event.currentTarget; target.setPointerCapture(event.pointerId);
    let last = event.clientX;
    const move = (e: PointerEvent) => { onResize(e.clientX - last); last = e.clientX; };
    const up = () => { target.removeEventListener('pointermove', move); target.removeEventListener('pointerup', up); document.body.classList.remove('zs-resizing'); };
    target.addEventListener('pointermove', move); target.addEventListener('pointerup', up);
    document.body.classList.add('zs-resizing');
  }} />;
}

export function relativeTime(time: number): string {
  if (!time) return '';
  const diff = (Date.now() - time) / 1000;
  const format = new Intl.RelativeTimeFormat(document.documentElement.lang || undefined, { numeric: 'auto' });
  if (diff < 60) return format.format(-Math.round(diff), 'second');
  if (diff < 3600) return format.format(-Math.round(diff / 60), 'minute');
  if (diff < 86400) return format.format(-Math.round(diff / 3600), 'hour');
  if (diff < 86400 * 7) return format.format(-Math.round(diff / 86400), 'day');
  return new Date(time).toLocaleDateString(document.documentElement.lang || undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}
