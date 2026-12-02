const CATEGORY_LABELS = {
  bug: "Bug / 回答出错",
  data: "数据不准",
  feature: "功能建议",
  other: "其他",
  recommendation: "出装卡评分",
  explanation: "AI 回答评分"
};

const STATUS_LABELS = {
  open: "待处理",
  in_progress: "处理中",
  resolved: "已解决",
  ignored: "已忽略"
};

const RATING_LABELS = {
  helpful: "有帮助",
  unhelpful: "没帮助",
  up: "有帮助",
  down: "没帮助"
};

const ROOT_CAUSE_LABELS = {
  alias_missing: "绰号缺失",
  clarification_loop: "重复追问",
  season_lock: "赛季误判",
  data_missing: "数据缺失",
  data_accuracy: "数据不准",
  model_quality: "回答质量",
  ui_ux: "交互体验",
  feature_request: "功能需求",
  other: "其他"
};

const state = {
  activeView: "feedback",
  seasonContextId: "set19-live",
  feedbackSource: "user_feedback",
  feedbackStatus: "open",
  feedbackCategory: "",
  feedbackSeasonScope: "all",
  feedbackQuery: "",
  feedbackItems: [],
  selectedFeedbackId: null,
  drawerStatus: "open",
  aliases: [],
  toolsLoaded: false
};

const $ = (selector) => document.querySelector(selector);

async function request(path, options = {}) {
  const response = await fetch(path, {
    credentials: "same-origin",
    ...options,
    headers: { "content-type": "application/json", ...(options.headers ?? {}) }
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error ?? `HTTP ${response.status}`);
  return payload;
}

let noticeTimer = null;
function notify(message) {
  const notice = $("#notice");
  notice.textContent = message;
  notice.classList.add("visible");
  window.clearTimeout(noticeTimer);
  noticeTimer = window.setTimeout(() => notice.classList.remove("visible"), 2600);
}

function fmtTime(iso) {
  if (!iso) return "--";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "--";
  return date.toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  });
}

function seasonQuery(extra = {}) {
  return new URLSearchParams({ seasonContextId: state.seasonContextId, ...extra }).toString();
}

function downloadJson(filename, payload) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }));
  link.download = filename;
  link.click();
  URL.revokeObjectURL(link.href);
}

// Theme toggle
function toggleTheme() {
  const isDark = document.documentElement.dataset.adminTheme === "dark";
  if (isDark) {
    delete document.documentElement.dataset.adminTheme;
    try { localStorage.setItem("tftclarity.admin.theme", "light"); } catch {}
  } else {
    document.documentElement.dataset.adminTheme = "dark";
    try { localStorage.setItem("tftclarity.admin.theme", "dark"); } catch {}
  }
}

// Mobile sidebar
function setSidebarOpen(open) {
  $("#admin-sidebar").classList.toggle("open", open);
  $("#sidebar-backdrop").hidden = !open;
}

// View switching
function setActiveView(viewName, { updateHash = true } = {}) {
  const target = viewName === "tools" ? "tools" : "feedback";
  state.activeView = target;
  $("#view-feedback").hidden = target !== "feedback";
  $("#view-tools").hidden = target !== "tools";
  $("#topbar-title").textContent = target === "feedback" ? "用户反馈" : "别名与缓存";
  $("#topbar-subtitle").textContent = target === "feedback" ? "反馈收件箱" : "赛季内容管理";
  for (const btn of document.querySelectorAll("[data-view-target]")) {
    btn.classList.toggle("active", btn.dataset.viewTarget === target);
  }
  setSidebarOpen(false);
  if (updateHash) {
    const hash = target === "tools" ? "#tools" : "#feedback";
    if (window.location.hash !== hash) window.history.replaceState(null, "", hash);
  }
  if (target === "tools" && !state.toolsLoaded) {
    state.toolsLoaded = true;
    Promise.all([loadAdminSeasons(), loadAliases()]).catch((error) => notify(error.message));
  }
}

async function loadSeasons() {
  const payload = await request("/api/season-contexts");
  const select = $("#season-context");
  select.replaceChildren(...payload.seasonContexts.map((context) => {
    const option = document.createElement("option");
    option.value = context.id;
    option.textContent = `${context.label}${context.status === "coming_soon" ? " · 准备中" : ""}`;
    option.disabled = !context.availability.available;
    option.selected = context.id === payload.defaultSeasonContextId;
    return option;
  }));
  state.seasonContextId = select.value;
}

