/* Nodus for Zotero — read aloud with the narration models installed in Nodus.
 * window.NodusVoice:
 *  - pure helpers (unit-tested): NDJSON splitting, base64, cache keys, item planning;
 *  - a temporary on-disk cache (<profile>/nodus-zotero-audio): entries expire after
 *    24 hours, the whole cache stays under 300 MB, and Settings can purge it;
 *  - a player that plays a list of items (one chat answer, or a paper sentence by
 *    sentence), starts with the first generated fragment and fetches the next items
 *    ahead of time. The audio itself comes from Nodus (/api/z/tts/stream); the plugin
 *    never synthesizes.
 */
/* eslint-disable no-undef */
(function () {
  "use strict";

  const CACHE_DIR_NAME = "nodus-zotero-audio";
  const CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;
  const CACHE_MAX_BYTES = 300 * 1024 * 1024;

  // ───────────────────────────── pure helpers ─────────────────────────────
  // Split a growing NDJSON buffer into parsed events and the unfinished tail.
  function ndjsonSplit(buffer) {
    const events = [];
    let rest = String(buffer || "");
    let at;
    while ((at = rest.indexOf("\n")) >= 0) {
      const line = rest.slice(0, at).trim();
      rest = rest.slice(at + 1);
      if (!line) continue;
      try { events.push(JSON.parse(line)); } catch (e) { /* a broken line is skipped */ }
    }
    return { events, rest };
  }
  function base64ToBytes(b64) {
    const bin = atob(String(b64 || ""));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  // Stable cache key for what would be spoken (same text + model + voice + language).
  function cacheKeySource(request) {
    const r = request || {};
    return ["v1", r.kind || "markdown", r.modelId || "", r.voiceId || "", r.language || "auto", String(r.text || "")].join("\u0001");
  }
  // FNV-1a 64-bit as hex (pure, sync, good enough to name temporary files).
  function hashKey(source) {
    let h1 = 0x811c9dc5, h2 = 0xcbf29ce4;
    const s = String(source);
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
      h2 = Math.imul(h2 ^ ((c * 31) & 0xffff), 0x01000193) >>> 0;
    }
    return h1.toString(16).padStart(8, "0") + h2.toString(16).padStart(8, "0");
  }
  // Which cache entries to delete: older than maxAge, then oldest first until under maxBytes.
  function planPrune(entries, now, maxAgeMs, maxBytes) {
    const list = (entries || []).slice().sort((a, b) => a.mtime - b.mtime);
    const remove = new Set();
    let total = 0;
    for (const e of list) { if (now - e.mtime > maxAgeMs) remove.add(e.path); else total += e.bytes; }
    for (const e of list) { if (total <= maxBytes) break; if (!remove.has(e.path)) { remove.add(e.path); total -= e.bytes; } }
    return [...remove];
  }
  // Estimated fraction played, from finished fragments plus the current position.
  function playedFraction(doneS, currentS, knownS, knownCount, totalCount) {
    const avg = knownCount ? knownS / knownCount : 0;
    const est = totalCount && avg ? avg * Math.max(totalCount, knownCount) : knownS;
    if (!(est > 0)) return 0;
    return Math.max(0, Math.min(1, (doneS + currentS) / est));
  }

  // ───────────────────────────── disk cache ─────────────────────────────
  function cacheDir() {
    const prof = Services.dirsvc.get("ProfD", Components.interfaces.nsIFile).path;
    return PathUtils.join(prof, CACHE_DIR_NAME);
  }
  async function cacheGet(key) {
    try {
      const dir = PathUtils.join(cacheDir(), key);
      const meta = JSON.parse(await IOUtils.readUTF8(PathUtils.join(dir, "meta.json")));
      const fragments = [];
      for (let i = 0; i < meta.fragments.length; i++) {
        fragments.push({ index: i, total: meta.fragments.length, durationS: meta.fragments[i].durationS, text: meta.fragments[i].text, bytes: await IOUtils.read(PathUtils.join(dir, i + ".wav")) });
      }
      // Touch: a replayed entry stays the newest.
      try { await IOUtils.setModificationTime(dir); } catch (e) {}
      return fragments.length ? fragments : null;
    } catch (e) { return null; }
  }
  async function cachePut(key, fragments) {
    try {
      const dir = PathUtils.join(cacheDir(), key);
      await IOUtils.makeDirectory(dir, { ignoreExisting: true, createAncestors: true });
      for (let i = 0; i < fragments.length; i++) await IOUtils.write(PathUtils.join(dir, i + ".wav"), fragments[i].bytes);
      await IOUtils.writeUTF8(PathUtils.join(dir, "meta.json"), JSON.stringify({ createdAt: Date.now(), fragments: fragments.map((f) => ({ durationS: f.durationS, text: f.text || "" })) }));
      await cachePrune();
    } catch (e) {}
  }
  async function cacheEntries() {
    const out = [];
    let children = [];
    try { children = await IOUtils.getChildren(cacheDir()); } catch (e) { return out; }
    for (const path of children) {
      try {
        const info = await IOUtils.stat(path);
        if (info.type !== "directory") continue;
        let bytes = 0;
        for (const f of await IOUtils.getChildren(path)) { try { bytes += (await IOUtils.stat(f)).size || 0; } catch (e) {} }
        out.push({ path, bytes, mtime: info.lastModified || 0 });
      } catch (e) {}
    }
    return out;
  }
  async function cachePrune() {
    const entries = await cacheEntries();
    for (const p of planPrune(entries, Date.now(), CACHE_MAX_AGE_MS, CACHE_MAX_BYTES)) { try { await IOUtils.remove(p, { recursive: true, ignoreAbsent: true }); } catch (e) {} }
  }
  async function cacheStats() {
    const entries = await cacheEntries();
    return { entries: entries.length, bytes: entries.reduce((n, e) => n + e.bytes, 0) };
  }
  async function cachePurge() {
    try { await IOUtils.remove(cacheDir(), { recursive: true, ignoreAbsent: true }); } catch (e) {}
  }

  // By default Gecko excludes media shorter than three seconds from its system controls.
  // Give short PCM WAVs a long enough container and use the media fragment's
  // end time to play only the original audio.
  function systemWav(bytes) {
    const original = { parts: [bytes], end: 0 };
    if (bytes.byteLength < 44) return original;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const tag = (at) => String.fromCharCode(...bytes.subarray(at, at + 4));
    if (tag(0) !== "RIFF" || tag(8) !== "WAVE") return original;
    let byteRate = 0, alignment = 0;
    for (let offset = 12; offset + 8 <= bytes.length;) {
      const length = view.getUint32(offset + 4, true);
      const start = offset + 8;
      if (start + length > bytes.length) break;
      if (tag(offset) === "fmt " && length >= 16) {
        if (view.getUint16(start, true) !== 1 || view.getUint16(start + 14, true) !== 16) break;
        byteRate = view.getUint32(start + 8, true);
        alignment = view.getUint16(start + 12, true);
      }
      if (tag(offset) === "data") {
        if (!byteRate || !alignment || !length || length % alignment || length / byteRate >= 3) break;
        const padded = Math.ceil(3.1 * byteRate / alignment) * alignment;
        if (padded > 8 * 1024 * 1024) break;
        const header = new Uint8Array(bytes.subarray(0, start));
        const headerView = new DataView(header.buffer, header.byteOffset, header.byteLength);
        headerView.setUint32(4, start + padded - 8, true);
        headerView.setUint32(offset + 4, padded, true);
        return { parts: [header, bytes.subarray(start, start + length), new Uint8Array(padded - length)], end: length / byteRate };
      }
      offset = start + length + (length % 2);
    }
    return original;
  }

  // A privileged sidebar has no Gecko media controller. Play in a dedicated
  // in-process content browser, which Gecko can register with the OS.
  async function openSystemAudio(metadata, handlers, signal) {
    const doc = window.top?.document;
    if (!doc?.createXULElement) return null;
    if (typeof Services !== "undefined" && !Services.prefs.getBoolPref("media.hardwaremediakeys.enabled", true)) return null;
    const browser = doc.createXULElement("browser");
    browser.setAttribute("type", "content");
    browser.setAttribute("remote", "false");
    browser.setAttribute("disableglobalhistory", "true");
    browser.setAttribute("data-nodus-audio", "");
    browser.setAttribute("src", "about:blank");
    browser.style.cssText = "position:fixed;width:0;height:0;opacity:0;pointer-events:none;";
    try {
      const loaded = await new Promise((resolve) => {
        const done = (ok) => {
          clearTimeout(timer);
          signal.removeEventListener("abort", cancel);
          browser.removeEventListener("load", ready, true);
          resolve(ok);
        };
        const ready = () => done(true);
        const cancel = () => done(false);
        const timer = setTimeout(cancel, 1000);
        browser.addEventListener("load", ready, true);
        signal.addEventListener("abort", cancel, { once: true });
        doc.documentElement.appendChild(browser);
      });
      if (!loaded || signal.aborted) { browser.remove(); return null; }
      const content = browser.contentWindow;
      const scope = content.wrappedJSObject;
      const session = scope.navigator.mediaSession;
      if (!session || !browser.browsingContext.mediaController) { browser.remove(); return null; }
      const Cu = Components.utils;
      session.metadata = new scope.MediaMetadata(Cu.cloneInto({ album: "Nodus for Zotero", ...metadata }, scope));
      for (const [action, handler] of Object.entries(handlers)) {
        try { session.setActionHandler(action, Cu.exportFunction(handler, scope)); } catch (e) {}
      }
      // Playback was requested from Nodus. Activate only this blank document.
      content.document.notifyUserGestureActivation();
      return {
        create(bytes) {
          const clip = systemWav(bytes);
          const url = content.URL.createObjectURL(new Blob(clip.parts, { type: "audio/wav" }));
          const audio = content.document.createElement("audio");
          audio.src = clip.end ? url + "#t=0," + clip.end.toFixed(7) : url;
          content.document.body.appendChild(audio);
          return {
            audio, end: clip.end,
            release() { audio.remove(); content.URL.revokeObjectURL(url); },
          };
        },
        state(value) { try { session.playbackState = value; } catch (e) {} },
        position(audio, duration) {
          if (!Number.isFinite(duration) || duration <= 0) return;
          try {
            session.setPositionState(Cu.cloneInto({
              duration, position: Math.min(duration, audio.currentTime), playbackRate: audio.playbackRate,
            }, scope));
          } catch (e) {}
        },
        close() { browser.remove(); },
      };
    } catch (e) {
      browser.remove();
      return null;
    }
  }

  // ───────────────────────────── player ─────────────────────────────
  // stream(request, { signal, onEvent }) → Promise: posts to /api/z/tts/stream and
  // calls onEvent for every NDJSON event. Provided by the sidebar (it owns the link).
  function createPlayer({ stream }) {
    const listeners = new Set();
    let state = { key: null, phase: "idle", generated: 0, total: 0, played: 0, error: null, paused: false };
    let run = null;
    const emit = (patch) => { state = Object.assign({}, state, patch); for (const fn of listeners) { try { fn(state); } catch (e) {} } };
    window.addEventListener?.("unload", stop, { once: true });

    function seek(r, time, relative = false) {
      const audio = r.audio;
      if (!audio || !Number.isFinite(time)) return;
      const duration = r.fragmentEnd || audio.duration;
      if (!Number.isFinite(duration) || duration <= 0) return;
      const limit = r.fragmentEnd ? Math.max(0, duration - 0.01) : duration;
      audio.currentTime = Math.max(0, Math.min(limit, relative ? audio.currentTime + time : time));
    }

    async function attachSystemAudio(r) {
      const opts = r.opts;
      if (!opts.media) return;
      const current = (callback) => (details) => {
        if (run === r && !r.stopped) callback(details);
      };
      const handlers = {
        play: current(resume),
        pause: current(pause),
        stop: current(stop),
        seekto: current(({ seekTime }) => seek(r, seekTime)),
        seekbackward: current(({ seekOffset }) => seek(r, -(seekOffset || 10), true)),
        seekforward: current(({ seekOffset }) => seek(r, seekOffset || 10, true)),
      };
      if (opts.onPrevious) handlers.previoustrack = current(opts.onPrevious);
      if (opts.onNext) handlers.nexttrack = current(opts.onNext);
      const output = await openSystemAudio(opts.media, handlers, r.controller.signal);
      if (run !== r || r.stopped) output?.close();
      else r.systemAudio = output;
    }

    function detachSystemAudio(r) {
      const output = r.systemAudio;
      r.systemAudio = null;
      if (output) { try { output.close(); } catch (e) {} }
    }

    function makeLoader(r, item, useCache) {
      const loader = { fragments: [], done: false, error: null, total: 0, waiters: [], controller: new AbortController() };
      const wake = () => { const w = loader.waiters.splice(0); w.forEach((fn) => fn()); };
      loader.started = (async () => {
        const key = useCache ? hashKey(cacheKeySource(item.request)) : null;
        const cached = key ? await cacheGet(key) : null;
        if (cached) { loader.fragments.push(...cached); loader.total = cached.length; loader.done = true; wake(); return; }
        try {
          await stream(item.request, {
            signal: loader.controller.signal,
            onEvent: (ev) => {
              // Nodus sends base64 over HTTP; the standalone engine hands the bytes over directly.
              if (ev.type === "fragment" && (ev.audio || ev.bytes)) {
                loader.fragments.push({ index: ev.index, total: ev.total, durationS: Number(ev.durationS) || 0, text: ev.text || "", bytes: ev.bytes || base64ToBytes(ev.audio) });
                loader.total = Number(ev.total) || loader.fragments.length;
                wake();
                if (r === run) r.onGenerated();
              } else if (ev.type === "error") loader.error = String(ev.error || "error");
            },
          });
        } catch (e) { if (!loader.controller.signal.aborted) loader.error = (e && e.message) || String(e); }
        loader.done = true; wake();
        if (key && !loader.error && loader.fragments.length && !loader.controller.signal.aborted) cachePut(key, loader.fragments);
      })();
      return loader;
    }
    // The j-th fragment of a loader once it exists, or null when the item has no more.
    function fragmentAt(loader, j) {
      if (loader.fragments[j]) return Promise.resolve(loader.fragments[j]);
      if (loader.done) return Promise.resolve(null);
      return new Promise((resolve) => loader.waiters.push(() => resolve(fragmentAt(loader, j))));
    }

    async function playItems(key, items, opts) {
      stop();
      opts = opts || {};
      const prefetch = Math.max(0, opts.prefetch == null ? 2 : opts.prefetch);
      const useCache = opts.cache !== false;
      const r = {
        key, items, loaders: [], stopped: false, paused: false, resumeWaiters: [],
        audio: null, fragmentEnd: 0, systemAudio: null, controller: new AbortController(),
        doneS: 0, knownS: 0, knownCount: 0, opts,
      };
      run = r;
      r.systemReady = attachSystemAudio(r);
      emit({ key, phase: "starting", generated: 0, total: items.length > 1 ? items.length : 0, played: 0, error: null, paused: false });
      const loaderFor = (i) => {
        if (i >= items.length) return null;
        if (!r.loaders[i]) r.loaders[i] = makeLoader(r, items[i], useCache);
        return r.loaders[i];
      };
      r.onGenerated = () => {
        if (items.length > 1) emit({ generated: r.loaders.filter((l) => l && l.done).length, total: items.length });
        else { const l = r.loaders[0]; emit({ generated: l.fragments.length, total: l.total || l.fragments.length }); }
      };
      let lastError = null;
      for (let i = 0; i < items.length && !r.stopped; i++) {
        for (let k = i; k <= i + prefetch; k++) loaderFor(k);
        const loader = loaderFor(i);
        let started = false;
        let playing = false;
        const onPlaying = opts.onItemPlaying && (() => {
          if (playing) return;
          playing = true;
          try { opts.onItemPlaying(i, items[i]); } catch (e) {}
        });
        for (let j = 0; !r.stopped; j++) {
          // Waiting on generation: "starting" before the first sound, "buffering" after.
          if (!loader.fragments[j] && !loader.done) emit({ phase: r.knownCount ? "buffering" : "starting" });
          const fragment = await fragmentAt(loader, j);
          if (!fragment || r.stopped) break;
          if (!started) { started = true; if (opts.onItemStart) { try { opts.onItemStart(i, items[i]); } catch (e) {} } }
          r.knownS += fragment.durationS; r.knownCount += 1;
          await playFragment(r, fragment, loader, onPlaying);
        }
        if (loader.error) lastError = loader.error;
        if (r.loaders[i]) r.loaders[i].fragments = []; // free memory as we go
        if (opts.onItemEnd && !r.stopped) { try { opts.onItemEnd(i, items[i]); } catch (e) {} }
      }
      if (run !== r) return;
      const reason = r.stopped ? "stopped" : lastError && !r.knownCount ? "error" : "done";
      r.controller.abort();
      detachSystemAudio(r);
      run = null;
      emit({ key: null, phase: "idle", played: reason === "done" ? 1 : state.played, error: reason === "error" ? lastError : null, paused: false });
      if (opts.onEnd) { try { opts.onEnd(reason, lastError); } catch (e) {} }
    }

    function applyRate(audio, rate) {
      try { audio.defaultPlaybackRate = rate; } catch (e) {}
      try { audio.playbackRate = rate; } catch (e) {}
    }

    async function playFragment(r, fragment, loader, onPlaying) {
      await r.systemReady;
      return new Promise((resolve) => {
        if (r.stopped) { resolve(); return; }
        // Paused between fragments: the next one waits for resume().
        if (r.paused) { r.resumeWaiters.push(() => { playFragment(r, fragment, loader, onPlaying).then(resolve); }); return; }
        let output = r.systemAudio;
        let media;
        if (output) {
          try { media = output.create(fragment.bytes); }
          catch (e) { detachSystemAudio(r); output = null; }
        }
        if (!media) {
          const url = URL.createObjectURL(new Blob([fragment.bytes], { type: "audio/wav" }));
          media = { audio: new Audio(url), end: 0, release: () => URL.revokeObjectURL(url) };
        }
        const { audio, end, release } = media;
        try { audio.preservesPitch = true; audio.mozPreservesPitch = true; } catch (e) {}
        const rate0 = Number(r.opts.rate) > 0 ? Number(r.opts.rate) : 1;
        // Loading resets playbackRate to defaultPlaybackRate: set both.
        audio.defaultPlaybackRate = rate0; audio.playbackRate = rate0;
        r.audio = audio; r.fragmentEnd = end;
        const total = r.items.length > 1 ? 0 : loader.total;
        const progress = () => emit({ played: playedFraction(r.doneS, end ? Math.min(end, audio.currentTime) : audio.currentTime || 0, r.knownS, r.knownCount, total) });
        const position = () => output?.position(audio, end || audio.duration);
        let finished = false;
        const finish = (retry = false) => {
          if (finished) return;
          finished = true;
          audio.ontimeupdate = audio.onended = audio.onerror = null;
          audio.onpause = audio.onplaying = audio.onseeked = audio.onratechange = null;
          try { release(); } catch (e) {}
          r.audio = null;
          r.fragmentEnd = 0;
          r.finishCurrent = null;
          if (retry && output && !r.stopped) {
            detachSystemAudio(r);
            playFragment(r, fragment, loader, onPlaying).then(resolve);
            return;
          }
          r.doneS += fragment.durationS;
          resolve();
        };
        r.finishCurrent = () => finish();
        // Some engines only take a new rate at the next timeupdate of a playing
        // element: re-apply it there when it was changed meanwhile.
        audio.ontimeupdate = () => {
          const want = Number(r.opts.rate) > 0 ? Number(r.opts.rate) : 1;
          if (Math.abs((audio.playbackRate || 0) - want) > 0.001) applyRate(audio, want);
          progress();
        };
        audio.onended = () => finish();
        audio.onerror = () => finish(true);
        audio.onpause = () => {
          if (end && !r.paused && audio.currentTime >= end - 0.001) finish();
          else position();
        };
        audio.onplaying = () => {
          if (!r.paused && !r.stopped) {
            output?.state("playing");
            onPlaying?.();
          }
          position();
        };
        audio.onseeked = audio.onratechange = position;
        emit({ phase: "playing" });
        if (finished || r.paused) return;
        const p = audio.play();
        if (p && p.catch) p.catch(() => finish(true));
      });
    }

    // Pause keeps the list, the fetched audio and the position; resume continues.
    function pause() {
      const r = run;
      if (!r || r.paused) return;
      r.paused = true;
      if (r.audio) { try { r.audio.pause(); } catch (e) {} }
      r.systemAudio?.state("paused");
      if (r.opts.onPause) { try { r.opts.onPause(); } catch (e) {} }
      emit({ paused: true });
    }
    function resume() {
      const r = run;
      if (!r || !r.paused) return;
      r.paused = false;
      if (r.fragmentEnd && r.audio.currentTime >= r.fragmentEnd - 0.001) r.finishCurrent();
      else if (r.audio) { const p = r.audio.play(); if (p && p.catch) p.catch(() => {}); }
      r.resumeWaiters.splice(0).forEach((fn) => fn());
      r.systemAudio?.state("playing");
      if (r.opts.onResume) { try { r.opts.onResume(); } catch (e) {} }
      emit({ paused: false });
    }
    function stop() {
      const r = run;
      if (!r) return;
      r.stopped = true;
      r.controller.abort();
      r.paused = false;
      r.resumeWaiters.splice(0).forEach((fn) => fn());
      for (const l of r.loaders) { if (l) { try { l.controller.abort(); } catch (e) {} l.waiters.splice(0).forEach((fn) => fn()); } }
      if (r.audio) { try { r.audio.pause(); } catch (e) {} }
      if (r.finishCurrent) r.finishCurrent();
      detachSystemAudio(r);
    }
    return {
      playItems, stop, pause, resume,
      get state() { return state; },
      isActive(key) { return !!run && (key == null || run.key === key); },
      // The new speed applies at once to the fragment playing, not from the next one.
      setRate(rate) { if (run) { run.opts.rate = rate; if (run.audio) applyRate(run.audio, rate); } },
      onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    };
  }

  // Voices a model can speak with: its engine, its languages (when the model lists
  // them) and the languages the user picked. Picked languages the model does not
  // offer are ignored; none left means no language filter.
  function voiceLanguagesFor(cat, modelId) {
    if (!cat || !Array.isArray(cat.models) || !cat.models.length) return [];
    const model = cat.models.find((m) => m.id === modelId) || cat.models[0];
    const own = Array.isArray(model.languages) ? model.languages : [];
    const langs = [];
    for (const v of cat.voices || []) {
      if (!Array.isArray(v.engines) || !v.engines.includes(model.engine)) continue;
      if (own.length && !own.includes(v.language)) continue;
      if (v.language && !langs.includes(v.language)) langs.push(v.language);
    }
    return langs;
  }
  function voicesFor(cat, modelId, langs) {
    if (!cat || !Array.isArray(cat.models) || !cat.models.length) return [];
    const model = cat.models.find((m) => m.id === modelId) || cat.models[0];
    const own = Array.isArray(model.languages) ? model.languages : [];
    const offered = voiceLanguagesFor(cat, model.id);
    const picked = (Array.isArray(langs) ? langs : []).filter((l) => offered.includes(l));
    return (cat.voices || []).filter((v) => Array.isArray(v.engines) && v.engines.includes(model.engine)
      && (!own.length || own.includes(v.language))
      && (!picked.length || picked.includes(v.language)));
  }

  window.NodusVoice = {
    voicesFor, voiceLanguagesFor,
    CACHE_MAX_AGE_MS, CACHE_MAX_BYTES,
    ndjsonSplit, base64ToBytes, cacheKeySource, hashKey, planPrune, playedFraction,
    cacheDir, cacheGet, cachePut, cacheStats, cachePrune, cachePurge,
    createPlayer,
  };
})();
