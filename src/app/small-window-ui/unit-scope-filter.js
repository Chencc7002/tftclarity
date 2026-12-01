const MAX_UNITS_PER_LIST = 3;
const PICKER_VISIBLE_LIMIT = 18;

function normalizedQuery(value) {
  return String(value ?? "").normalize("NFKC").trim().toLowerCase();
}

function unitMatchesQuery(unit, query) {
  if (!query) return true;
  const haystacks = [
    unit.name,
    unit.zhName,
    unit.enName,
    unit.apiName,
    unit.searchText,
    ...(Array.isArray(unit.searchAliases) ? unit.searchAliases : []),
    ...(Array.isArray(unit.aliases) ? unit.aliases : []),
    ...(Array.isArray(unit.traitNames) ? unit.traitNames : [])
  ];
  return haystacks.some((value) => normalizedQuery(value).includes(query));
}

export function mountUnitScopeFilter({
  root,
  includeUnits = [],
  excludeUnits = [],
  includeUnitNames = [],
  excludeUnitNames = [],
  presetExcludeUnit = null,
  forbiddenUnitApiName = null,
  loadUnits,
  onChange,
  t,
  escapeHtml: escape,
  assetThumb,
  localizedName,
  initialOpen = false
}) {
  if (!root) return;
  let pickerOpen = Boolean(initialOpen);
  let searchQuery = "";
  let pending = false;
  let units = null;
  let loadingUnits = false;
  let loadError = false;
  let unitMap = new Map();

  const currentInclude = [...new Set((includeUnits ?? []).filter(Boolean))];
  const currentExclude = [...new Set((excludeUnits ?? []).filter(Boolean))];

  const fallbackNameByApi = new Map();
  currentInclude.forEach((apiName, idx) => {
    if (includeUnitNames?.[idx]) fallbackNameByApi.set(apiName, includeUnitNames[idx]);
  });
  currentExclude.forEach((apiName, idx) => {
    if (excludeUnitNames?.[idx]) fallbackNameByApi.set(apiName, excludeUnitNames[idx]);
  });
  if (presetExcludeUnit?.apiName) {
    fallbackNameByApi.set(
      presetExcludeUnit.apiName,
      localizedName(presetExcludeUnit, presetExcludeUnit.name ?? presetExcludeUnit.apiName)
    );
  }

  function resolveUnitDisplay(apiName) {
    const found = unitMap.get(apiName);
    if (found) {
      return {
        apiName,
        label: localizedName(found, found.name ?? apiName),
        iconUrl: found.iconUrl ?? null,
        fallbackIconUrl: found.fallbackIconUrl ?? null
      };
    }
    if (presetExcludeUnit?.apiName === apiName) {
      return {
        apiName,
        label: localizedName(presetExcludeUnit, presetExcludeUnit.name ?? apiName),
        iconUrl: presetExcludeUnit.iconUrl ?? null,
        fallbackIconUrl: presetExcludeUnit.fallbackIconUrl ?? null
      };
    }
    return {
      apiName,
      label: fallbackNameByApi.get(apiName) ?? apiName,
      iconUrl: null,
      fallbackIconUrl: null
    };
  }

  async function ensureUnitsLoaded() {
    if (units !== null || loadingUnits || typeof loadUnits !== "function") return;
    loadingUnits = true;
    loadError = false;
    render();
    try {
      const loaded = await loadUnits();
      const list = Array.isArray(loaded) ? loaded : [];
      units = list.filter((unit) => unit?.apiName && unit.apiName !== forbiddenUnitApiName);
      unitMap = new Map(list.map((unit) => [unit.apiName, unit]));
    } catch {
      loadError = true;
    } finally {
      loadingUnits = false;
      if (root.isConnected) {
        const activeSearch = root.querySelector("[data-unit-scope-search]");
        // Keep the focused search field (and any IME composition) intact while the catalog arrives.
        if (activeSearch && activeSearch === root.ownerDocument?.activeElement) refreshPickerResults();
        else render();
      }
    }
  }

  // Hydrate unit list immediately whenever the picker starts open or active chips need icons.
  if (pickerOpen || currentInclude.length || currentExclude.length) {
    ensureUnitsLoaded();
  }

  async function applyChange(nextInclude, nextExclude) {
    if (pending || typeof onChange !== "function") return;
    pending = true;
    render();
    try {
      await onChange({
        includeUnits: [...new Set(nextInclude)].slice(0, MAX_UNITS_PER_LIST),
        excludeUnits: [...new Set(nextExclude)].slice(0, MAX_UNITS_PER_LIST)
      }, { pickerOpen });
    } catch {
      pending = false;
      if (root.isConnected) render();
    }
  }

  function renderChip(apiName, mode) {
    const info = resolveUnitDisplay(apiName);
    const prefix = t(mode === "include" ? "unitScopeIncludeTag" : "unitScopeExcludeTag");
    const removeLabel = t("unitScopeRemoveChip", { name: info.label });
    return `<span class="unit-scope-chip is-${mode}" data-unit-scope-chip="${mode}:${escape(apiName)}">
      ${info.iconUrl ? assetThumb(info.iconUrl, info.label, "unit-scope-chip-icon", info.fallbackIconUrl) : ""}
      <span class="unit-scope-chip-tag">${escape(prefix)}</span>
      <span class="unit-scope-chip-name">${escape(info.label)}</span>
      <button type="button" class="unit-scope-chip-remove" data-unit-scope-remove="${mode}:${escape(apiName)}" aria-label="${escape(removeLabel)}"${pending ? " disabled" : ""}>×</button>
    </span>`;
  }

  function renderPresetControl() {
    if (!presetExcludeUnit?.apiName) return "";
    const excluded = currentExclude.includes(presetExcludeUnit.apiName);
    const unitLabel = localizedName(presetExcludeUnit, presetExcludeUnit.name ?? presetExcludeUnit.apiName);
    const buttonText = pending
      ? t("emblemExcludeLoading")
      : t(excluded ? "emblemExcludingUnit" : "emblemExcludeUnit", { name: unitLabel });
    return `<div class="unit-scope-preset${excluded ? " is-active" : ""}" data-emblem-unit-filter="${escape(presetExcludeUnit.apiName)}">
      <div class="emblem-unit-filter-copy">
        ${assetThumb(presetExcludeUnit.iconUrl, unitLabel, "emblem-unit-filter-icon", presetExcludeUnit.fallbackIconUrl)}
        <p>${escape(t("emblemSmeechNotice"))}</p>
      </div>
      <button type="button" class="emblem-unit-filter-toggle" data-emblem-exclude-unit="${escape(presetExcludeUnit.apiName)}" aria-pressed="${excluded ? "true" : "false"}"${pending ? " disabled" : ""}>${escape(buttonText)}</button>
    </div>`;
  }

  function renderPickerResults() {
    const query = normalizedQuery(searchQuery);
    const matched = (units ?? []).filter((unit) => unitMatchesQuery(unit, query));
    const visible = matched.slice(0, PICKER_VISIBLE_LIMIT);
    const includeFull = currentInclude.length >= MAX_UNITS_PER_LIST;
    const excludeFull = currentExclude.length >= MAX_UNITS_PER_LIST;
    return loadingUnits
      ? `<p class="unit-scope-picker-status">${escape(t("unitScopeLoadingUnits"))}</p>`
      : loadError
        ? `<p class="unit-scope-picker-status">${escape(t("unitScopeLoadError"))}</p>`
        : visible.length
          ? `<div class="unit-scope-grid">${visible.map((unit) => {
            const label = localizedName(unit, unit.name ?? unit.apiName);
            const isIncluded = currentInclude.includes(unit.apiName);
            const isExcluded = currentExclude.includes(unit.apiName);
            const disableInclude = pending || (!isIncluded && includeFull);
            const disableExclude = pending || (!isExcluded && excludeFull);
            const costBadge = Number.isFinite(Number(unit.cost)) ? `<small>${escape(t("unitScopeCost", { cost: Number(unit.cost) }))}</small>` : "";
            return `<div class="unit-scope-option${isIncluded ? " is-include" : isExcluded ? " is-exclude" : ""}" data-unit-scope-option="${escape(unit.apiName)}">
              <div class="unit-scope-option-meta">
                ${assetThumb(unit.iconUrl, label, "unit-scope-option-icon", unit.fallbackIconUrl)}
                <div class="unit-scope-option-label"><strong>${escape(label)}</strong>${costBadge}</div>
              </div>
              <div class="unit-scope-option-actions">
                <button type="button" class="unit-scope-action is-include" data-unit-scope-toggle="include:${escape(unit.apiName)}" aria-pressed="${isIncluded ? "true" : "false"}"${disableInclude ? " disabled" : ""}>${escape(isIncluded ? t("unitScopeIncludedShort") : t("unitScopeIncludeShort"))}</button>
                <button type="button" class="unit-scope-action is-exclude" data-unit-scope-toggle="exclude:${escape(unit.apiName)}" aria-pressed="${isExcluded ? "true" : "false"}"${disableExclude ? " disabled" : ""}>${escape(isExcluded ? t("unitScopeExcludedShort") : t("unitScopeExcludeShort"))}</button>
              </div>
            </div>`;
          }).join("")}</div>${matched.length > visible.length ? `<p class="unit-scope-picker-more">${escape(t("unitScopeMoreMatches", { visible: visible.length, total: matched.length }))}</p>` : ""}`
          : `<p class="unit-scope-picker-status">${escape(t("unitScopeNoMatches"))}</p>`;
  }

  function renderPickerBody() {
    if (!pickerOpen) return "";
    const placeholder = escape(t("unitScopeSearchPlaceholder"));
    return `<div class="unit-scope-picker" data-unit-scope-picker>
      <div class="unit-scope-picker-bar">
        <input type="search" class="unit-scope-search" data-unit-scope-search value="${escape(searchQuery)}" placeholder="${placeholder}" aria-label="${placeholder}" inputmode="search" enterkeyhint="search" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"${pending ? " disabled" : ""}>
        <span class="unit-scope-limit-hint">${escape(t("unitScopeLimitHint", { max: MAX_UNITS_PER_LIST }))}</span>
      </div>
      <div class="unit-scope-results" data-unit-scope-results>${renderPickerResults()}</div>
    </div>`;
  }

  function toggleScopeUnit(mode, apiName) {
    if (!apiName) return;
    let nextInclude = [...currentInclude];
    let nextExclude = [...currentExclude];
    if (mode === "include") {
      if (nextInclude.includes(apiName)) {
        nextInclude = nextInclude.filter((id) => id !== apiName);
      } else if (nextInclude.length < MAX_UNITS_PER_LIST) {
        nextExclude = nextExclude.filter((id) => id !== apiName);
        nextInclude.push(apiName);
      }
    } else if (mode === "exclude") {
      if (nextExclude.includes(apiName)) {
        nextExclude = nextExclude.filter((id) => id !== apiName);
      } else if (nextExclude.length < MAX_UNITS_PER_LIST) {
        nextInclude = nextInclude.filter((id) => id !== apiName);
        nextExclude.push(apiName);
      }
    }
    applyChange(nextInclude, nextExclude);
  }

  function bindResultButtons() {
    root.querySelectorAll("[data-unit-scope-toggle]").forEach((button) => {
      button.addEventListener("click", () => {
        const [mode, apiName] = String(button.dataset.unitScopeToggle ?? "").split(":");
        toggleScopeUnit(mode, apiName);
      });
    });
  }

  // Only the result list is replaced while typing. The <input> element is never
  // re-created so mobile IME composition (pinyin, voice, autocorrect) stays intact.
  function refreshPickerResults() {
    const container = root.querySelector("[data-unit-scope-results]");
    if (!container) return;
    container.innerHTML = renderPickerResults();
    bindResultButtons();
  }

  function render() {
    const hasActive = currentInclude.length > 0 || currentExclude.length > 0;
    const activeCount = currentInclude.length + currentExclude.length;
    root.innerHTML = `<section class="unit-scope-filter${hasActive ? " is-active" : ""}" data-unit-scope-filter aria-label="${escape(t("unitScopeTitle"))}">
      <div class="unit-scope-head">
        <div class="unit-scope-title-group">
          <strong class="unit-scope-title">${escape(t("unitScopeTitle"))}</strong>
          <span class="unit-scope-hint">${escape(pending ? t("emblemExcludeLoading") : t("unitScopeHint"))}</span>
        </div>
        <div class="unit-scope-head-actions">
          ${hasActive ? `<button type="button" class="unit-scope-clear" data-unit-scope-clear${pending ? " disabled" : ""}>${escape(t("unitScopeClear"))}</button>` : ""}
          <button type="button" class="unit-scope-expand" data-unit-scope-expand aria-expanded="${pickerOpen ? "true" : "false"}"${pending ? " disabled" : ""}>${escape(pickerOpen ? t("unitScopeCollapse") : activeCount ? t("unitScopeEditCount", { count: activeCount }) : t("unitScopeAdd"))}</button>
        </div>
      </div>
      ${hasActive ? `<div class="unit-scope-chips">${[
        ...currentInclude.map((apiName) => renderChip(apiName, "include")),
        ...currentExclude.map((apiName) => renderChip(apiName, "exclude"))
      ].join("")}</div>` : ""}
      ${renderPresetControl()}
      ${renderPickerBody()}
    </section>`;

    const expandButton = root.querySelector("[data-unit-scope-expand]");
    expandButton?.addEventListener("click", () => {
      pickerOpen = !pickerOpen;
      render();
      if (pickerOpen) {
        ensureUnitsLoaded();
        root.querySelector("[data-unit-scope-search]")?.focus();
      }
    });

    const clearButton = root.querySelector("[data-unit-scope-clear]");
    clearButton?.addEventListener("click", () => {
      applyChange([], []);
    });

    const presetButton = root.querySelector("[data-emblem-exclude-unit]");
    presetButton?.addEventListener("click", () => {
      const apiName = presetButton.dataset.emblemExcludeUnit;
      const nextInclude = currentInclude.filter((id) => id !== apiName);
      const nextExclude = currentExclude.includes(apiName)
        ? currentExclude.filter((id) => id !== apiName)
        : [...currentExclude, apiName];
      applyChange(nextInclude, nextExclude);
    });

    root.querySelectorAll("[data-unit-scope-remove]").forEach((button) => {
      button.addEventListener("click", () => {
        const [mode, apiName] = String(button.dataset.unitScopeRemove ?? "").split(":");
        if (!apiName) return;
        const nextInclude = mode === "include"
          ? currentInclude.filter((id) => id !== apiName)
          : [...currentInclude];
        const nextExclude = mode === "exclude"
          ? currentExclude.filter((id) => id !== apiName)
          : [...currentExclude];
        applyChange(nextInclude, nextExclude);
      });
    });

    bindResultButtons();

    const searchInput = root.querySelector("[data-unit-scope-search]");
    let composing = false;
    searchInput?.addEventListener("compositionstart", () => {
      composing = true;
    });
    searchInput?.addEventListener("compositionend", (event) => {
      composing = false;
      searchQuery = event.target.value;
      refreshPickerResults();
    });
    searchInput?.addEventListener("input", (event) => {
      searchQuery = event.target.value;
      if (composing || event.isComposing) return;
      refreshPickerResults();
    });
  }

  render();
}