// Feedback Inbox
function categoryPillClass(category) {
  if (category === "bug") return "pill pill-bug";
  if (category === "data") return "pill pill-data";
  if (category === "feature") return "pill pill-feature";
  return "pill pill-other";
}

function statusPillClass(status) {
  return `pill pill-${status || "open"}`;
}

function renderFeedbackCounts(counts = {}) {
  $("#fb-count-open").textContent = String(counts.open ?? 0);
  $("#fb-count-progress").textContent = String(counts.inProgress ?? 0);
  $("#fb-count-resolved").textContent = String(counts.resolved ?? 0);
  $("#fb-count-total").textContent = String(counts.total ?? 0);

  const badge = $("#sidebar-feedback-badge");
  const openCount = Number(counts.open ?? 0);
  badge.textContent = openCount > 99 ? "99+" : String(openCount);
  badge.hidden = openCount <= 0;
}

function renderFeedbackRows() {
  const tbody = $("#feedback-rows");
  if (!state.feedbackItems.length) {
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = 5;
    cell.className = "empty-cell";
    cell.textContent = "当前筛选条件下没有反馈记录";
    row.append(cell);
    tbody.replaceChildren(row);
    return;
  }

  tbody.replaceChildren(...state.feedbackItems.map((item) => {
    const tr = document.createElement("tr");
    tr.className = "clickable-row";
    if (item.feedbackId === state.selectedFeedbackId) tr.classList.add("selected-row");
    tr.dataset.feedbackId = item.feedbackId;

    const tdCat = document.createElement("td");
    const catPill = document.createElement("span");
    catPill.className = categoryPillClass(item.category);
    catPill.textContent = CATEGORY_LABELS[item.category] ?? item.category ?? "其他";
    tdCat.append(catPill);

    const tdBody = document.createElement("td");
    const wrap = document.createElement("div");
    wrap.className = "fb-preview";
    const text = document.createElement("div");
    text.className = "fb-preview-text";
    if (item.sourceGroup === "user_feedback") {
      text.textContent = item.content || "(无正文)";
    } else {
      const ratingText = RATING_LABELS[item.rating] ?? item.rating ?? "评分";
      text.textContent = item.content ? `[${ratingText}] ${item.content}` : `[${ratingText}] 未填写具体原因`;
    }
    const meta = document.createElement("div");
    meta.className = "fb-preview-meta";
    const parts = [item.visitorBadge];
    if (item.rootCauseTag) parts.push(`根因: ${ROOT_CAUSE_LABELS[item.rootCauseTag] ?? item.rootCauseTag}`);
    if (item.featureTag) parts.push(`需求: ${item.featureTag}`);
    if (item.fixCommit) parts.push(`修复: ${item.fixCommit}`);
    if (item.contact) parts.push(`联系: ${item.contact}`);
    if (item.linkedQuery?.input) parts.push(`关联提问: ${item.linkedQuery.input.slice(0, 32)}`);
    if (item.adminNote) parts.push(`备注: ${item.adminNote.slice(0, 28)}`);
    meta.textContent = parts.join(" · ");
    wrap.append(text, meta);
    tdBody.append(wrap);

    const tdSeason = document.createElement("td");
    const code = document.createElement("code");
    code.textContent = item.seasonContextId || "--";
    tdSeason.append(code);

    const tdStatus = document.createElement("td");
    const stPill = document.createElement("span");
    stPill.className = statusPillClass(item.status);
    stPill.textContent = STATUS_LABELS[item.status] ?? item.status;
    tdStatus.append(stPill);

    const tdTime = document.createElement("td");
    tdTime.className = "cell-time";
    tdTime.textContent = fmtTime(item.createdAt);

    tr.append(tdCat, tdBody, tdSeason, tdStatus, tdTime);
    return tr;
  }));
}

async function loadFeedback({ silent = false } = {}) {
  const params = new URLSearchParams({
    source: state.feedbackSource,
    status: state.feedbackStatus,
    seasonContextId: state.feedbackSeasonScope === "current" ? state.seasonContextId : "all",
    limit: "200"
  });
  if (state.feedbackCategory) params.set("category", state.feedbackCategory);
  if (state.feedbackQuery.trim()) params.set("query", state.feedbackQuery.trim());

  const payload = await request(`/api/admin/feedback?${params.toString()}`);
  state.feedbackItems = payload.items ?? [];
  renderFeedbackCounts(payload.counts ?? {});
  renderFeedbackRows();
  if (state.selectedFeedbackId) {
    const active = state.feedbackItems.find((entry) => entry.feedbackId === state.selectedFeedbackId);
    if (active) populateDrawer(active);
  }
  if (!silent) notify("反馈列表已刷新");
}

