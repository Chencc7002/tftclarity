const key = text => String(text ?? "").normalize("NFKC").toLowerCase().replace(/[\s·•_-]/gu, "");
const MAX_ROWS = 80;

function searchTerms(entry, kind) {
  const cost = kind === "champion" ? Number(entry.cost) : 0;
  return [entry.name, entry.zhName, entry.enName, entry.apiName, ...(entry.searchAliases ?? []), ...(entry.aliases ?? []),
    ...(entry.traitNamesZh ?? []), ...(entry.traitNamesEn ?? []), ...(entry.traitNames ?? []),
    cost && String(cost), cost && cost + "费", cost && "一二三四五六七八九"[cost - 1] + "费", cost && cost + "cost"
  ].filter(Boolean).map(key);
}

// Combobox helper shared by every quick-query text field.
// kind: "champion" | "item" | "trait" | "category" (i18n keys are `${kind}List|Loading|NoMatch|Unavailable`).
// Champions and items store the picked canonical id on the input dataset; traits and
// categories keep the displayed name as the value. Free text is always still accepted.
export function attachEntityPicker(input, { kind = "champion", season, load, name, t, idAttr = null }) {
  const listeners = new AbortController();
  const listen = (el, event, fn, options = {}) => el.addEventListener(event, fn, { ...options, signal: listeners.signal });
  const label = input.closest("label");
  const uid = `quick-${kind}-${input.dataset.quickField ?? "field"}`;
  input.id = `${uid}-input`;
  label.htmlFor = input.id;
  const field = document.createElement("div");
  field.className = "quick-champion-field";
  label.replaceWith(field);
  field.append(label);
  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.className = "quick-champion-toggle";
  toggle.tabIndex = -1;
  toggle.setAttribute("aria-label", t(`${kind}List`));
  field.append(toggle);
  const list = document.createElement("div");
  list.id = `${uid}-list`;
  list.className = "quick-champion-list";
  list.setAttribute("role", "listbox");
  list.setAttribute("aria-label", t(`${kind}List`));
  list.hidden = true;
  document.body.append(list);
  input.setAttribute("role", "combobox");
  input.setAttribute("aria-autocomplete", "list");
  for (const el of [input, toggle]) {
    el.setAttribute("aria-controls", list.id);
    el.setAttribute("aria-expanded", "false");
  }
  let entries = [], matches = [], index = -1, version = 0, status = "", overflow = 0;
  const expanded = value => {
    list.hidden = !value;
    for (const el of [toggle, input]) el.setAttribute("aria-expanded", String(value));
  };
  const clearId = () => { if (idAttr) delete input.dataset[idAttr]; };
  function close() {
    version++;
    expanded(false);
    input.removeAttribute("aria-activedescendant");
    index = -1;
  }
  function position() {
    if (list.hidden) return;
    const box = input.getBoundingClientRect(), viewport = window.visualViewport;
    const top = viewport?.offsetTop ?? 0, bottom = top + (viewport?.height ?? innerHeight);
    const below = bottom - box.bottom - 8, above = box.top - top - 8;
    const up = below < 190 && above > below;
    list.style.width = box.width + "px";
    list.style.left = box.left + "px";
    list.style.maxHeight = Math.min(288, Math.max(40, up ? above : below)) + "px";
    list.style.top = (up ? box.top - list.offsetHeight - 4 : box.bottom + 4) + "px";
  }
  function render() {
    const query = idAttr && input.dataset[idAttr] ? "" : key(input.value);
    const cost = kind === "champion" ? /^([1-9])(?:费|cost)?$/u.exec(query) : null;
    const all = entries.filter(({ entry, terms }) => cost ? Number(entry.cost) === Number(cost[1]) : terms.some(term => term.includes(query)));
    overflow = Math.max(0, all.length - MAX_ROWS);
    matches = all.slice(0, MAX_ROWS);
    index = -1;
    input.removeAttribute("aria-activedescendant");
    list.replaceChildren();
    list.scrollTop = 0;
    if (!matches.length) {
      const message = document.createElement("div");
      message.className = "quick-champion-message";
      message.setAttribute("role", "status");
      message.textContent = t(status || `${kind}NoMatch`);
      list.append(message);
    }
    const fragment = document.createDocumentFragment();
    matches.forEach(({ entry }, i) => {
      const row = document.createElement("div");
      row.id = list.id + "-" + i;
      row.dataset.index = String(i);
      row.setAttribute("role", "option");
      row.setAttribute("aria-selected", "false");
      const portrait = document.createElement("span");
      portrait.className = "quick-champion-portrait";
      portrait.setAttribute("aria-hidden", "true");
      if (entry.iconUrl) {
        const img = document.createElement("img");
        img.loading = "lazy"; img.alt = ""; img.src = entry.iconUrl;
        img.onerror = () => {
          if (entry.fallbackIconUrl && img.src !== entry.fallbackIconUrl) img.src = entry.fallbackIconUrl;
          else img.remove();
        };
        portrait.append(img);
      }
      const title = document.createElement("strong");
      title.textContent = name(entry);
      if (!entry.iconUrl && kind === "category") row.classList.add("is-text-only");
      row.append(portrait, title);
      fragment.append(row);
    });
    list.append(fragment);
    if (overflow) {
      const more = document.createElement("div");
      more.className = "quick-champion-message";
      more.setAttribute("role", "status");
      more.textContent = t("pickerMoreHint", { count: overflow });
      list.append(more);
    }
    position();
  }
  async function open() {
    if (!list.hidden) return;
    const request = ++version, scope = season?.() ?? "static";
    entries = []; status = `${kind}Loading`; expanded(true); render();
    let items;
    try { items = scope ? await load(scope) : []; } catch { items = []; }
    if (request !== version || !input.isConnected || (season?.() ?? "static") !== scope) return;
    entries = items.map(entry => ({ entry, terms: searchTerms(entry, kind) }));
    status = items.length ? "" : `${kind}Unavailable`;
    render();
  }
  function pick(i) {
    const entry = matches[i]?.entry;
    if (!entry) return;
    input.value = name(entry);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    if (idAttr) input.dataset[idAttr] = entry.queryApiName || entry.apiName;
    input.focus({ preventScroll: true });
    close();
  }
  listen(input, "focus", open);
  listen(input, "click", open);
  listen(input, "input", () => {
    clearId();
    if (list.hidden) void open(); else render();
  });
  listen(toggle, "mousedown", e => e.preventDefault());
  listen(toggle, "click", () => {
    if (!list.hidden) return close();
    input.focus(); void open();
  });
  listen(list, "mousedown", e => e.preventDefault());
  listen(list, "click", e => {
    const row = e.target.closest("[data-index]");
    if (row) pick(Number(row.dataset.index));
  });
  listen(input, "keydown", e => {
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === "Escape" && !list.hidden) { e.preventDefault(); e.stopPropagation(); close(); return; }
    if (e.key === "Enter" && !list.hidden && index >= 0) { e.preventDefault(); pick(index); return; }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    if (list.hidden) { void open(); return; }
    if (!matches.length) return;
    list.children[index]?.setAttribute("aria-selected", "false");
    index = e.key === "ArrowDown" ? Math.min(matches.length - 1, index + 1) : index < 0 ? matches.length - 1 : Math.max(0, index - 1);
    const row = list.children[index];
    row.setAttribute("aria-selected", "true");
    input.setAttribute("aria-activedescendant", row.id);
    row.scrollIntoView({ block: "nearest" });
  });
  listen(document, "pointerdown", e => { if (!field.contains(e.target) && !list.contains(e.target)) close(); });
  listen(document, "focusin", e => { if (!field.contains(e.target) && !list.contains(e.target)) close(); });
  listen(window, "scroll", e => { if (!list.contains(e.target instanceof Node ? e.target : null)) position(); }, { capture: true, passive: true });
  listen(window, "resize", position);
  if (window.visualViewport) {
    listen(window.visualViewport, "resize", position);
    listen(window.visualViewport, "scroll", position);
  }
  return () => { close(); listeners.abort(); list.remove(); };
}

export function attachChampionPicker(input, options) {
  return attachEntityPicker(input, { ...options, kind: "champion", idAttr: "championId" });
}
