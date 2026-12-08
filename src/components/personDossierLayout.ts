/** Shared visual contract for every section and add action in a person dossier. */
export const PERSON_DOSSIER_SECTION_CLASS =
  'rounded-md border border-neutral-200 bg-neutral-50 p-3 dark:border-neutral-800 dark:bg-neutral-900/40';

/**
 * Add actions are icon-only squares: a translated label inside the button wrapped into a
 * vertical stack and squeezed the section description next to it, so the wording moved to
 * the tooltip and the button keeps a fixed, language-independent footprint.
 */
export const PERSON_DOSSIER_ADD_BUTTON_CLASS =
  'btn btn-ghost h-8 w-8 shrink-0 justify-center border border-neutral-300 p-0 dark:border-neutral-700';

/** Add actions whose label carries state (busy, regenerate…) and cannot collapse to an icon. */
export const PERSON_DOSSIER_ACTION_BUTTON_CLASS =
  'btn btn-ghost h-auto min-h-9 min-w-44 shrink-0 justify-center gap-1.5 whitespace-normal border border-neutral-300 px-4 py-2 text-center text-[11px] leading-snug dark:border-neutral-700';

/**
 * Buttons of the record modals (a person, a document). Every labelled action is one height and
 * every icon action one square, so a row of them shares a baseline whatever the language.
 */
export const RECORD_BUTTON_CLASS =
  'btn btn-ghost h-9 shrink-0 gap-1.5 whitespace-nowrap border border-neutral-300 px-3 text-xs dark:border-neutral-700';
export const RECORD_ICON_BUTTON_CLASS = 'btn btn-ghost h-9 w-9 shrink-0 p-0';
/** The same square, one step smaller: inside a row, a field heading or a list. */
export const RECORD_SMALL_ICON_BUTTON_CLASS = 'btn btn-ghost h-8 w-8 shrink-0 p-0';
export const RECORD_ROW_BUTTON_CLASS =
  'btn btn-ghost h-8 w-8 shrink-0 p-0 text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-100';
export const RECORD_DIVIDER_CLASS = 'mx-1 h-5 w-px shrink-0 bg-neutral-200 dark:bg-neutral-800';
export const RECORD_HEADING_CLASS = 'text-xs font-semibold uppercase tracking-wide text-neutral-500';