function setDrawerStatus(status) {
  state.drawerStatus = status;
  for (const btn of document.querySelectorAll("[data-drawer-status]")) {
    btn.classList.toggle("active", btn.dataset.drawerStatus === status);
  }
}

function populateDrawer(item) {
  state.selectedFeedbackId = item.feedbackId;
  $("#drawer-title").textContent = CATEGORY_LABELS[item.category] ?? "反馈详情";
  $("#drawer-content").textContent = item.sourceGroup === "user_feedback"
    ? (item.content || "(无正文)")
    : `[${RATING_LABELS[item.rating] ?? item.rating ?? "评分"}] ${item.content || "用户未填写额外说明"}`;

  const linkedWrap = $("#drawer-linked-wrap");
  const diagGrid = $("#drawer-diag-grid");
  if (item.linkedQuery?.input || item.queryId) {
    linkedWrap.hidden = false;
    $("#drawer-linked-input").textContent = item.linkedQuery?.input || "(未记录输入)";
    $("#drawer-linked-answer").textContent = item.linkedQuery?.answerPreview
      ? `AI 回复摘要：${item.linkedQuery.answerPreview}`
      : "";
    $("#drawer-linked-id").textContent = item.queryId || item.linkedQuery?.queryId || "-";
    const diag = item.linkedQuery?.diagnostics ?? null;
    const diagParts = [];
    if (diag?.route) diagParts.push(`路由: ${diag.route === "react" ? "ReAct" : "快捷查询"}`);
    if (diag?.status) diagParts.push(`状态: ${diag.status}`);
    if (diag?.terminationReason) diagParts.push(`终止: ${diag.terminationReason}`);
    if (diag?.model || item.linkedQuery?.llmModel) diagParts.push(`模型: ${diag?.model || item.linkedQuery?.llmModel}`);
    if (Number.isFinite(Number(item.linkedQuery?.durationMs))) diagParts.push(`耗时: ${item.linkedQuery.durationMs}ms`);
    if (diag?.toolNames?.length) diagParts.push(`工具: ${diag.toolNames.join(" → ")}`);
    if (diag?.unresolvedTerms?.length) diagParts.push(`未识别词: ${diag.unresolvedTerms.join("、")}`);
    if (diag?.ambiguousTerms?.length) diagParts.push(`歧义词: ${diag.ambiguousTerms.join("、")}`);
    if (diag?.warnings?.length) diagParts.push(`警告: ${diag.warnings.join(", ")}`);
    if (diagParts.length) {
      diagGrid.hidden = false;
      diagGrid.replaceChildren(...diagParts.map((text) => {
        const chip = document.createElement("span");
        chip.className = "diag-chip";
        chip.textContent = text;
        return chip;
      }));
    } else {
      diagGrid.hidden = true;
      diagGrid.replaceChildren();
    }
  } else {
    linkedWrap.hidden = true;
    diagGrid.hidden = true;
    diagGrid.replaceChildren();
  }

  $("#drawer-meta-category").textContent = CATEGORY_LABELS[item.category] ?? item.category ?? "-";
  $("#drawer-meta-season").textContent = item.seasonContextId || "-";
  $("#drawer-meta-time").textContent = fmtTime(item.createdAt);
  $("#drawer-meta-contact").textContent = item.contact
    ? `${item.visitorBadge} · ${item.contact}`
    : `${item.visitorBadge} · 未留联系方式`;

  setDrawerStatus(item.status || "open");
  $("#drawer-root-cause").value = item.rootCauseTag || "";
  $("#drawer-feature-tag").value = item.featureTag || "";
  $("#drawer-fix-commit").value = item.fixCommit || "";
  $("#drawer-admin-note").value = item.adminNote ?? "";
  const evalBadge = $("#drawer-eval-badge");
  if (item.exportedToEvalAt) {
    evalBadge.hidden = false;
    evalBadge.textContent = `已于 ${fmtTime(item.exportedToEvalAt)} 导出过回归用例`;
  } else {
    evalBadge.hidden = true;
    evalBadge.textContent = "";
  }
}

