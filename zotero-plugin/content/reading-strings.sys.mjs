/* Shared Nodus en/es strings for the sidebar, Zotero chrome and reader.
 * Use the same keys and {argument} interpolation as the sidebar dictionary. */
const I18N = {
  en: {
    title: "Reading Manager", tab: "Reading", status: "Status", queue: "Queue", progressColumn: "Progress",
    unstarted: "Not started", pending: "Pending", reading: "In progress", paused: "Paused", read: "Read",
    progress: "Reading progress", editProgress: "Set reading progress…", resume: "Continue reading",
    add: "Add to queue", remove: "Remove from queue", toStart: "Move to start", toEnd: "Move to end",
    addGlobal: "Add to library queue", removeGlobal: "Remove from library queue",
    position: "Set position…", positionNumber: "Position (1–{max})", undo: "Undo reading change",
    swap: "Swap positions", insert: "Insert and shift", preview: "Queue preview",
    queueChanged: "The queue changed while the preview was open. Reopen it to try again.",
    positionHint: "Position {n}. Double-click to move.",
    dragHint: "Position {n}. Double-click or drag to move.",
    save: "Save", cancel: "Cancel", close: "Close", error: "Could not update the Reading Manager.",
    openError: "Could not open this document.", unavailable: "Reading Manager data could not be opened.",
    current: "Current queue", global: "Library queue", stats: "Reading statistics",
    resumeLast: "Continue last reading", next: "Next in reading queue", empty: "This queue is empty.",
    completed: "Completed", none: "Select a library or collection to see its reading queue.",
    enabled: "Enable Reading Manager", automatic: "Update progress from the reader",
    removeRead: "Remove completed readings from all queues", local: "Reading data is stored on this device.",
    percent: "{n}%", bookmarks: "Bookmarks", bookmarkHere: "Bookmark current position",
    bookmarkPage: "Bookmark current page", bookmarked: "Position bookmarked", bookmarkLast: "Go to last bookmark",
    bookmarkList: "Saved bookmarks", bookmarkCount: "{n}", noBookmarks: "No bookmarks saved.", pausedHere: "Paused here", sentenceN: "Sentence {n}",
    goBookmark: "Go to bookmark", rename: "Rename bookmark", delete: "Delete bookmark",
    bookmarkName: "Bookmark name", lastSaved: "Last saved", markRead: "Mark as read", markedRead: "Marked as read",
    page: "Page {page}", pageOf: "Page {page} of {total}",
    epubPosition: "Position {page}", epubPositionOf: "Position {page} of {total}",
    snapshotPosition: "Scroll position {n}%", loadingPosition: "Waiting for reader position…",
  },
  es: {
    title: "Gestor de lecturas", tab: "Lecturas", status: "Estado", queue: "Cola", progressColumn: "Progreso",
    unstarted: "Sin iniciar", pending: "Pendiente", reading: "En curso", paused: "En pausa", read: "Leído",
    progress: "Progreso de lectura", editProgress: "Cambiar el progreso…", resume: "Continuar leyendo",
    add: "Añadir a la cola", remove: "Retirar de la cola", toStart: "Mover al principio", toEnd: "Mover al final",
    addGlobal: "Añadir a la cola general", removeGlobal: "Retirar de la cola general",
    position: "Cambiar posición…", positionNumber: "Posición (1–{max})", undo: "Deshacer cambio de lectura",
    swap: "Intercambiar posiciones", insert: "Insertar y desplazar", preview: "Vista previa de la cola",
    queueChanged: "La cola cambió mientras la vista previa estaba abierta. Vuelve a abrirla para intentarlo de nuevo.",
    positionHint: "Posición {n}. Haz doble clic para moverla.",
    dragHint: "Posición {n}. Haz doble clic o arrastra para moverla.",
    save: "Guardar", cancel: "Cancelar", close: "Cerrar", error: "No se pudo actualizar el gestor de lecturas.",
    openError: "No se pudo abrir este documento.", unavailable: "No se pudieron abrir los datos del gestor de lecturas.",
    current: "Cola actual", global: "Cola general", stats: "Estadísticas de lectura",
    resumeLast: "Continuar la última lectura", next: "Siguiente en la cola", empty: "La cola está vacía.",
    completed: "Completadas", none: "Selecciona una biblioteca o una colección para ver su cola de lectura.",
    enabled: "Activar el gestor de lecturas", automatic: "Actualizar el progreso desde el lector",
    removeRead: "Retirar las lecturas completadas de todas las colas", local: "Los datos de lectura se guardan en este dispositivo.",
    percent: "{n} %", bookmarks: "Marcadores", bookmarkHere: "Marcar la posición actual",
    bookmarkPage: "Marcar la página actual", bookmarked: "Marcador guardado", bookmarkLast: "Ir al último marcador",
    bookmarkList: "Marcadores guardados", bookmarkCount: "{n}", noBookmarks: "Aún no hay marcadores.", pausedHere: "Pausado aquí", sentenceN: "Frase {n}",
    goBookmark: "Ir al marcador", rename: "Renombrar marcador", delete: "Eliminar marcador",
    bookmarkName: "Nombre del marcador", lastSaved: "Último guardado", markRead: "Marcar como leído", markedRead: "Marcado como leído",
    page: "Página {page}", pageOf: "Página {page} de {total}",
    epubPosition: "Posición {page}", epubPositionOf: "Posición {page} de {total}",
    snapshotPosition: "Posición en el documento {n} %", loadingPosition: "Esperando la posición del lector…",
  },
};

export function readingText(lang, key, values = {}) {
  const locale = lang === "es" ? "es" : "en";
  return (I18N[locale][key] || I18N.en[key] || key).replace(/\{(\w+)\}/g, (match, name) =>
    Object.hasOwn(values, name) ? String(values[name]) : match);
}
