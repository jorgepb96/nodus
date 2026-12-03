/* Local Reading Manager state. Keys belong to a library, so group items and
 * copies in My Library can keep independent reading histories. */
export const STATUSES = ["unstarted", "pending", "reading", "paused", "read"];
export const EMPTY_READING = Object.freeze({ status: "unstarted", progress: 0 });
export const sameOrder = (a, b) => a.length === b.length && a.every((key, index) => key === b[index]);
export const percentage = (value) => Math.round(Math.max(0, Math.min(100, Number(value) || 0)));
export const itemKey = (item) => item.libraryID + ":" + item.key;
export const libraryQueue = (libraryID) => libraryID + ":library";
export const collectionQueue = (collection) => collection.libraryID + ":collection:" + collection.key;

export function moveInQueue(queue, selected, position, mode = "insert") {
  const keys = new Set(selected);
  const moving = queue.filter((key) => keys.has(key));
  const remaining = queue.filter((key) => !keys.has(key));
  const index = Math.max(0, Math.min(queue.length - moving.length, position - 1));
  if (mode === "swap" && moving.length === 1) {
    const next = [...queue];
    const from = queue.indexOf(moving[0]);
    if (from !== -1) [next[index], next[from]] = [next[from], next[index]];
    return next;
  }
  remaining.splice(index, 0, ...moving);
  return remaining;
}

export function changeStatus(record, status) {
  let progress = record.progress;
  if (status === "read") progress = 100;
  if (status === "unstarted") progress = 0;
  return { ...record, status, progress, manualProgress: status === "unstarted" || record.manualProgress };
}

export function changeProgress(record, progress) {
  if (record.status === "read") return record;
  return { ...record, progress: percentage(progress), manualProgress: true,
    status: record.status === "unstarted" ? "pending" : record.status };
}

export function recordPosition(record, attachment, point, progress) {
  const status = record.status === "unstarted" || record.status === "pending" ? "reading" : record.status;
  return {
    ...record, status, progress: status === "read" ? 100 : percentage(progress ?? record.progress),
    attachment, point, manualProgress: false, lastOpened: Date.now(),
  };
}

export function bookmarkKey(point) {
  if (point.type === "pdf") return "pdf:" + point.pageIndex;
  if (point.type === "epub") return "epub:" + point.cfi + ":" + (point.offset ?? 0);
  return "snapshot:" + Math.round(point.progress * 10);
}