function selectedFeedbackItem() {
  return state.feedbackItems.find((entry) => entry.feedbackId === state.selectedFeedbackId) ?? null;
}

function downloadJsonl(filename, record) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([`${JSON.stringify(record)}\n`], { type: "application/x-ndjson" }));
  link.download = filename;
  link.click();
  URL.revokeObjectURL(link.href);
}

async function openAliasFromFeedback() {
  const item = selectedFeedbackItem();
  if (!item) return;
  const diag = item.linkedQuery?.diagnostics ?? {};
  const suggestedAlias = diag.unresolvedTerms?.[0]
    || diag.ambiguousTerms?.[0]
    || item.linkedQuery?.input?.slice(0, 24)
    || item.content?.slice(0, 24)
    || "";
  const targetSeason = item.seasonContextId || state.seasonContextId;
  closeFeedbackDrawer();
  if (targetSeason && $("#season-context").querySelector(`option[value="${CSS.escape(targetSeason)}"]`)) {
    $("#season-context").value = targetSeason;
    state.seasonContextId = targetSeason;
  }
  setActiveView("tools");
  openAliasModal({
    id: "",
    alias: suggestedAlias,
    entityType: "unit",
    apiName: "",
    source: "feedback_triage",
    enabled: true
  });
}

async function exportFeedbackToEval() {
  const item = selectedFeedbackItem();
  if (!item) return;
  const diag = item.linkedQuery?.diagnostics ?? null;
  const evalCase = {
    id: `fb_${String(item.feedbackId).replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 48)}`,
    sourceFeedbackId: item.feedbackId,
    seasonContextId: item.seasonContextId || "set19-live",
    category: item.category,
    rootCauseTag: $("#drawer-root-cause").value || item.rootCauseTag || null,
    featureTag: $("#drawer-feature-tag").value.trim() || item.featureTag || null,
    input: item.linkedQuery?.input || item.content || "",
    userReport: item.content || "",
    observed: {
      resultType: item.linkedQuery?.resultType ?? null,
      answerPreview: item.linkedQuery?.answerPreview ?? null,
      route: diag?.route ?? null,
      status: diag?.status ?? null,
      terminationReason: diag?.terminationReason ?? null,
      toolNames: diag?.toolNames ?? [],
      warnings: diag?.warnings ?? [],
      unresolvedTerms: diag?.unresolvedTerms ?? [],
      ambiguousTerms: diag?.ambiguousTerms ?? [],
      model: diag?.model ?? item.linkedQuery?.llmModel ?? null
    },
    expected: {
      shouldNotLoopClarification: true,
      notes: $("#drawer-admin-note").value.trim() || "请补充期望工具调用或答案断言"
    },
    exportedAt: new Date().toISOString()
  };
  downloadJsonl(`tftclarity-eval-${evalCase.id}.jsonl`, evalCase);
  try {
    await request(`/api/admin/feedback/${encodeURIComponent(item.feedbackId)}`, {
      method: "PATCH",
      body: JSON.stringify({
        exportedToEval: true,
        rootCauseTag: $("#drawer-root-cause").value,
        featureTag: $("#drawer-feature-tag").value.trim()
      })
    });
    await loadFeedback({ silent: true });
    notify("已导出脱敏 Eval 回归用例（JSONL）");
  } catch (error) {
    notify(error.message);
  }
}

function openFeedbackDrawer(item) {
  populateDrawer(item);
  renderFeedbackRows();
  $("#drawer-backdrop").hidden = false;
  $("#feedback-drawer").classList.add("open");
  $("#feedback-drawer").setAttribute("aria-hidden", "false");
}

function closeFeedbackDrawer() {
  state.selectedFeedbackId = null;
  $("#drawer-backdrop").hidden = true;
  $("#feedback-drawer").classList.remove("open");
  $("#feedback-drawer").setAttribute("aria-hidden", "true");
  renderFeedbackRows();
}

async function saveFeedbackTriage() {
  if (!state.selectedFeedbackId) return;
  const saveBtn = $("#drawer-save");
  saveBtn.disabled = true;
  try {
    await request(`/api/admin/feedback/${encodeURIComponent(state.selectedFeedbackId)}`, {
      method: "PATCH",
      body: JSON.stringify({
        status: state.drawerStatus,
        rootCauseTag: $("#drawer-root-cause").value,
        featureTag: $("#drawer-feature-tag").value.trim(),
        fixCommit: $("#drawer-fix-commit").value.trim(),
        adminNote: $("#drawer-admin-note").value
      })
    });
    notify("反馈处理结果已保存");
    await loadFeedback({ silent: true });
    closeFeedbackDrawer();
  } catch (error) {
    notify(error.message);
  } finally {
    saveBtn.disabled = false;
  }
}

