/* Nodus for Zotero — standalone provider client.
 * Talks directly to AI providers (same set as Nodus) using the user's own keys,
 * so the plugin works without Nodus running. Exposed as window.NodusProviders.
 */
/* eslint-disable no-undef */
(function () {
  "use strict";

  // kind: 'openai' = OpenAI-compatible chat/models; 'anthropic' = native; 'gemini' = OpenAI-compat chat + native model list.
  const PROVIDERS = [
    { id: "anthropic", label: "Anthropic", kind: "anthropic", needsKey: true },
    { id: "openai", label: "OpenAI", kind: "openai", needsKey: true, base: "https://api.openai.com/v1" },
    { id: "openrouter", label: "OpenRouter", kind: "openai", needsKey: true, base: "https://openrouter.ai/api/v1", listNoKey: true },
    { id: "groq", label: "Groq", kind: "openai", needsKey: true, base: "https://api.groq.com/openai/v1" },
    { id: "cerebras", label: "Cerebras", kind: "openai", needsKey: true, base: "https://api.cerebras.ai/v1" },
    { id: "deepseek", label: "DeepSeek", kind: "openai", needsKey: true, base: "https://api.deepseek.com" },
    { id: "gemini", label: "Google Gemini", kind: "gemini", needsKey: true, base: "https://generativelanguage.googleapis.com/v1beta/openai" },
    { id: "xiaomi", label: "Xiaomi MiMo", kind: "openai", needsKey: true, base: "https://api.xiaomimimo.com/v1" },
    { id: "opencode-go", label: "OpenCode Go", kind: "openai", needsKey: true, base: "https://opencode.ai/zen/go/v1", listNoKey: true },
    { id: "ollama", label: "Ollama", kind: "openai", needsKey: false, local: true, defaultBase: "http://localhost:11434" },
    { id: "lmstudio", label: "LM Studio", kind: "openai", needsKey: false, local: true, defaultBase: "http://localhost:1234" },
    // Subscription runtimes: only usable in Link mode (Nodus owns the OAuth/binary). Shown for info.
    { id: "codex", label: "ChatGPT · Codex", subscription: true, note: "codex" },
    { id: "github-copilot", label: "GitHub Copilot", subscription: true, note: "sub" },
  ];
  const byId = (id) => PROVIDERS.find((p) => p.id === id);

  function localServerBase(value, fallback) {
    const base = String(value || fallback || "").replace(/\/+$/, "");
    if (!/^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(?:\/|$)/i.test(base)) {
      throw new Error("Local model servers must use localhost, 127.0.0.1 or [::1].");
    }
    return base;
  }

  function chatBase(provider, localBase) {
    const p = byId(provider);
    if (!p) throw new Error("Unknown provider " + provider);
    if (p.local) return localServerBase(localBase, p.defaultBase) + "/v1";
    return p.base;
  }

  // ── Model prices ──
  // Only some providers publish a price in their models response: OpenRouter
  // (`pricing`, USD per token) and OpenCode Go (`cost`, USD per million tokens).
  // Local servers have no per-use price, and no other provider exposes one, so
  // those models stay unpriced instead of receiving a guess.
  const PER_MILLION = 1_000_000;
  function priceNumber(value) {
    if (value == null || value === "") return null;
    const n = Number(value);
    return Number.isFinite(n) && n >= 0 ? n : null;
  }
  function perMillionPrice(value) {
    const n = priceNumber(value);
    return n == null ? null : n * PER_MILLION;
  }
  function normalizeChatPricing(provider, entry) {
    if (provider === "openrouter") {
      const raw = entry && entry.pricing;
      if (!raw) return null;
      const input = perMillionPrice(raw.prompt);
      const output = perMillionPrice(raw.completion);
      const cached = perMillionPrice(raw.input_cache_read);
      const request = priceNumber(raw.request);
      if (input == null && output == null && request == null) return null;
      return {
        inputPerMillion: input,
        outputPerMillion: output,
        cachedInputPerMillion: cached,
        requestUsd: request,
        free: input === 0 && output === 0 && (request == null || request === 0),
      };
    }
    if (provider === "opencode-go") {
      const cost = entry && entry.cost;
      const text = cost && cost.text;
      if (!text) return null;
      const input = priceNumber(text.input && text.input.price);
      const output = priceNumber(text.output && text.output.price);
      const cached = priceNumber(text.input && text.input.cache && text.input.cache.read);
      // Some models cost more at peak hours; the base price is shown and the
      // multiplier is kept for the tooltip.
      const factors = Array.isArray(cost.multipliers)
        ? cost.multipliers.map((m) => priceNumber(m && m.factor)).filter((n) => n != null && n > 1)
        : [];
      if (input == null && output == null) return null;
      return {
        inputPerMillion: input,
        outputPerMillion: output,
        cachedInputPerMillion: cached,
        maxMultiplier: factors.length ? Math.max(...factors) : null,
        free: input === 0 && output === 0,
      };
    }
    return null;
  }
  const byIdOrder = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  // Every model with the price its provider publishes, when it publishes one.
  // The shape is [{ id, pricing }] with pricing null, { local: true } or
  // { inputPerMillion, outputPerMillion, cachedInputPerMillion, requestUsd,
  // maxMultiplier, free }.
  async function listModelCatalog(provider, opts) {
    opts = opts || {};
    const p = byId(provider);
    if (!p) return [];
    const key = opts.key || "";
    if (provider === "anthropic") {
      const res = await fetch("https://api.anthropic.com/v1/models?limit=1000", {
        headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "anthropic-dangerous-direct-browser-access": "true" },
      });
      if (!res.ok) throw new Error("Anthropic /models HTTP " + res.status);
      const d = await res.json();
      return (d.data || []).map((m) => m.id).filter(Boolean).sort().map((id) => ({ id, pricing: null }));
    }
    if (provider === "gemini") {
      const res = await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000", { headers: { "x-goog-api-key": key } });
      if (!res.ok) throw new Error("Gemini /models HTTP " + res.status);
      const d = await res.json();
      return (d.models || [])
        .filter((m) => (m.supportedGenerationMethods || []).includes("generateContent"))
        .map((m) => String(m.name || "").replace(/^models\//, ""))
        .filter(Boolean).sort().map((id) => ({ id, pricing: null }));
    }
    if (provider === "ollama") {
      const base = localServerBase(opts.localBase, p.defaultBase);
      const res = await fetch(base + "/api/tags");
      if (!res.ok) throw new Error("Ollama /api/tags HTTP " + res.status);
      const d = await res.json();
      return (d.models || []).map((m) => m.name).filter(Boolean).sort().map((id) => ({ id, pricing: { local: true } }));
    }
    // OpenAI-compatible /models
    const base = chatBase(provider, opts.localBase);
    const url = provider === "deepseek" ? "https://api.deepseek.com/models" : base + "/models";
    const headers = {};
    if (key && !(p.listNoKey && !key)) headers.Authorization = "Bearer " + key;
    const res = await fetch(url, { headers });
    if (!res.ok) throw new Error(p.label + " /models HTTP " + res.status);
    const d = await res.json();
    return (d.data || [])
      .map((m) => {
        if (!m || !m.id) return null;
        return { id: m.id, pricing: p.local ? { local: true } : normalizeChatPricing(provider, m) };
      })
      .filter(Boolean)
      .sort(byIdOrder);
  }
  // Plain ids: the shape the plugin used before prices, kept for its callers.
  async function listModels(provider, opts) {
    return (await listModelCatalog(provider, opts)).map((m) => m.id);
  }

  const DEFAULT_MAX_TOKENS = 8192;
  function clampMaxTokens(v) {
    const n = Number(v);
    if (!Number.isFinite(n) || n <= 0) return DEFAULT_MAX_TOKENS;
    return Math.min(200000, Math.max(256, Math.floor(n)));
  }

  // Reasoning/thinking control (per model, if it supports it). Levels:
  //   'default' — send nothing, let the model/provider decide
  //   'off'     — ask the model NOT to reason (faster/cheaper)
  //   'low'|'medium'|'high' — reasoning effort
  const REASONING_LEVELS = ["default", "off", "low", "medium", "high"];
  const THINK_BUDGET = { low: 1024, medium: 4096, high: 8192 };
  // OpenRouter (and OpenAI-style reasoning) spends a share of max_tokens on
  // thinking (high ≈ 80%): with 8192 the answer got ~1600 tokens and was cut.
  // The request asks for the answer budget plus room for that share.
  const EFFORT_SHARE = { low: 0.2, medium: 0.5, high: 0.8 };
  function outputBudget(maxTokens, reasoning) {
    const base = clampMaxTokens(maxTokens);
    const share = EFFORT_SHARE[reasoning];
    return share ? clampMaxTokens(Math.ceil(base / (1 - share))) : base;
  }

  // Body fragment for OpenAI-compatible chat. OpenRouter exposes a unified
  // `reasoning` object (verified against gemini/deepseek/mimo); other
  // OpenAI-compatible endpoints use the standard `reasoning_effort`. 'off' has
  // no portable "disable" on plain OpenAI-compat, so we simply don't request it.
  function reasoningBody(provider, level) {
    if (!level || level === "default") return {};
    if (provider === "openrouter") {
      return level === "off" ? { reasoning: { enabled: false } } : { reasoning: { effort: level } };
    }
    if (level === "off") return {};
    return { reasoning_effort: level };
  }

  function imageParts(images) {
    const out = [];
    for (const image of images || []) {
      if (!image) continue;
      if (typeof image === "string" && /^data:image\//i.test(image)) out.push({ url: image, label: "" });
      else if (image.dataUrl && /^data:image\//i.test(image.dataUrl)) out.push({ url: image.dataUrl, label: String(image.label || "") });
      else if (image.mimeType && image.data) out.push({ url: "data:" + image.mimeType + ";base64," + image.data, label: String(image.label || "") });
    }
    return out.slice(0, 6);
  }
  function withOpenAiImages(messages, images) {
    const normalized = (messages || []).map((m) => ({ role: m.role, content: m.content }));
    const visuals = imageParts(images);
    if (!visuals.length) return normalized;
    let i = normalized.length - 1;
    while (i >= 0 && normalized[i].role !== "user") i--;
    if (i < 0) { normalized.push({ role: "user", content: "" }); i = normalized.length - 1; }
    const original = normalized[i].content;
    const content = [{ type: "text", text: typeof original === "string" ? original : JSON.stringify(original || "") }];
    for (const visual of visuals) {
      if (visual.label) content.push({ type: "text", text: visual.label });
      content.push({ type: "image_url", image_url: { url: visual.url, detail: "high" } });
    }
    normalized[i] = { ...normalized[i], content };
    return normalized;
  }
  function withAnthropicImages(messages, images) {
    const normalized = (messages || []).map((m) => ({ role: m.role, content: m.content }));
    const visuals = imageParts(images);
    if (!visuals.length) return normalized;
    let i = normalized.length - 1;
    while (i >= 0 && normalized[i].role !== "user") i--;
    if (i < 0) { normalized.push({ role: "user", content: "" }); i = normalized.length - 1; }
    const original = normalized[i].content;
    const content = [{ type: "text", text: typeof original === "string" ? original : JSON.stringify(original || "") }];
    for (const visual of visuals) {
      const match = /^data:(image\/(?:png|jpeg|webp));base64,(.+)$/i.exec(visual.url);
      if (!match) continue;
      if (visual.label) content.push({ type: "text", text: visual.label });
      content.push({ type: "image", source: { type: "base64", media_type: match[1].toLowerCase(), data: match[2] } });
    }
    normalized[i] = { ...normalized[i], content };
    return normalized;
  }

  function embeddingBase(provider, localBase) {
    return chatBase(provider, localBase);
  }
  async function embed(modelRef, inputs, opts, signal) {
    opts = opts || {};
    const provider = modelRef && modelRef.provider;
    const model = modelRef && modelRef.model;
    const p = byId(provider);
    if (!p) throw new Error("Unknown provider " + provider);
    if (p.subscription || provider === "anthropic") throw new Error(p.label + " does not expose compatible embeddings.");
    const values = (Array.isArray(inputs) ? inputs : [inputs]).map((v) => String(v || ""));
    if (!values.length) return [];
    const base = embeddingBase(provider, opts.localBase);
    const headers = { "Content-Type": "application/json" };
    if (opts.key) headers.Authorization = "Bearer " + opts.key;
    if (provider === "openrouter") {
      headers["HTTP-Referer"] = "https://github.com/jorgepb96/nodus-for-zotero";
      headers["X-Title"] = "Nodus for Zotero";
    }
    const res = await fetch(base + "/embeddings", {
      method: "POST", headers,
      body: JSON.stringify({ model, input: values, encoding_format: "float" }),
      signal,
    });
    if (!res.ok) throw new Error(p.label + " embeddings HTTP " + res.status + " " + (await res.text()).slice(0, 200));
    const json = await res.json();
    const rows = Array.isArray(json && json.data) ? json.data.slice().sort((a, b) => Number(a.index) - Number(b.index)) : [];
    if (rows.length !== values.length || rows.some((r) => !Array.isArray(r.embedding))) throw new Error("Invalid embeddings response");
    return rows.map((r) => r.embedding.map(Number));
  }

  // Pure body builder for the Anthropic Messages API (unit-tested). `max_tokens`
  // is required by the API and was hardcoded to 4096, truncating long answers;
  // it is now configurable via opts.maxTokens. When reasoning is low/medium/high
  // we enable extended thinking and make room for it above max_tokens (Anthropic
  // counts thinking tokens toward max_tokens and requires max_tokens > budget).
  function buildAnthropicBody(model, system, messages, maxTokens, reasoning) {
    const body = { model, max_tokens: clampMaxTokens(maxTokens), stream: true, system: system || undefined, messages };
    const budget = THINK_BUDGET[reasoning];
    if (budget) {
      body.thinking = { type: "enabled", budget_tokens: budget };
      if (body.max_tokens <= budget) body.max_tokens = budget + clampMaxTokens(maxTokens);
    }
    return body;
  }

  function isProbablyTruncated(text, finishReason) {
    const value = String(text || "").trim();
    if (["length", "content_filter", "error"].includes(String(finishReason || "").toLowerCase())) return true;
    if (!value || value.length > 240) return false;
    if (/[.!?。！？…)\]}'"»”’]$/.test(value)) return false;
    return value.length >= 20 && value.split(/\s+/).length >= 4;
  }

  // messages: [{role:'user'|'assistant', content}]  system: string
  // A provider's refusal to turn reasoning off.
  function mandatoryReasoning(text) { return /reasoning[^.]{0,60}(mandatory|required|cannot be (disabled|turned off)|must be enabled)/i.test(String(text || "")); }
  async function chatStream(modelRef, opts, onDelta, signal) {
    const provider = modelRef.provider;
    const model = modelRef.model;
    const p = byId(provider);
    if (!p) throw new Error("Unknown provider " + provider);
    if (p.subscription) throw new Error("Subscriptions (ChatGPT/Copilot) run in Link mode via Nodus.");
    const key = (opts && opts.key) || "";
    const system = (opts && opts.system) || "";
    const messages = (opts && opts.messages) || [];
    const images = (opts && opts.images) || [];
    const maxTokens = opts && opts.maxTokens;
    const reasoning = (opts && opts.reasoning) || "default";

    if (provider === "anthropic") {
      return anthropicStream(key, model, system, withAnthropicImages(messages, images), maxTokens, reasoning, onDelta, signal);
    }
    // OpenAI-compatible (incl. gemini openai-compat, local servers)
    const base = chatBase(provider, opts && opts.localBase);
    const url = provider === "deepseek" ? "https://api.deepseek.com/chat/completions" : base + "/chat/completions";
    const headers = { "Content-Type": "application/json" };
    if (key) headers.Authorization = "Bearer " + key;
    if (provider === "openrouter") { headers["HTTP-Referer"] = "https://github.com/jorgepb96/nodus-for-zotero"; headers["X-Title"] = "Nodus for Zotero"; }
    const visualMessages = withOpenAiImages(messages, images);
    const body = { model, stream: true, messages: system ? [{ role: "system", content: system }, ...visualMessages] : visualMessages };
    // Only cap when the user configured a limit: omitting it lets the model use
    // its own (usually larger) default instead of an arbitrary ceiling.
    if (maxTokens) body.max_tokens = outputBudget(maxTokens, reasoning);
    Object.assign(body, reasoningBody(provider, reasoning));
    // Structured output when the caller asks for it (json_schema or json_object).
    if (opts && opts.responseFormat) body.response_format = opts.responseFormat;
    const res = await fetch(url, { method: "POST", headers, body: JSON.stringify(body), signal });
    if (!res.ok || !res.body) {
      const detail = res.ok ? "" : await res.text().catch(() => "");
      // Some models cannot think less ("Reasoning is mandatory for this endpoint and
      // cannot be disabled"): the same request again with the model's own reasoning.
      // The retry also drops the token cap: the reasoning counts towards it, and a small cap
      // is spent thinking before any answer is written.
      if (!res.ok && reasoning === "off" && mandatoryReasoning(detail)) return chatStream(modelRef, { ...opts, reasoning: "default", maxTokens: 0 }, onDelta, signal);
      throw new Error(p.label + " chat HTTP " + res.status + (detail ? " " + detail.slice(0, 200) : ""));
    }
    let finishReason = "";
    await readSSE(res.body, (json) => {
      if (json && json.error) throw new Error(p.label + " stream error: " + String(json.error.message || json.error.code || "unknown"));
      const delta = json && json.choices && json.choices[0] && json.choices[0].delta;
      if (delta && typeof delta.content === "string") onDelta(delta.content);
      const reason = json && json.choices && json.choices[0] && json.choices[0].finish_reason;
      if (reason) { finishReason = String(reason); return true; }
    });
    return { finishReason };
  }

  async function anthropicStream(key, model, system, messages, maxTokens, reasoning, onDelta, signal) {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "content-type": "application/json", "x-api-key": key,
        "anthropic-version": "2023-06-01", "anthropic-dangerous-direct-browser-access": "true",
      },
      body: JSON.stringify(buildAnthropicBody(model, system, messages, maxTokens, reasoning)),
      signal,
    });
    if (!res.ok || !res.body) throw new Error("Anthropic chat HTTP " + res.status + " " + (res.ok ? "" : (await res.text()).slice(0, 200)));
    let finishReason = "";
    await readSSE(res.body, (json) => {
      if (json && json.type === "error") throw new Error("Anthropic stream error: " + String(json.error && json.error.message || "unknown"));
      if (json && json.type === "content_block_delta" && json.delta && typeof json.delta.text === "string") onDelta(json.delta.text);
      if (json && json.type === "message_delta" && json.delta && json.delta.stop_reason) finishReason = String(json.delta.stop_reason);
      return json?.type === "message_stop";
    });
    return { finishReason };
  }

  // An explicit terminal event ends the response even if the HTTP stream stays open.
  async function readSSE(stream, onJson) {
    const reader = stream.getReader();
    const dec = new TextDecoder();
    let buf = "";
    const processLine = (raw) => {
      const line = String(raw || "").replace(/\r$/, "").trim();
      if (!line.startsWith("data:")) return;
      const payload = line.slice(5).trim();
      if (payload === "[DONE]") return true;
      if (!payload) return;
      let json; try { json = JSON.parse(payload); } catch (e) { return; }
      return onJson(json);
    };
    let eof = false;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) { eof = true; break; }
        buf += dec.decode(value, { stream: true });
        let idx;
        while ((idx = buf.indexOf("\n")) >= 0) {
          if (processLine(buf.slice(0, idx))) return;
          buf = buf.slice(idx + 1);
        }
      }
      buf += dec.decode();
      if (buf.trim()) processLine(buf);
    } finally {
      if (!eof) reader.cancel().catch(() => {});
      reader.releaseLock();
    }
  }

  // Which structured output a provider takes: a strict JSON schema, JSON mode, or none
  // (Anthropic has no response_format; the prompt asks for JSON instead).
  const JSON_SCHEMA_PROVIDERS = ["openai", "openrouter", "gemini", "lmstudio"];
  const JSON_OBJECT_PROVIDERS = ["deepseek", "groq", "cerebras", "xiaomi", "opencode-go", "ollama"];
  function responseFormatFor(provider, schema) {
    if (!schema) return null;
    if (JSON_SCHEMA_PROVIDERS.includes(provider)) return { type: "json_schema", json_schema: schema };
    if (JSON_OBJECT_PROVIDERS.includes(provider)) return { type: "json_object" };
    return null;
  }

  // ── Image generation (Posters) ──
  // Providers whose saved key can draw: OpenAI (gpt-image, DALL·E), Google (Gemini image
  // models and Imagen) and OpenRouter (its own image catalogue: FLUX, Seedream, Recraft…).
  const IMAGE_PROVIDERS = ["openai", "gemini", "openrouter"];
  const isOpenAiImageModel = (id) => /^(gpt-image|dall-e|chatgpt-image)/i.test(String(id));
  async function listImageModels(provider, opts) {
    opts = opts || {};
    const key = opts.key || "";
    const f = opts.fetch || fetch;
    if (provider === "openai") {
      const res = await f("https://api.openai.com/v1/models", { headers: { Authorization: "Bearer " + key } });
      if (!res.ok) throw new Error("OpenAI /models HTTP " + res.status);
      const d = await res.json();
      return (d.data || []).map((m) => m.id).filter(isOpenAiImageModel).sort();
    }
    if (provider === "gemini") {
      const res = await f("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000", { headers: { "x-goog-api-key": key } });
      if (!res.ok) throw new Error("Gemini /models HTTP " + res.status);
      const d = await res.json();
      return (d.models || []).filter((m) => {
        const name = String(m.name || "");
        const methods = m.supportedGenerationMethods || [];
        return (/imagen/i.test(name) && methods.includes("predict")) || (/image/i.test(name) && !/embedding/i.test(name) && methods.includes("generateContent"));
      }).map((m) => String(m.name).replace(/^models\//, "")).sort();
    }
    if (provider === "openrouter") {
      // The general /models list only carries chat models that can also return an image
      // (mostly Gemini). The image catalogue is a different, much larger list.
      const res = await f("https://openrouter.ai/api/v1/images/models", { headers: key ? { Authorization: "Bearer " + key } : {} });
      if (!res.ok) throw new Error("OpenRouter /images/models HTTP " + res.status);
      const d = await res.json();
      return (d.data || []).filter((m) => {
        const out = m.architecture && m.architecture.output_modalities;
        return !Array.isArray(out) || out.includes("image");
      }).map((m) => m.id).filter(Boolean).sort();
    }
    return [];
  }
  // ── Image generation prices ──
  // OpenRouter publishes the price of each image model (and endpoint) in a
  // second request, in unlike units: per image, per request, per megapixel or
  // per image token. A direct per-image price wins; otherwise the narrowest
  // unit OpenRouter gives is shown. OpenAI and Gemini expose no price in their
  // models API, so their models stay unpriced instead of printing a static
  // table that would age.
  const imagePricingCache = new Map();
  const IMAGE_PRICE_UNITS = ["image", "request", "megapixel", "token"];
  function pickImagePrice(lines) {
    const entries = (lines || []).filter((line) => line && line.billable === "output_image");
    for (const unit of IMAGE_PRICE_UNITS) {
      let best = null;
      for (const line of entries) {
        if (String(line.unit || "") !== unit) continue;
        const raw = Number(line.cost_usd);
        if (!Number.isFinite(raw) || raw < 0) continue;
        const amount = unit === "token" ? raw * PER_MILLION : raw;
        if (!best || amount < best.amount) best = { unit, amount, variant: line.variant || null };
      }
      if (best) return best;
    }
    return null;
  }
  async function imageModelPricing(provider, model, opts) {
    opts = opts || {};
    const cacheKey = provider + ":" + model;
    if (imagePricingCache.has(cacheKey)) return imagePricingCache.get(cacheKey);
    const f = opts.fetch || fetch;
    let price = null;
    if (provider === "openrouter" && model) {
      try {
        const path = String(model).split("/").map(encodeURIComponent).join("/");
        const headers = opts.key ? { Authorization: "Bearer " + opts.key } : {};
        const res = await f("https://openrouter.ai/api/v1/images/models/" + path + "/endpoints", { headers });
        if (res.ok) {
          const d = await res.json();
          price = pickImagePrice((d.endpoints || []).flatMap((endpoint) => (endpoint && endpoint.pricing) || []));
        }
      } catch (e) { price = null; }
    }
    imagePricingCache.set(cacheKey, price);
    return price;
  }
  function clearImagePricingCache() { imagePricingCache.clear(); }
  // OpenAI sizes for an aspect ratio ("3:4", "16:9"…): the closest of the three it draws.
  function openAiSize(model, aspect) {
    const [w, h] = String(aspect || "1:1").split(":").map(Number);
    const r = w && h ? w / h : 1;
    if (/^dall-e-3/i.test(model)) return r > 1.15 ? "1792x1024" : r < 0.87 ? "1024x1792" : "1024x1024";
    if (/^dall-e-2/i.test(model)) return "1024x1024";
    return r > 1.15 ? "1536x1024" : r < 0.87 ? "1024x1536" : "1024x1024";
  }
  // Gemini and Imagen accept these ratios; anything else maps to the nearest.
  function nearestAspect(aspect) {
    const allowed = ["1:1", "3:4", "4:3", "9:16", "16:9"];
    if (allowed.includes(aspect)) return aspect;
    const [w, h] = String(aspect || "1:1").split(":").map(Number);
    const r = w && h ? w / h : 1;
    return allowed.reduce((best, a) => { const [x, y] = a.split(":").map(Number); return Math.abs(x / y - r) < Math.abs(best.r - r) ? { a, r: x / y } : best; }, { a: "1:1", r: 1 }).a;
  }
  // One image from a prompt. Returns { mime, base64 }; throws with the provider's message.
  async function generateImage(ref, opts) {
    opts = opts || {};
    const provider = ref && ref.provider, model = ref && ref.model;
    const key = opts.key || "";
    const f = opts.fetch || fetch;
    const prompt = String(opts.prompt || "");
    const aspect = opts.aspect || "1:1";
    const fail = async (label, res) => { let detail = ""; try { const j = await res.json(); detail = (j.error && (j.error.message || j.error.code)) || ""; } catch (e) {} throw new Error(label + " HTTP " + res.status + (detail ? ": " + String(detail).slice(0, 240) : "")); };
    if (!IMAGE_PROVIDERS.includes(provider)) throw new Error("This provider cannot generate images.");
    if (provider === "openai") {
      const body = { model, prompt, n: 1, size: openAiSize(model, aspect) };
      if (/^dall-e/i.test(model)) body.response_format = "b64_json";
      const res = await f("https://api.openai.com/v1/images/generations", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + key }, body: JSON.stringify(body), signal: opts.signal });
      if (!res.ok) await fail("OpenAI images", res);
      const d = await res.json();
      const b64 = d.data && d.data[0] && d.data[0].b64_json;
      if (!b64) throw new Error("OpenAI returned no image.");
      return { mime: "image/png", base64: b64 };
    }
    if (provider === "gemini") {
      const base = "https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(model);
      const headers = { "Content-Type": "application/json", "x-goog-api-key": key };
      if (/imagen/i.test(model)) {
        const res = await f(base + ":predict", { method: "POST", headers, body: JSON.stringify({ instances: [{ prompt }], parameters: { sampleCount: 1, aspectRatio: nearestAspect(aspect) } }), signal: opts.signal });
        if (!res.ok) await fail("Imagen", res);
        const d = await res.json();
        const p = d.predictions && d.predictions[0];
        if (!p || !p.bytesBase64Encoded) throw new Error("Imagen returned no image (it may have been filtered).");
        return { mime: p.mimeType || "image/png", base64: p.bytesBase64Encoded };
      }
      const body = { contents: [{ role: "user", parts: [{ text: prompt }] }], generationConfig: { responseModalities: ["TEXT", "IMAGE"], imageConfig: { aspectRatio: nearestAspect(aspect) } } };
      const res = await f(base + ":generateContent", { method: "POST", headers, body: JSON.stringify(body), signal: opts.signal });
      if (!res.ok) await fail("Gemini", res);
      const d = await res.json();
      const parts = (d.candidates && d.candidates[0] && d.candidates[0].content && d.candidates[0].content.parts) || [];
      const img = parts.find((p) => p.inlineData && p.inlineData.data);
      if (!img) throw new Error("Gemini returned no image" + (d.candidates && d.candidates[0] && d.candidates[0].finishReason ? " (" + d.candidates[0].finishReason + ")" : "") + ".");
      return { mime: img.inlineData.mimeType || "image/png", base64: img.inlineData.data };
    }
    // OpenRouter: its images endpoint draws with every model of its image catalogue;
    // the chat endpoint only returns images for a few multimodal models.
    const ratio = /^\d+(?:\.\d+)?:\d+(?:\.\d+)?$/.test(String(aspect || "")) ? String(aspect) : "1:1";
    const body = { model, prompt, n: 1, aspect_ratio: ratio };
    const res = await f("https://openrouter.ai/api/v1/images", {
      method: "POST", signal: opts.signal,
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + key, "HTTP-Referer": "https://github.com/jorgepb96/nodus-for-zotero", "X-Title": "Nodus for Zotero" },
      body: JSON.stringify(body),
    });
    if (!res.ok) await fail("OpenRouter", res);
    const d = await res.json();
    const item = d.data && d.data[0];
    if (!item || !item.b64_json) throw new Error("OpenRouter returned no image.");
    // OpenRouter reports what the generation actually cost, when it knows it.
    const out = { mime: item.media_type || "image/png", base64: item.b64_json };
    const cost = d.usage ? Number(d.usage.cost) : NaN;
    if (Number.isFinite(cost) && cost >= 0) out.costUsd = cost;
    return out;
  }

  window.NodusProviders = {
    IMAGE_PROVIDERS, listImageModels, imageModelPricing, clearImagePricingCache, generateImage, openAiSize, nearestAspect, responseFormatFor, mandatoryReasoning,
    PROVIDERS, byId, chatBase, localServerBase, listModels, listModelCatalog, chatStream, embed,
    buildAnthropicBody, withOpenAiImages, withAnthropicImages, imageParts,
    clampMaxTokens, DEFAULT_MAX_TOKENS, reasoningBody, REASONING_LEVELS, isProbablyTruncated, outputBudget,
  };
})();
