/* Localized dialogs for definitions, values, filters and reviewed AI suggestions. */
import { TYPES, COLORS, CHOICE_TYPES, PropertyError, choicesFor, emptyValue, normalizeValue,
  normalizeFilter, operatorsFor, readSuggestion, sameValue } from "./custom-properties-model.sys.mjs";

const HTML = "http://www.w3.org/1999/xhtml";
const TYPE_ICON = { text: "Aa", number: "#", date: "▦", checkbox: "✓", rating: "☆", url: "↗", select: "◉", multi: "▤" };

export function createPropertyUI(Zotero, model, ai) {
  const { tr } = model;
  const dialogs = new Map();
  function make(doc, tag, className, text) {
    const node = doc.createElementNS(HTML, tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }
  function button(doc, key, handler, className, text) {
    const b = make(doc, "button", className, text ?? tr(key));
    b.type = "button";
    if (text != null) { b.title = tr(key); b.setAttribute("aria-label", b.title); }
    b.addEventListener("click", handler);
    return b;
  }
  function dropdown(doc, entries, value) {
    const select = make(doc, "select");
    for (const [key, title] of entries) {
      const option = make(doc, "option", "", title);
      option.value = key;
      select.append(option);
    }
    select.value = value;
    return select;
  }
  function label(doc, text, control) {
    const el = make(doc, "label", "nd-cp-label");
    el.append(make(doc, "span", "", text), control);
    return el;
  }

  function dialog(win, title, compact = false) {
    const doc = win.document;
    const previous = dialogs.get(win);
    const focus = previous?.focus || doc.activeElement;
    previous?.modal.close();
    const modal = make(doc, "dialog", compact ? "nd-cp-dialog nd-cp-compact" : "nd-cp-dialog");
    modal.lang = model.language;
    modal.setAttribute("aria-label", title);
    const form = make(doc, "form", "nd-cp-form");
    form.noValidate = true;
    const head = make(doc, "header", "nd-cp-head");
    head.append(make(doc, "h2", "", title), button(doc, "close", () => modal.close(), "nd-cp-icon-button", "×"));
    const body = make(doc, "div", "nd-cp-body");
    const error = make(doc, "p", "nd-cp-error");
    error.setAttribute("role", "alert");
    error.hidden = true;
    const footer = make(doc, "footer", "nd-cp-footer");
    form.append(head, body, error, footer);
    modal.append(form);
    const state = { modal, focus, abort: null };
    dialogs.set(win, state);
    modal.addEventListener("close", () => {
      state.abort?.abort();
      modal.remove();
      if (dialogs.get(win) !== state) return;
      dialogs.delete(win);
      focus?.focus();
    }, { once: true });
    const report = (failure, fallback = "error") => {
      if (!(failure instanceof PropertyError)) Zotero.logError(failure);
      error.textContent = tr(failure instanceof PropertyError ? failure.key : fallback);
      error.hidden = false;
    };
    const submit = (key, action, fallback) => {
      const save = make(doc, "button", "nd-cp-primary", tr(key));
      save.type = "submit";
      footer.append(save);
      form.onsubmit = async event => {
        event.preventDefault();
        if (save.disabled) return;
        error.hidden = true;
        save.disabled = true;
        try { await action(); }
        catch (failure) { if (modal.open) report(failure, fallback); }
        finally { save.disabled = false; }
      };
      return save;
    };
    doc.documentElement.append(modal);
    modal.showModal();
    return { doc, modal, body, footer, state, report, submit };
  }

  function confirm(win, title, text, key, accept, cancel) {
    const view = dialog(win, title, true);
    const { doc, modal, body, footer, submit } = view;
    body.append(make(doc, "p", "", text));
    footer.append(button(doc, "cancel", () => { if (cancel) cancel(); else modal.close(); }));
    submit(key, async () => { await accept(); if (modal.open) modal.close(); });
  }

  function manager(ctx, selection = "*") {
    const { win, rows } = ctx;
    const { doc, modal, body, footer, report } = dialog(win, tr("title"));
    const scope = model.selectedScope(rows);
    const filter = dropdown(doc, [["*", tr("allScopes")], ["", tr("global")],
      ...(scope ? [[scope, tr("thisCollection")]] : [])], selection);
    const selectScope = make(doc, "div", "nd-cp-toolbar");
    selectScope.append(label(doc, tr("scope"), filter));
    const list = make(doc, "ol", "nd-cp-field-list");
    const selected = () => filter.value === "*" ? model.definitions : model.definitions.filter(field => field.scope === filter.value);
    const render = () => {
      list.replaceChildren();
      const fields = selected();
      if (!fields.length) list.append(make(doc, "li", "nd-cp-muted", tr("noFields")));
      for (const [index, field] of fields.entries()) {
        const row = make(doc, "li", "nd-cp-field");
        row.dataset.field = field.id;
        const icon = make(doc, "span", "nd-cp-type-icon", TYPE_ICON[field.type]);
        icon.setAttribute("aria-hidden", "true");
        const edit = button(doc, "edit", () => define(ctx, field, filter.value), "nd-cp-edit-field");
        edit.textContent = field.name;
        edit.title = tr("edit");
        const description = make(doc, "div", "nd-cp-field-copy");
        const subtitle = [tr(field.type), model.scopeLabel(field.scope), tr(ctx.columnVisible(field.id) ? "shown" : "hidden")].join(" · ");
        description.append(edit, make(doc, "small", "", subtitle));
        row.append(icon, description);
        const reorder = (offset, key, symbol) => {
          const target = fields[index + offset];
          const move = button(doc, key, async () => {
            try {
              await model.moveField(field.id, target.id);
              render();
              list.querySelector('[data-field="' + field.id + '"] .nd-cp-edit-field')?.focus();
            } catch (error) { report(error); }
          }, "nd-cp-icon-button", symbol);
          move.disabled = !target;
          row.append(move);
        };
        reorder(-1, "up", "↑");
        reorder(1, "down", "↓");
        list.append(row);
      }
    };
    filter.onchange = render;
    render();
    body.append(selectScope, list);
    footer.append(button(doc, "filters", () => filters(ctx)), button(doc, "new", () => {
      define(ctx, null, filter.value);
    }, "nd-cp-primary"));
    modal.addEventListener("close", () => { filter.onchange = null; }, { once: true });
  }

  function define(ctx, original, scopeFilter, savedDraft) {
    const { win, rows } = ctx;
    const draft = savedDraft || (original ? structuredClone(original) : {
      id: model.id(), name: "", type: "text", scope: scopeFilter === "*" ? model.selectedScope(rows) : scopeFilter,
      visible: true, options: [], prompt: "",
    });
    const { doc, modal, body, footer, submit } = dialog(win, tr(original ? "edit" : "new"));
    const name = make(doc, "input");
    Object.assign(name, { type: "text", value: draft.name, maxLength: 100 });
    const type = dropdown(doc, TYPES.map(kind => [kind, tr(kind)]), draft.type);
    const scopes = model.scopeChoices().map(scope => [scope.value, scope.label]);
    if (draft.scope && !scopes.some(scope => scope[0] === draft.scope)) scopes.push([draft.scope, tr("missingScope")]);
    const scope = dropdown(doc, [["", tr("global")], ...scopes], draft.scope || "");
    const visible = make(doc, "input");
    visible.type = "checkbox";
    visible.checked = savedDraft ? draft.visible : original ? ctx.columnVisible(original.id) : true;
    const visibility = make(doc, "label", "nd-cp-checkbox-label");
    visibility.append(visible, tr("visible"));
    const layout = make(doc, "div", "nd-cp-fields");
    layout.append(label(doc, tr("name"), name), label(doc, tr("type"), type), label(doc, tr("scope"), scope), visibility);
    const options = make(doc, "fieldset", "nd-cp-options");
    const optionsList = make(doc, "div", "nd-cp-option-list");
    options.append(make(doc, "legend", "", tr("options")), optionsList);
    const renderOptions = () => {
      options.hidden = !CHOICE_TYPES.includes(type.value);
      optionsList.replaceChildren();
      for (const option of draft.options) {
        const row = make(doc, "div", "nd-cp-option");
        const input = make(doc, "input");
        Object.assign(input, { type: "text", value: option.label, placeholder: tr("optionName"), maxLength: 80 });
        input.setAttribute("aria-label", tr("optionName"));
        input.oninput = () => { option.label = input.value; };
        const color = dropdown(doc, COLORS.map(key => [key, tr(key)]), option.color);
        color.setAttribute("aria-label", tr("color"));
        const colorControl = make(doc, "div", "nd-cp-option-color");
        const sample = make(doc, "span", "nd-cp-color-sample");
        sample.setAttribute("aria-hidden", "true");
        colorControl.dataset.color = option.color;
        colorControl.append(sample, color);
        color.onchange = () => { option.color = color.value; colorControl.dataset.color = color.value; };
        row.append(input, colorControl, button(doc, "removeOption", () => {
          draft.options = draft.options.filter(candidate => candidate !== option);
          renderOptions();
        }, "nd-cp-icon-button", "×"));
        optionsList.append(row);
      }
    };
    options.append(button(doc, "addOption", () => {
      draft.options.push({ id: model.id(), label: "", color: COLORS[draft.options.length % COLORS.length] });
      renderOptions();
      optionsList.lastChild.querySelector("input").focus();
    }));
    type.onchange = renderOptions;
    renderOptions();
    const prompt = make(doc, "textarea");
    Object.assign(prompt, { value: draft.prompt, rows: 2, maxLength: 2000, placeholder: tr("aiDefault") });
    body.append(layout, options, label(doc, tr("savedPrompt"), prompt));
    const goBack = () => manager(ctx, scopeFilter);
    if (original) footer.append(button(doc, "deleteField", () => {
      const count = model.count(original);
      confirm(win, tr("deleteField"), tr("deleteConfirm", { name: original.name, n: count }), "delete",
        async () => { await model.deleteField(original, count); goBack(); }, () => define(ctx, original, scopeFilter, readForm()));
    }, "nd-cp-danger"));
    footer.append(button(doc, "cancel", goBack));
    const readForm = () => ({
      ...draft, name: name.value, type: type.value, scope: scope.value, visible: visible.checked, prompt: prompt.value,
    });
    submit("save", async () => {
      const next = readForm();
      const count = model.removalCount(next);
      if (count) {
        confirm(win, tr("edit"), tr("changeConfirm", { n: count }), "save",
          async () => { await model.saveField(next, original, count); goBack(); }, () => define(ctx, original, scopeFilter, next));
        return;
      }
      await model.saveField(next, original, 0);
      if (modal.open) goBack();
    });
    name.focus();
  }

  function formatValue(field, value) {
    if (emptyValue(value)) return tr("blank");
    if (field.type === "checkbox") return tr(value ? "checked" : "unchecked");
    if (field.type === "rating") return tr("stars", { n: value });
    if (field.type === "number") return new Intl.NumberFormat(model.language, { maximumSignificantDigits: 17 }).format(value);
    if (field.type === "date") return new Intl.DateTimeFormat(model.language, { dateStyle: "medium", timeZone: "UTC" })
      .format(new Date(value + "T12:00:00Z"));
    if (CHOICE_TYPES.includes(field.type)) return choicesFor(field, value).map(option => option.label).join(", ");
    return String(value);
  }

  function valueControl(doc, field, initial, changed, { filter = false, hint = "" } = {}) {
    let control, read;
    if (field.type === "select" || field.type === "checkbox") {
      const choices = field.type === "select" ? field.options.map(option => [option.id, option.label])
        : [["true", tr("checked")], ["false", tr("unchecked")]];
      control = dropdown(doc, [["", hint || tr("blank")], ...choices], initial == null ? "" : String(initial));
      read = () => !control.value ? null : field.type === "checkbox" ? control.value === "true" : control.value;
      control.onchange = () => changed(read());
    } else if (field.type === "multi") {
      control = make(doc, "div", "nd-cp-multichoice");
      const toggles = [];
      for (const option of field.options) {
        const input = make(doc, "input");
        input.type = "checkbox";
        input.value = option.id;
        input.checked = !!initial?.includes(option.id);
        const tag = make(doc, "label", "nd-cp-tag");
        tag.dataset.color = option.color;
        tag.append(input, option.label);
        control.append(tag);
        toggles.push(input);
        input.onchange = () => changed(read());
      }
      read = () => toggles.filter(input => input.checked).map(input => input.value);
    } else if (field.type === "rating" && !filter) {
      let rating = initial;
      control = make(doc, "div", "nd-cp-stars");
      const stars = Array.from({ length: 5 }, (_, index) => {
        const n = index + 1;
        const star = button(doc, "stars", () => {
          rating = n;
          paint();
          changed(read());
        }, "nd-cp-icon-button", "☆");
        star.title = tr("stars", { n });
        star.setAttribute("aria-label", star.title);
        control.append(star);
        return star;
      });
      const paint = () => stars.forEach((star, index) => {
        star.textContent = index < (rating || 0) ? "★" : "☆";
        star.setAttribute("aria-pressed", String(rating === index + 1));
      });
      paint();
      read = () => rating;
    } else {
      const text = field.type === "text" && !filter;
      control = make(doc, text ? "textarea" : "input");
      if (text) { control.rows = 2; control.maxLength = 10000; }
      else control.type = field.type === "number" || field.type === "rating" ? "number" : "text";
      if (field.type === "number") control.step = "any";
      if (field.type === "rating") Object.assign(control, { min: "1", max: "5", step: "1" });
      if (field.type === "url") control.inputMode = "url";
      control.value = initial == null ? "" : initial;
      control.placeholder = hint || (field.type === "date" ? tr("dateFormat") : "");
      read = () => control.validity.badInput ? NaN : control.value;
      // Keep invalid drafts editable. Validate them when the user applies changes.
      control.oninput = () => changed(undefined);
    }
    control.setAttribute("aria-label", field.name);
    return { control, read };
  }

  function values(win, fields, items) {
    fields = fields.filter(field => items.every(item => model.validFor(field, item)));
    const single = fields.length === 1 && items.length === 1;
    const { doc, modal, body, footer, submit } = dialog(win, single
      ? tr("editOne", { name: fields[0].name }) : tr("title"), single);
    if (!fields.length) body.append(make(doc, "p", "nd-cp-muted", tr("noneHere")));
    if (items.length > 1) body.append(make(doc, "p", "nd-cp-muted", tr("bulk", { n: items.length })));
    const drafts = [];
    for (const field of fields) {
      const row = make(doc, "fieldset", "nd-cp-value-row");
      row.append(make(doc, "legend", "", field.name));
      const first = model.valueFor(field, items[0]);
      const mixed = items.some(item => !sameValue(first, model.valueFor(field, item)));
      const entry = { field, mode: "keep" };
      const host = make(doc, "div", "nd-cp-value-control");
      const status = make(doc, "small", "nd-cp-muted");
      const refresh = (cleared = false) => {
        const editor = valueControl(doc, field, cleared || mixed ? null : first, () => {
          entry.mode = "edit";
          status.textContent = "";
        }, { hint: !cleared && mixed ? tr("mixed") : "" });
        entry.read = editor.read;
        host.replaceChildren(editor.control);
        status.textContent = cleared ? tr("blank") : mixed ? tr("mixed") : "";
      };
      refresh();
      const actions = make(doc, "div", "nd-cp-actions");
      actions.append(button(doc, "clear", () => { entry.mode = "clear"; refresh(true); }),
        button(doc, "keep", () => { entry.mode = "keep"; refresh(); }));
      if (field.type === "url" && !mixed && first) actions.append(button(doc, "openURL", () => Zotero.launchURL(first)));
      row.append(host, status, actions);
      body.append(row);
      drafts.push(entry);
    }
    footer.append(button(doc, "cancel", () => modal.close()));
    if (fields.length) submit("apply", async () => {
      const updates = drafts.filter(entry => entry.mode !== "keep").map(entry => ({
        field: entry.field, value: entry.mode === "clear" ? null : entry.read(),
      }));
      await model.setValues(items, updates);
      modal.close();
    });
    if (single) body.querySelector("textarea, input, select, .nd-cp-stars button")?.focus();
  }

  function filters(ctx) {
    const { win, rows } = ctx;
    const { doc, modal, body, footer, submit } = dialog(win, tr("filters"));
    const fields = model.fieldsFor(rows);
    const saved = model.filtersFor(rows);
    const clauses = saved.map(clause => ({ ...clause }));
    const list = make(doc, "div", "nd-cp-filters");
    const map = new Map(fields.map(field => [field.id, field]));
    const add = button(doc, "addFilter", () => {
      const field = fields[0];
      if (!field) return;
      clauses.push({ field: field.id, operator: "set", value: null });
      render();
      list.lastChild.querySelector("select").focus();
    });
    add.disabled = !fields.length;
    const render = () => {
      list.replaceChildren();
      for (const clause of clauses) {
        const row = make(doc, "div", "nd-cp-filter");
        const field = map.get(clause.field);
        const property = dropdown(doc, fields.map(field => [field.id, field.name]), clause.field);
        const operator = dropdown(doc, operatorsFor(field.type).map(op => [op, tr(op)]), clause.operator);
        property.onchange = () => {
          Object.assign(clause, { field: property.value, operator: "set", value: null, read: null });
          render();
        };
        operator.onchange = () => {
          Object.assign(clause, { operator: operator.value, value: null, read: null });
          render();
        };
        row.append(label(doc, tr("property"), property), label(doc, tr("operator"), operator),
          button(doc, "removeFilter", () => { clauses.splice(clauses.indexOf(clause), 1); render(); }, "nd-cp-icon-button", "×"));
        if (!["set", "empty"].includes(clause.operator)) {
          const input = valueControl(doc, clause.operator === "hasOption" ? { ...field, type: "select" } : field,
            clause.read ? clause.read() : clause.value, () => {}, { filter: true });
          clause.read = input.read;
          row.append(label(doc, tr("value"), input.control));
        }
        list.append(row);
      }
    };
    body.append(make(doc, "p", "nd-cp-muted", tr(fields.length ? "filterHint" : "noneHere")), list, add);
    render();
    footer.append(button(doc, "manage", () => manager(ctx)));
    if (saved.length) footer.append(button(doc, "clearFilters", () => { clauses.length = 0; render(); }));
    if (fields.length) submit("apply", async () => {
      const draft = clauses.map(clause => normalizeFilter(map.get(clause.field), clause.operator, clause.read ? clause.read() : clause.value));
      await model.setFilters(rows, draft);
      modal.close();
    });
  }

  function suggest(win, fields, item) {
    const { doc, modal, body, footer, state, submit } = dialog(win, tr("aiTitle"));
    const available = ai.describe();
    if (!available || !fields.length) {
      body.append(make(doc, "p", "nd-cp-muted", tr(!available ? "aiNoModel" : "noneHere")));
      return;
    }
    const field = dropdown(doc, fields.map(field => [field.id, field.name]), fields[0].id);
    const source = dropdown(doc, [["metadata", tr("metadata")], ["content", tr("content")]], "metadata");
    const prompt = make(doc, "textarea");
    prompt.rows = 3;
    prompt.maxLength = 2000;
    const changePrompt = () => { prompt.value = fields.find(entry => entry.id === field.value)?.prompt || tr("aiDefault"); };
    field.onchange = changePrompt;
    changePrompt();
    const loading = make(doc, "p", "nd-cp-muted", tr("aiWorking"));
    loading.setAttribute("role", "status");
    loading.hidden = true;
    body.append(make(doc, "p", "nd-cp-muted", tr("aiDisclosure", { model: available.model.model })),
      label(doc, tr("property"), field), label(doc, tr("aiSource"), source),
      label(doc, tr("aiPrompt"), prompt), loading);
    footer.append(button(doc, "cancel", () => modal.close()));
    submit("aiSend", async () => {
      const definition = fields.find(entry => entry.id === field.value);
      loading.hidden = false;
      field.disabled = source.disabled = prompt.disabled = true;
      state.abort = new win.AbortController();
      try {
        const raw = await ai.complete(available, item, definition, source.value, prompt.value, state.abort.signal);
        if (!modal.open) return;
        let proposed;
        try { proposed = readSuggestion(definition, raw); } catch (_error) { throw new PropertyError("aiInvalid"); }
        const preview = dialog(win, tr("aiPreview"), true);
        const input = valueControl(preview.doc, definition, proposed, () => {});
        preview.body.append(make(preview.doc, "strong", "", item.getDisplayTitle()), label(preview.doc, definition.name, input.control));
        preview.footer.append(button(preview.doc, "cancel", () => preview.modal.close()));
        preview.submit("aiUse", async () => {
          await model.setValues([item], [{ field: definition, value: input.read() }]);
          preview.modal.close();
        });
      } finally {
        loading.hidden = true;
        field.disabled = source.disabled = prompt.disabled = false;
        state.abort = null;
      }
    }, "aiError");
  }

  return { manager, filters, values, suggest, formatValue, close(win) { dialogs.get(win)?.modal.close(); } };
}