// Streamlined Alias & Cache Tools
async function loadAdminSeasons() {
  const payload = await request("/api/admin/seasons");
  $("#season-admin-cards").replaceChildren(...payload.seasonContexts.map((context) => {
    const card = document.createElement("article");
    card.className = "season-card";
    const title = document.createElement("strong");
    title.textContent = `${context.label}${context.isDefault ? " · 默认" : ""}`;
    const status = document.createElement("span");
    status.textContent = `${context.status} · ${context.availability.available ? "可用" : "不可用"} · patch ${context.source.effectivePatch}`;
    card.append(title, status);
    return card;
  }));
}

function renderAliases() {
  const tbody = $("#alias-rows");
  if (!state.aliases.length) {
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = 7;
    cell.className = "empty-cell";
    cell.textContent = "当前筛选条件下没有别名记录";
    row.append(cell);
    tbody.replaceChildren(row);
    return;
  }
  tbody.replaceChildren(...state.aliases.map((alias) => {
    const row = document.createElement("tr");
    if (!alias.enabled) row.classList.add("disabled");
    const selectorCell = document.createElement("td");
    const selector = document.createElement("input");
    selector.type = "checkbox";
    selector.dataset.aliasSelect = alias.id;
    selectorCell.append(selector);
    row.append(selectorCell);

    const tdAlias = document.createElement("td");
    tdAlias.textContent = alias.alias;
    const tdType = document.createElement("td");
    tdType.textContent = alias.entityType === "unit" ? "英雄" : alias.entityType === "item" ? "装备" : "羁绊";
    const tdApi = document.createElement("td");
    const code = document.createElement("code");
    code.textContent = alias.apiName;
    tdApi.append(code);
    const tdSource = document.createElement("td");
    tdSource.textContent = alias.source || "-";
    const tdStatus = document.createElement("td");
    const pill = document.createElement("span");
    pill.className = alias.enabled ? "pill pill-resolved" : "pill pill-ignored";
    pill.textContent = alias.enabled ? "已启用" : "已停用";
    tdStatus.append(pill);

    const actions = document.createElement("td");
    actions.className = "row-actions";
    for (const [label, action, extra] of [["编辑", "edit", ""], [alias.enabled ? "停用" : "启用", "toggle", ""], ["删除", "delete", " danger"]]) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = `btn sm${extra}`;
      button.textContent = label;
      button.dataset.action = action;
      button.dataset.id = alias.id;
      actions.append(button);
    }
    row.append(tdAlias, tdType, tdApi, tdSource, tdStatus, actions);
    return row;
  }));
}

async function loadAliases() {
  const filters = {
    query: $("#alias-query").value,
    entityType: $("#filter-type").value,
    enabled: $("#filter-status").value,
    limit: "500"
  };
  Object.keys(filters).forEach((key) => { if (filters[key] === "") delete filters[key]; });
  state.aliases = (await request(`/api/admin/aliases?${seasonQuery(filters)}`)).aliases ?? [];
  renderAliases();
}

function openAliasModal(alias = null) {
  const dialog = $("#alias-dialog");
  $("#alias-dialog-title").textContent = alias ? "编辑别名" : "新增别名";
  $("#alias-id").value = alias?.id ?? "";
  $("#alias-value").value = alias?.alias ?? "";
  $("#entity-type").value = alias?.entityType ?? "unit";
  $("#api-name").value = alias?.apiName ?? "";
  $("#alias-source").value = alias?.source ?? "admin";
  $("#alias-enabled").checked = alias ? Boolean(alias.enabled) : true;
  if (typeof dialog.showModal === "function") dialog.showModal();
  else dialog.setAttribute("open", "");
  $("#alias-value").focus();
}

function closeAliasModal() {
  const dialog = $("#alias-dialog");
  if (typeof dialog.close === "function" && dialog.open) dialog.close();
  else dialog.removeAttribute("open");
}

// Event bindings
$("#admin-theme-toggle").addEventListener("click", toggleTheme);
$("#mobile-menu-btn").addEventListener("click", () => setSidebarOpen(true));
$("#sidebar-backdrop").addEventListener("click", () => setSidebarOpen(false));

for (const btn of document.querySelectorAll("[data-view-target]")) {
  btn.addEventListener("click", () => setActiveView(btn.dataset.viewTarget));
}

for (const tile of document.querySelectorAll("[data-fb-status-tile]")) {
  tile.addEventListener("click", () => {
    state.feedbackStatus = tile.dataset.fbStatusTile;
    for (const other of document.querySelectorAll("[data-fb-status-tile]")) {
      other.classList.toggle("active", other === tile);
    }
    loadFeedback({ silent: true }).catch((error) => notify(error.message));
  });
}

for (const btn of document.querySelectorAll("[data-fb-source]")) {
  btn.addEventListener("click", () => {
    state.feedbackSource = btn.dataset.fbSource;
    for (const other of document.querySelectorAll("[data-fb-source]")) {
      other.classList.toggle("active", other === btn);
    }
    loadFeedback({ silent: true }).catch((error) => notify(error.message));
  });
}

let searchTimer = null;
$("#fb-search").addEventListener("input", () => {
  state.feedbackQuery = $("#fb-search").value;
  window.clearTimeout(searchTimer);
  searchTimer = window.setTimeout(() => {
    loadFeedback({ silent: true }).catch((error) => notify(error.message));
  }, 180);
});

$("#fb-category").addEventListener("change", () => {
  state.feedbackCategory = $("#fb-category").value;
  loadFeedback({ silent: true }).catch((error) => notify(error.message));
});

$("#fb-season-scope").addEventListener("change", () => {
  state.feedbackSeasonScope = $("#fb-season-scope").value;
  loadFeedback({ silent: true }).catch((error) => notify(error.message));
});

$("#reload-feedback").addEventListener("click", () => {
  loadFeedback().catch((error) => notify(error.message));
});

$("#feedback-rows").addEventListener("click", (event) => {
  const row = event.target.closest("tr[data-feedback-id]");
  if (!row) return;
  const item = state.feedbackItems.find((entry) => entry.feedbackId === row.dataset.feedbackId);
  if (item) openFeedbackDrawer(item);
});

for (const btn of document.querySelectorAll("[data-drawer-status]")) {
  btn.addEventListener("click", () => setDrawerStatus(btn.dataset.drawerStatus));
}

$("#drawer-close").addEventListener("click", closeFeedbackDrawer);
$("#drawer-cancel").addEventListener("click", closeFeedbackDrawer);
$("#drawer-backdrop").addEventListener("click", closeFeedbackDrawer);
$("#drawer-save").addEventListener("click", saveFeedbackTriage);

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    if ($("#feedback-drawer").classList.contains("open")) closeFeedbackDrawer();
    setSidebarOpen(false);
  }
});

// Alias & cache events
$("#open-alias-modal").addEventListener("click", () => openAliasModal());
$("#alias-dialog-close").addEventListener("click", closeAliasModal);
$("#cancel-edit").addEventListener("click", closeAliasModal);

$("#alias-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const id = $("#alias-id").value;
  try {
    await request(id ? `/api/admin/aliases/${id}` : "/api/admin/aliases", {
      method: id ? "PATCH" : "POST",
      body: JSON.stringify({
        seasonContextId: state.seasonContextId,
        alias: $("#alias-value").value,
        entityType: $("#entity-type").value,
        apiName: $("#api-name").value,
        source: $("#alias-source").value,
        enabled: $("#alias-enabled").checked,
        confidence: 1
      })
    });
    closeAliasModal();
    await loadAliases();
    notify(id ? "别名已更新" : "别名已新增");
  } catch (error) {
    notify(error.message);
  }
});

$("#alias-rows").addEventListener("click", async (event) => {
  const button = event.target.closest("button[data-id]");
  if (!button) return;
  const alias = state.aliases.find((entry) => String(entry.id) === button.dataset.id);
  if (!alias) return;
  if (button.dataset.action === "edit") return openAliasModal(alias);
  try {
    if (button.dataset.action === "delete") {
      if (!window.confirm(`删除俗称“${alias.alias}”？`)) return;
      await request(`/api/admin/aliases/${alias.id}?${seasonQuery()}`, { method: "DELETE" });
      notify("别名已删除");
    } else {
      await request(`/api/admin/aliases/${alias.id}`, {
        method: "PATCH",
        body: JSON.stringify({ ...alias, seasonContextId: state.seasonContextId, enabled: !alias.enabled })
      });
      notify(alias.enabled ? "已停用" : "已启用");
    }
    await loadAliases();
  } catch (error) {
    notify(error.message);
  }
});

$("#match-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    const payload = await request("/api/admin/aliases/match", {
      method: "POST",
      body: JSON.stringify({ seasonContextId: state.seasonContextId, input: $("#match-input").value })
    });
    $("#match-result").textContent = payload.matched
      ? payload.matches.map((match) => `${match.alias} → ${match.apiName}`).join("；")
      : "未命中数据库别名";
  } catch (error) {
    notify(error.message);
  }
});

$("#import-aliases").addEventListener("change", async (event) => {
  const file = event.target.files[0];
  if (!file) return;
  try {
    const parsed = JSON.parse(await file.text());
    const aliases = Array.isArray(parsed) ? parsed : parsed.aliases;
    const result = await request("/api/admin/aliases/import", {
      method: "POST",
      body: JSON.stringify({ seasonContextId: state.seasonContextId, aliases })
    });
    await loadAliases();
    notify(`已导入 ${result.imported} 条别名`);
  } catch (error) {
    notify(error.message);
  }
});

$("#export-aliases").addEventListener("click", async () => {
  try {
    downloadJson(
      `tftclarity-${state.seasonContextId}-aliases.json`,
      await request(`/api/admin/aliases/export?${seasonQuery()}`)
    );
  } catch (error) {
    notify(error.message);
  }
});

async function reviewSelected(enabled) {
  const ids = [...document.querySelectorAll("[data-alias-select]:checked")].map((input) => Number(input.dataset.aliasSelect));
  if (!ids.length) return notify("请先勾选别名");
  try {
    const payload = await request("/api/admin/aliases/review-batch", {
      method: "POST",
      body: JSON.stringify({ seasonContextId: state.seasonContextId, ids, enabled })
    });
    await loadAliases();
    notify(`已更新 ${payload.updated} 条别名`);
  } catch (error) {
    notify(error.message);
  }
}

$("#approve-selected").addEventListener("click", () => reviewSelected(true));
$("#disable-selected").addEventListener("click", () => reviewSelected(false));
$("#reload-aliases").addEventListener("click", () => loadAliases().catch((e) => notify(e.message)));
$("#alias-query").addEventListener("input", () => loadAliases().catch((e) => notify(e.message)));
$("#filter-type").addEventListener("change", () => loadAliases().catch((e) => notify(e.message)));
$("#filter-status").addEventListener("change", () => loadAliases().catch((e) => notify(e.message)));

$("#clear-cache").addEventListener("click", async () => {
  try {
    await request("/api/admin/cache/clear", {
      method: "POST",
      body: JSON.stringify({ seasonContextId: state.seasonContextId })
    });
    notify("当前赛季缓存已刷新");
  } catch (error) {
    notify(error.message);
  }
});

$("#season-context").addEventListener("change", async (event) => {
  state.seasonContextId = event.target.value;
  if (state.feedbackSeasonScope === "current") {
    await loadFeedback({ silent: true }).catch((e) => notify(e.message));
  }
  if (state.toolsLoaded) {
    await loadAliases().catch((e) => notify(e.message));
  }
});

$("#drawer-convert-alias").addEventListener("click", () => {
  void openAliasFromFeedback();
});
$("#drawer-export-eval").addEventListener("click", () => {
  void exportFeedbackToEval();
});

// Boot
try {
  await loadSeasons();
  const params = new URLSearchParams(window.location.search);
  const querySeason = params.get("seasonContextId");
  if (querySeason && $("#season-context").querySelector(`option[value="${CSS.escape(querySeason)}"]`)) {
    $("#season-context").value = querySeason;
    state.seasonContextId = querySeason;
  }
  const initialAlias = params.get("alias");
  const initialView = (window.location.hash === "#tools" || initialAlias) ? "tools" : "feedback";
  setActiveView(initialView, { updateHash: false });
  await loadFeedback({ silent: true });
  if (initialAlias) {
    openAliasModal({
      id: "",
      alias: initialAlias,
      entityType: params.get("entityType") || "unit",
      apiName: "",
      source: "dashboard_unresolved_term",
      enabled: true
    });
  }
} catch (error) {
  notify(error.message);
}
