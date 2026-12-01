import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import vm from "node:vm";
import { collectCompositionResultGroups } from "../src/app/small-window-ui/composition-result-groups.js";
import { hasBoundTacticalEvidence } from "../src/app/small-window-ui/composition-card-details.js";
import { createToolPreferences, normalizeToolPreferences, recommendQuickTools, QUICK_TOOL_STORAGE_KEY } from "../src/app/small-window-ui/quick-tool-preferences.js";
import { setupToolMenu } from "../src/app/small-window-ui/quick-tool-library.js";
import { normalizeOnboardingState, readOnboardingState, writeOnboardingState, ONBOARDING_STORAGE_KEY } from "../src/app/small-window-ui/onboarding-tour.js";
import { appendVoiceTranscript, createVoiceInput } from "../src/app/small-window-ui/voice-input.js";
import { matrixLabels, spreadCoincidentMatrixPoints } from "../src/app/small-window-ui/opgg-panel.js";

const ui = (name) => readFileSync(new URL(`../src/app/small-window-ui/${name}`, import.meta.url), "utf8");
const indexHtml = ui("index.html");
const appJs = ui("app.js");
const styles = ui("styles.css");
const i18n = ui("i18n.js");
const appShell = ui("app-shell.js");
const conversation = ui("conversation-pane.js");
const resultPane = ui("result-pane.js");
const patchNotes = ui("patch-notes.js");
const wallpaperController = ui("wallpaper-controller.js");
const wallpaperCatalog = ui("wallpaper-catalog.js");
const privacyHtml = ui("privacy.html");
const termsHtml = ui("terms.html");
const legalCss = ui("legal.css");
const opggPanel = ui("opgg-panel.js");
const opggStyles = ui("opgg-panel.css");

test("header and settings language buttons share one locale handler", () => {
  const TitleBar = vm.runInNewContext(appShell.replaceAll("export ", "") + "\nTitleBar;");
  function node(parent = null, locale = null) {
    return { parent, dataset: locale ? { locale } : {}, listeners: [],
      addEventListener(type, handler) { if (type === "click") this.listeners.push(handler); },
      closest() { return this.dataset.locale ? this : this.parent?.closest() ?? null; },
      click() { for (let current = this; current; current = current.parent) {
        for (const handler of current.listeners) handler({ target: this });
      } }
    };
  }
  const shell = node(), header = node(shell), settings = node(shell);
  const headerZh = node(header, "zh-CN"), headerEn = node(header, "en-US");
  const settingsEn = node(settings, "en-US"), settingsZh = node(settings, "zh-CN");
  let locale = "zh-CN";
  const changes = [];
  new TitleBar({ root: header, localeRoot: shell, getLocale: () => locale,
    onLocaleChange(next) { locale = next; changes.push(next); } });
  node(settingsEn).click();
  assert.equal(locale, "en-US", "settings button must switch to English");
  settingsEn.click();
  headerZh.click();
  headerEn.click();
  settingsZh.click();
  node(settings).click();
  assert.deepEqual(changes, ["en-US", "zh-CN", "en-US", "zh-CN"]);
  assert.equal(shell.listeners.length, 1, "one shared listener avoids double dispatch");
  assert.match(appJs, /new TitleBar\(\{\s*root: document.querySelector\("#title-bar"\),\s*localeRoot: shellEl,/);
});

test("equipment policy chips distinguish remaining items from a whole-build restriction", () => {
  const messages = vm.runInNewContext(i18n.slice(0, i18n.indexOf("let locale ="))
    .replaceAll("export ", "") + "\nmessages;");
  for (const locale of ["zh-CN", "en-US"]) {
    const scope = vm.createContext({ t: (key, values = {}) => Object.entries(values).reduce(
      (text, [name, value]) => text.replaceAll(`{${name}}`, String(value)), messages[locale][key] ?? key) });
    vm.runInContext(appJs.slice(appJs.indexOf("function itemPolicyChip("), appJs.indexOf("function conditionChips(")), scope);
    const constraint = { value: "ordinary_only" };
    assert.equal(scope.conditionChipValue("item_policy", constraint, { itemPolicyScope: "remaining_items" }),
      locale === "zh-CN" ? "待补装备：普通装备" : "Remaining items: Normal items");
    assert.equal(scope.conditionChipValue("item_policy", constraint, {}), messages[locale].ordinaryItems);
  }
});

test("direct MetaTFT match views render localized entities, assets, and freshness", () => {
  assert.match(opggPanel, /displayName: unit\.displayName \?\? unit\.characterId/);
  assert.match(opggPanel, /iconUrl: unit\.iconUrl/);
  assert.match(opggPanel, /imageHtml\(unit\.iconUrl, name, "opgg-unit-card-image", unit\.fallbackIconUrl\)/);
  assert.match(opggPanel, /item\.displayName \?\? item\.apiName/);
  assert.match(opggPanel, /trait\.displayName \?\? trait\.id/);
  assert.match(opggPanel, /data\.provenance\?\.sourceFetchedAt/);
  assert.doesNotMatch(opggPanel, /String\(unit\.characterId \?\? "\?"\)\.slice\(0, 1\)/);
});

test("match review refresh includes Pool accounts and matrix points expose touch details", () => {
  assert.doesNotMatch(opggPanel, /data-opgg-action="personal-refresh"/u);
  assert.match(indexHtml, /id="result-refresh-button"/u);
  assert.match(opggPanel, /\/api\/opgg\/my-review\/refresh/u);
  assert.match(opggPanel, /data\.refreshableAccountCount/u);
  assert.match(opggPanel, /data\.refreshableAccountCount \?\? data\.players\?\.length/u);
  assert.match(opggPanel, /new Set\(pools\.flatMap/u);
  assert.match(opggPanel, /shellRefreshMode = "personal"/u);
  assert.match(opggPanel, /event\.stopImmediatePropagation\(\)/u);
  assert.match(opggPanel, /"更新对局"/u);
  assert.match(opggPanel, /"更新中…"/u);
  assert.doesNotMatch(opggPanel, /刷新全部账号（含 Pool）/u);
  assert.match(opggPanel, /function accountRefreshBadge\(player, refreshResult = null, \{ showSuccess = false \} = \{\}\)/u);
  assert.match(opggPanel, />本次未更新<\/span>/u);
  assert.match(opggPanel, />未更新<\/span>/u);
  assert.match(opggPanel, /showSuccess: true/u);
  assert.match(opggPanel, /更新于 \$\{updatedAt\}/u);
  assert.match(opggPanel, /player\.lastSuccessfulPollAt/u);
  assert.match(opggStyles, /\.opgg-account-refresh-pending/u);
  assert.match(opggStyles, /\.opgg-account-refresh-success/u);
  assert.match(opggStyles, /\.opgg-personal-actions \{[^}]*display: grid[^}]*grid-template-columns: minmax\(0, 1fr\) 86px/u);
  assert.match(opggStyles, /\.opgg-personal-actions \.opgg-ai-button[^}]*width: 100%/u);
  assert.match(opggPanel, /刷新完成/u);
  assert.match(opggPanel, /function matrixLabels\(points\)/u);
  assert.match(opggPanel, /data-opgg-matrix-detail=/u);
  assert.match(opggPanel, /tabindex="0" role="button"/u);
  assert.match(opggPanel, /resultEl\.addEventListener\("pointerover"/u);
  assert.match(opggPanel, /resultEl\.addEventListener\("focusin"/u);
  assert.match(opggPanel, /\.includes\(event\.key\)/u);
  assert.match(opggStyles, /\.opgg-matrix-detail/u);
  assert.match(opggStyles, /\.opgg-matrix-label-line/u);
  assert.match(opggStyles, /#result-refresh-button\.is-opgg-refreshing/u);
  assert.doesNotMatch(opggStyles, /\.opgg-refresh-accounts-button/u);
  const spread = spreadCoincidentMatrixPoints([
    { x: 670, y: 100, radius: 8, shortLabel: "阵容甲" },
    { x: 670, y: 100, radius: 8, shortLabel: "阵容乙" }
  ]);
  assert.notDeepEqual(spread.map((point) => [point.x, point.y]), [[670, 100], [670, 100]]);
  const labels = matrixLabels(spread);
  assert.notDeepEqual(
    labels.map((point) => [point.labelX, point.labelY]),
    [[labels[0].labelX, labels[0].labelY], [labels[0].labelX, labels[0].labelY]]
  );
});

test("every quick-query text field attaches a dropdown picker with mobile-friendly inputs", () => {
  const picker = ui("champion-picker.js");
  const quickCss = ui("quick-tools.css");
  assert.match(picker, /export function attachEntityPicker/);
  assert.match(picker, /export function attachChampionPicker/);
  assert.match(appJs, /import \{ attachEntityPicker \} from "\.\/champion-picker\.js"/);
  assert.match(appJs, /attachQuickTaskPickers\(\);/);
  assert.match(appJs, /catalogEntries\(season, "item"\)/);
  assert.match(appJs, /type: "trait"/);
  assert.match(appJs, /entityIds\[fieldKey\] = input\.dataset\.entityId/);
  for (const field of ["champion", "item", "item1", "item2", "trait", "itemCategory", "specialCategory"]) {
    assert.match(appJs, new RegExp(`\\b${field}: \\{ kind:`));
  }
  for (const key of ["itemList", "traitNoMatch", "categoryNoMatch", "pickerMoreHint"]) {
    assert.equal((i18n.match(new RegExp(`${key}:`, "g")) ?? []).length, 2);
  }
  assert.match(quickCss, /\.quick-task-field input \{ font-size:16px/);
});

test("desktop UI exposes the responsive AppShell structure", () => {
  assert.match(indexHtml, /<title>TFTClarity｜云顶之弈 AI数据检索<\/title>/);
  assert.match(indexHtml, /<meta name="description" content="TFTClarity 是自然语言驱动的云顶之弈 AI 数据检索工具/);
  assert.match(indexHtml, /<meta property="og:image" content="https:\/\/tftclarity\.cn\/favicon\.png\?v=20260727">/);
  assert.match(indexHtml, /<meta name="twitter:card" content="summary">/);
  assert.match(indexHtml, /<link rel="icon" type="image\/png" href="\/favicon\.png\?v=20260727">/);
  assert.ok(statSync(new URL("../src/app/small-window-ui/favicon.png", import.meta.url)).size > 0);
  assert.doesNotMatch(indexHtml, />TFTAgent</);
  assert.match(indexHtml, /id="app-shell"/);
  assert.match(indexHtml, /id="title-bar"/);
  assert.match(indexHtml, /id="conversation-pane"/);
  assert.match(indexHtml, /class="conversation" id="result"/);
  assert.match(indexHtml, /id="result-pane"/);
  assert.match(indexHtml, /id="result-content"/);
  assert.doesNotMatch(indexHtml, /id="column-resizer"/);
  assert.match(indexHtml, /id="settings-panel"/);
  assert.match(indexHtml, /class="resize-grip"/);
  assert.match(appJs, /AppShell/);
  assert.match(appJs, /TitleBar/);
  assert.match(appJs, /ConversationPane/);
  assert.match(appJs, /Composer/);
  assert.match(appJs, /ResultPane/);
  assert.match(resultPane, /class RecommendationResult/);
  assert.match(resultPane, /class ItemRankingResult/);
  assert.match(resultPane, /class CompRankingResult/);
  assert.match(conversation, /class ConversationPane/);
  assert.match(conversation, /class Composer/);
});

test("season switching is server-validated, conversation-isolated, and theme-driven", () => {
  assert.match(indexHtml, /id="season-context-select"/);
  assert.match(indexHtml, /id="season-context-summary"/);
  assert.match(indexHtml, /data-season-subtitle-separator/);
  assert.match(appJs, /seasonSubtitleForSummary/);
  assert.match(styles, /\.season-context-control/);
  assert.match(appJs, /fetch\("\/api\/season-contexts"\)/);
  assert.match(appJs, /fetch\("\/api\/season-contexts\/select"/);
  assert.match(appJs, /seasonContextId: state\.seasonContextId/);
  assert.match(appJs, /resetConversation\(\{ previousSeasonContextId/);
  assert.match(appJs, /seasonContextId: previousSeasonContextId/);
  assert.doesNotMatch(appJs, /document\.title\s*=/);
  assert.match(indexHtml, /<title>TFTClarity｜云顶之弈 AI数据检索<\/title>/);
  assert.match(appJs, /shellEl\.style\.setProperty\("--wallpaper-accent"/);
  assert.match(appJs, /shellEl\.dataset\.seasonTheme = context\.themeId/);
  assert.match(appJs, /context\.selectable \|\| context\.themePreview/);
  assert.match(appJs, /!requested\?\.selectable && !requested\?\.themePreview/);
  assert.match(appJs, /option\.disabled = !context\.selectable/);
  assert.match(appJs, /theme\?\.patchNoteVersion/);
  assert.match(wallpaperController, /setSeason\(seasonId, defaultWallpaperId/);
  assert.match(wallpaperController, /localStorage\.setItem\(`\$\{WALLPAPER_ID_STORAGE_KEY\}\.\$\{this\.seasonId\}`/);
  assert.match(wallpaperCatalog, /"set-18-pbe"/);
  assert.match(wallpaperCatalog, /set18-verdant-realm/);
  assert.match(styles, /\.shell\[data-season-theme="set18"\]/);
  assert.ok(statSync(new URL("../src/app/small-window-ui/assets/wallpapers/set-18/verdant-realm.jpg", import.meta.url)).size > 100_000);
  assert.match(i18n, /seasonComingSoonStatus/);
  assert.match(i18n, /seasonArchivedStatus/);
  assert.match(i18n, /seasonRevivalStatus/);
  assert.match(indexHtml, /id="season-context-notice-close"/);
  assert.match(appJs, /sessionStorage\.setItem\(`\$\{SEASON_NOTICE_DISMISSED_STORAGE_KEY\}\.\$\{seasonContextId\}`/);
  assert.match(appJs, /seasonContextNoticeClose\?\.addEventListener\("click"/);
  assert.match(i18n, /closeSeasonNotice/);
});

test("welcome recommendations and searchable tool library reuse deterministic quick tasks", () => {
  assert.match(indexHtml, /class="quick-tasks"/);
  assert.match(indexHtml, /data-open-tools="all"/);
  assert.match(indexHtml, /data-open-tools="favorites"/);
  assert.match(indexHtml, /<dialog id="tool-library"/);
  assert.match(indexHtml, /type="search"/);
  assert.match(ui("quick-tool-library.js"), /data-tool-category=/);
  assert.match(ui("quick-tool-library.js"), /data-favorite-tool=/);
  assert.match(ui("quick-tool-library.js"), /data-shuffle-tools/);
  assert.match(ui("quick-tool-library.js"), /dialog\.showModal\(\)/);
  assert.match(appJs, /const QUICK_TASK_CATEGORIES/);
  assert.match(appJs, /const QUICK_TASKS/);
  assert.equal((appJs.match(/category: "comps"/g) ?? []).length, 3);
  assert.match(appJs, /id: "comp-rankings"/);
  assert.match(appJs, /id: "comp-trends"/);
  assert.match(appJs, /id: "hero-comps"/);
  assert.match(appJs, /formFields: \["champion"\]/);
  assert.match(appJs, /queryTemplateKey: "quickTaskBuildTemplate"/);
  assert.match(appJs, /formFields: \["champion", "item1", "item2Optional"\]/);
  assert.match(appJs, /optionalQueryTemplateKey: "quickTaskCompletionWithSecondTemplate"/);
  assert.match(appJs, /formFields: \["champion", "itemCategory"\]/);
  assert.match(i18n, /quickTaskPerformanceTitle: "单装备排行榜"/);
  assert.match(i18n, /quickFieldItemCategoryPlaceholder: "输入神器、普通或纹章"/);
  assert.match(appJs, /formFields: \["champion", "comparisonItem1", "item2"\]/);
  assert.match(appJs, /queryTemplateKey: "quickTaskCarriersTemplate"/);
  assert.match(indexHtml, /id="quick-task-form"/);
  assert.match(indexHtml, /id="quick-task-fields"/);
  assert.doesNotMatch(indexHtml, /quick-task-supplemental/);
  assert.doesNotMatch(appJs, /quickTaskSupplemental/);
  assert.doesNotMatch(i18n, /quickFieldSupplemental/);
  assert.match(appJs, /function openQuickTaskForm\(task\)/);
  assert.match(appJs, /function submitQuickTaskForm\(\)/);
  assert.match(appJs, /startNewTask: true/);
  assert.doesNotMatch(appJs, /unresolvedQuickTaskPlaceholder/);
  assert.doesNotMatch(i18n, /【英雄名称】|\[champion name\]/);
  assert.match(i18n, /quickTaskCompletionTitle: "条件查询"/);
  assert.match(i18n, /quickTaskCarriersTitle: "神器\/装备定阵"/);
  assert.doesNotMatch(i18n, /霞|Xayah/);
  assert.match(appJs, /quickTasksHtml/);
  assert.match(appJs, /button\[data-quick-task\]/);
  assert.doesNotMatch(appJs, /collapseQuickTaskCategories\(quickTaskButton\.closest\("\.quick-tasks"\)\)/);
  assert.doesNotMatch(indexHtml, /class="composer-feature-shortcuts"/);
  assert.match(appJs, /const NATURAL_LANGUAGE_QUICK_TASK_RULES/);
  assert.match(appJs, /function naturalLanguageQuickTaskId\(input\)/);
  assert.match(appJs, /async function routeNaturalLanguageQuickTask\(input\)/);
  assert.match(appJs, /routeNaturalLanguageQuickTask\(queryInput\.value\)/);
  assert.doesNotMatch(appJs, /id: "opgg-personal-review"/);
  assert.doesNotMatch(appJs, /id: "opgg-pro-trends"/);
  assert.doesNotMatch(appJs, /id: "opgg-pro-teaching"/);
  assert.match(appJs, /id: "patch-notes"[\s\S]*\\u66f4\\u65b0\\u516c\\u544a/);
  assert.match(i18n, /quickCategoryNewsTitle: "版本更新"/);
  assert.match(appJs, /async function launchQuickTask\(quickTaskTarget\)/);
  assert.match(appJs, /QUICK_TASKS\.find/);
  assert.match(appJs, /queryInput\.value = quickTask\.query/);
  assert.match(appJs, /structuredQuickTask\(quickTask\)/);
  assert.match(appJs, /schemaVersion: "quick-task\.v1"/);
  assert.match(appJs, /locale: getLocale\(\)/);
  assert.match(appJs, /operation: "unit_build_rankings"/);
  assert.match(appJs, /quickTask: state\.lastQuickTask/);
  assert.match(i18n, /welcome: "使用工具查询通常更快，也可以直接用自然语言提问。"/);
  assert.match(i18n, /newConversation: "使用工具查询通常更快，也可以直接用自然语言提问。"/);
  assert.match(appJs, /startNewTask: true/);
  assert.match(appJs, /state\.lastDisplayInput/);
  assert.match(appJs, /renderPatchNote/);
  assert.match(patchNotes, /CURRENT_PATCH_VERSION = "18\.7"/);
  assert.match(patchNotes, /2026-10-20T18:00:00\.000Z/);
  assert.match(patchNotes, /teamfight-tactics-patch-18-5/);
  assert.match(patchNotes, /teamfighttactics\.leagueoflegends\.com/);
  assert.match(styles, /\.patch-note-grid/);
  assert.match(styles, /\.patch-note-source/);
  assert.match(styles, /\.quick-category-grid/);
  assert.match(styles, /\.quick-category-card/);
  assert.match(styles, /\.quick-task-panel/);
  assert.match(styles, /\.quick-task-card/);
  assert.match(styles, /\.quick-task-form/);
  assert.match(styles, /min-height: 54px/);
  assert.match(styles, /var\(--wallpaper-accent\)/);
  assert.match(styles, /\.composer-actions \.send-button[\s\S]*var\(--wallpaper-accent\)[\s\S]*var\(--wallpaper-accent-secondary\)/);
  assert.match(styles, /\.conversation-pane[\s\S]*border-right: 1px solid color-mix\(in srgb, var\(--wallpaper-accent\) 18%, transparent\)/);
  assert.match(styles, /\.topbar[\s\S]*color-mix\(in srgb, var\(--wallpaper-accent\)[\s\S]*var\(--wallpaper-accent-secondary\)/);
  assert.match(wallpaperCatalog, /accentSecondary/);
  assert.match(wallpaperController, /--wallpaper-accent-secondary/);
});

test("first-use onboarding is dismissible, replayable, and remembers terminal state", () => {
  const source = ui("onboarding-tour.js");
  const css = ui("onboarding-tour.css");
  assert.match(indexHtml, /id="onboarding-tour"/);
  assert.match(indexHtml, /id="restart-onboarding-button"/);
  assert.match(indexHtml, /data-onboarding-action="dismiss"/);
  assert.match(source, /event\.key === "Escape"/);
  assert.match(source, /#tool-menu-toggle/);
  assert.match(source, /data-open-tools="all"/);
  assert.match(source, /data-open-tools="favorites"/);
  assert.match(source, /#query-input/);
  assert.match(appJs, /onboardingTour\.startIfNeeded\(\)/);
  assert.match(appJs, /onboardingTour\.start\(\{ force: true \}\)/);
  assert.doesNotMatch(css, /backdrop-filter:\s*blur/u);
  assert.equal(normalizeOnboardingState(null), null);
  assert.equal(normalizeOnboardingState("not-json"), null);
  assert.equal(normalizeOnboardingState(JSON.stringify({ version: 2, status: "completed" })), null);
  assert.deepEqual(normalizeOnboardingState(JSON.stringify({ version: 1, status: "dismissed" })), { version: 1, status: "dismissed" });
  const values = new Map();
  const storage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
  assert.equal(readOnboardingState(storage), null);
  assert.equal(writeOnboardingState(storage, "completed"), true);
  assert.ok(values.has(ONBOARDING_STORAGE_KEY));
  assert.deepEqual(readOnboardingState(storage), { version: 1, status: "completed" });
});

test("voice input appends editable transcripts and exposes listening state without auto-submitting", () => {
  class FakeElement extends EventTarget {
    constructor() {
      super();
      this.attributes = new Map();
      this.classList = { toggle() {} };
      this.hidden = true;
      this.textContent = "";
      this.title = "";
      this.value = "";
      this.form = new EventTarget();
    }
    setAttribute(name, value) { this.attributes.set(name, String(value)); }
  }
  class FakeRecognition {
    static current = null;
    constructor() { FakeRecognition.current = this; }
    start() { this.onstart(); }
    stop() { this.onend(); }
    abort() { this.onend(); }
    result(transcript, isFinal = false) {
      const entry = [{ transcript }];
      entry.isFinal = isFinal;
      this.onresult({ results: [entry] });
    }
  }
  const button = new FakeElement();
  const input = new FakeElement();
  const status = new FakeElement();
  input.value = "帮我分析";
  const copy = {
    voiceStart: "语音输入", voiceStop: "停止语音输入", voiceUnsupported: "不支持",
    voiceRequestingPermission: "请求权限", voiceListening: "正在聆听", voiceStopped: "已停止"
  };
  const controller = createVoiceInput({ button, input, status, t: key => copy[key] ?? key, getLocale: () => "zh-CN", RecognitionConstructor: FakeRecognition });
  let submitted = false;
  input.form.addEventListener("submit", () => { submitted = true; });
  button.dispatchEvent(new Event("click"));
  assert.equal(controller.active, true);
  assert.equal(FakeRecognition.current.lang, "zh-CN");
  assert.equal(FakeRecognition.current.continuous, true);
  assert.equal(FakeRecognition.current.interimResults, true);
  assert.equal(button.attributes.get("aria-pressed"), "true");
  FakeRecognition.current.result("厄斐琉斯怎么出装", true);
  assert.equal(input.value, "帮我分析厄斐琉斯怎么出装");
  assert.equal(submitted, false);
  button.dispatchEvent(new Event("click"));
  assert.equal(controller.active, false);
  assert.equal(button.attributes.get("aria-pressed"), "false");
  assert.equal(appendVoiceTranscript("compare these", "items"), "compare these items");
  assert.equal(appendVoiceTranscript("分析", "阵容"), "分析阵容");
  assert.match(indexHtml, /id="voice-input-button"[\s\S]*?<svg/u);
  assert.match(indexHtml, /id="voice-input-status"[^>]*aria-live="polite"/u);
  assert.match(ui("quick-tools.css"), /\.voice-input-button\.is-listening/u);
  assert.doesNotMatch(ui("voice-input.js"), /requestSubmit|\.submit\(/u);
});

function toolPreferenceFixture(initial = null) {
  let time = new Date(2026, 7, 20, 12).getTime();
  const values = new Map(initial ? [[QUICK_TOOL_STORAGE_KEY, JSON.stringify(initial)]] : []);
  const storage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
  const preferences = createToolPreferences({ ids: ["comp-trends", "unit-build", "patch-notes"], storage: () => storage, now: () => time });
  return { preferences, values, storage, now: () => time, advance: days => { time += days * 86_400_000; } };
}

test("tool favorites are manual, deduplicated, validated, and survive reload", () => {
  const f = toolPreferenceFixture();
  for (let i = 0; i < 5; i++) f.preferences.recordUse("comp-trends");
  assert.deepEqual(f.preferences.snapshot().favorites, []);
  f.preferences.toggleFavorite("comp-trends");
  f.preferences.toggleFavorite("unknown");
  const restored = createToolPreferences({ ids: ["comp-trends", "unit-build", "patch-notes"], storage: () => f.storage, now: f.now });
  assert.deepEqual(restored.snapshot().favorites, ["comp-trends"]);
  restored.toggleFavorite("comp-trends");
  assert.deepEqual(f.preferences.snapshot().favorites, []);
  const normalized = normalizeToolPreferences({ favorites: ["comp-trends", "comp-trends", "removed"] }, ["comp-trends"], f.now());
  assert.deepEqual(normalized.favorites, ["comp-trends"]);
  assert.equal(JSON.stringify(f.preferences.snapshot()).includes("query"), false);
});

test("hiding chat recommendations persists independently of favorites and usage and can be undone", () => {
  const f = toolPreferenceFixture();
  assert.equal(f.preferences.snapshot().recommendationsHidden, false);
  f.preferences.toggleFavorite("comp-trends");
  f.preferences.recordUse("comp-trends");
  const before = f.preferences.snapshot();
  f.preferences.setRecommendationsHidden(true);
  const restored = createToolPreferences({ ids: ["comp-trends", "unit-build", "patch-notes"], storage: () => f.storage, now: f.now });
  assert.equal(restored.snapshot().recommendationsHidden, true);
  assert.deepEqual(restored.snapshot().favorites, before.favorites);
  assert.deepEqual(restored.snapshot().tools, before.tools);
  restored.setRecommendationsHidden(false);
  assert.equal(f.preferences.snapshot().recommendationsHidden, false);
  assert.equal(normalizeToolPreferences({ recommendationsHidden: "true" }, []).recommendationsHidden, false);
});

test("favorite reminders require three uses across two days and share a 24 hour cooldown", () => {
  const f = toolPreferenceFixture();
  f.preferences.recordUse("comp-trends");
  f.preferences.recordUse("comp-trends");
  assert.equal(f.preferences.claimReminder("comp-trends"), false);
  f.preferences.recordUse("comp-trends");
  assert.equal(f.preferences.claimReminder("comp-trends"), false);
  f.preferences.recordUse("unit-build");
  f.advance(1);
  f.preferences.recordUse("comp-trends");
  assert.equal(f.preferences.claimReminder("comp-trends"), true);
  f.preferences.recordUse("unit-build");
  f.preferences.recordUse("unit-build");
  assert.equal(f.preferences.claimReminder("unit-build"), false);
  f.advance(1);
  assert.equal(f.preferences.claimReminder("unit-build"), true);
  assert.deepEqual(f.preferences.snapshot().favorites, []);
});

test("favorite reminder snooze, permanent opt-out, saved tools and rolling expiry are respected", () => {
  const f = toolPreferenceFixture();
  const use = id => { f.preferences.recordUse(id); f.preferences.recordUse(id); };
  ["comp-trends", "unit-build", "patch-notes"].forEach(use);
  f.advance(1);
  ["comp-trends", "unit-build", "patch-notes"].forEach(use);
  f.preferences.dismissReminder("comp-trends");
  f.preferences.dismissReminder("unit-build", true);
  f.preferences.toggleFavorite("patch-notes");
  for (const id of ["comp-trends", "unit-build", "patch-notes"]) assert.equal(f.preferences.claimReminder(id), false);
  f.advance(6);
  use("comp-trends");
  assert.equal(f.preferences.claimReminder("comp-trends"), false);
  f.advance(1);
  use("comp-trends");
  assert.equal(f.preferences.claimReminder("comp-trends"), true);
  assert.equal(f.preferences.claimReminder("unit-build"), false);
  f.advance(8);
  assert.deepEqual(f.preferences.snapshot().tools["comp-trends"].days, {});
  use("comp-trends");
  assert.equal(f.preferences.claimReminder("comp-trends"), false);
  assert.deepEqual(f.preferences.snapshot().favorites, ["patch-notes"]);
});

test("tool storage tolerates corrupt or blocked storage and never loses session favorites", () => {
  for (const storage of [() => { throw Error("denied"); }, () => ({ getItem: () => "{broken", setItem: () => { throw Error("quota"); } })]) {
    const preferences = createToolPreferences({ ids: ["comp-trends"], storage });
    assert.doesNotThrow(() => preferences.snapshot());
    assert.equal(preferences.toggleFavorite("comp-trends").persistent, false);
    assert.deepEqual(preferences.snapshot().favorites, ["comp-trends"]);
    preferences.recordUse("comp-trends");
    assert.deepEqual(preferences.snapshot().favorites, ["comp-trends"]);
  }
  const f = toolPreferenceFixture();
  f.preferences.toggleFavorite("comp-trends");
  f.values.clear();
  assert.deepEqual(f.preferences.snapshot().favorites, []);
});

test("random recommendations are unique, rotate on demand and mix in personal shortcuts", () => {
  const tasks = Array.from({ length: 8 }, (_, index) => ({ id: `tool-${index}`, query: "sample" }));
  const preferences = normalizeToolPreferences({ favorites: ["tool-3"] }, tasks.map(task => task.id));
  const first = recommendQuickTools([...tasks, tasks[0], { id: "disabled" }], preferences, { random: () => .4 });
  assert.equal(first.length, 4);
  assert.equal(new Set(first).size, 4);
  assert.ok(first.includes("tool-3"));
  const next = recommendQuickTools(tasks, preferences, { previous: first, random: () => .4 });
  assert.equal(next.some(id => first.includes(id)), false);
  assert.deepEqual(recommendQuickTools([], preferences), []);
  assert.deepEqual(recommendQuickTools([tasks[0]], preferences), ["tool-0"]);
  assert.equal(recommendQuickTools(tasks, preferences).every(id => tasks.some(task => task.id === id)), true);
});

test("shortcut usage only counts fresh successful submissions, not refreshes or form opening", () => {
  const formOpen = appJs.slice(appJs.indexOf("function openQuickTaskForm("), appJs.indexOf("function quickTaskQuery("));
  assert.doesNotMatch(formOpen, /recordUse/);
  assert.match(appJs, /if \(!response\.ok \|\| !data\.ok\) throw[^\n]+\n\s*if \(!reuseLastInput && quickTask && !data\.clarification\?\.needsClarification\) quickToolLibrary\.recordUse\(quickTask\.id\)/);
});

test("compact chat recommendations preserve complete tool names without large descriptions", () => {
  const source = ui("quick-tool-library.js");
  const task = { id: "comp-trends", query: "趋势", titleKey: "title", bodyKey: "body", exampleKey: "example", icon: "" };
  const copy = { title: "阵容趋势", body: "查看阵容上升、下降与选择率", example: "示例：当前版本哪些阵容在上升？" };
  const scope = vm.createContext({
    t: key => copy[key] ?? key, escape: value => String(value),
    preferences: { snapshot: () => ({ favorites: [] }) },
    tasks: () => [task], recommendQuickTools: () => [task.id],
    recommendedIds: [], isRunning: () => false
  });
  vm.runInContext(source.slice(source.indexOf("  function favoriteButton("), source.indexOf("  function renderLibrary(")), scope);
  const compact = scope.welcomeHtml();
  const full = scope.card(task);
  assert.match(compact, /<strong>阵容趋势<\/strong>/);
  assert.match(full, /<strong>阵容趋势<\/strong>/);
  assert.doesNotMatch(compact, /查看阵容上升|示例：|quick-task-icon/);
  assert.match(full, /查看阵容上升、下降与选择率/);
  assert.match(compact, /data-favorite-tool="comp-trends"/);
  assert.equal((compact.match(/data-quick-task="comp-trends"/g) ?? []).length, 1);
  assert.match(compact, /data-hide-recommendations/);
  scope.preferences.snapshot = () => ({ favorites: [], recommendationsHidden: true });
  const hidden = scope.welcomeHtml();
  assert.match(hidden, /hidden/);
  assert.doesNotMatch(hidden, /data-quick-task|data-shuffle-tools/);
});

test("composer plus menu opens, supports keyboard navigation and dismisses accessibly", () => {
  const rootEvents = new Map();
  const buttonEvents = new Map();
  const attributes = new Map();
  const root = { activeElement: null, addEventListener: (type, handler) => rootEvents.set(type, handler) };
  const button = { addEventListener: (type, handler) => buttonEvents.set(type, handler), setAttribute: (key, value) => attributes.set(key, value), focus: () => { root.activeElement = button; }, click: () => buttonEvents.get("click")() };
  let activations = 0;
  const entries = Array.from({ length: 2 }, () => { const item = { focus: () => { root.activeElement = item; }, click: () => { activations++; } }; return item; });
  const menu = { hidden: true, querySelectorAll: () => entries };
  const anchor = { contains: target => target === button || entries.includes(target) };
  const controller = setupToolMenu({ button, menu, anchor, root });
  const key = value => rootEvents.get("keydown")({ key: value, target: root.activeElement, preventDefault() {} });
  buttonEvents.get("click")();
  assert.equal(menu.hidden, false);
  assert.equal(attributes.get("aria-expanded"), "true");
  assert.equal(root.activeElement, entries[0]);
  key("ArrowDown");
  assert.equal(root.activeElement, entries[1]);
  key("ArrowDown");
  assert.equal(root.activeElement, entries[0]);
  key("End");
  assert.equal(root.activeElement, entries[1]);
  key("Enter");
  key(" ");
  assert.equal(activations, 2);
  key("Escape");
  assert.equal(menu.hidden, true);
  assert.equal(attributes.get("aria-expanded"), "false");
  assert.equal(root.activeElement, button);
  buttonEvents.get("keydown")({ key: "ArrowUp", preventDefault() {}, stopPropagation() {} });
  assert.equal(root.activeElement, entries[1]);
  key("Tab");
  assert.equal(menu.hidden, true);
  buttonEvents.get("click")();
  rootEvents.get("pointerdown")({ target: {} });
  assert.equal(menu.hidden, true);
  buttonEvents.get("click")();
  controller.close({ restoreFocus: true });
  assert.equal(root.activeElement, button);
  assert.equal(menu.hidden, true);
  assert.match(indexHtml, /class="composer-entry"[\s\S]*id="tool-menu-toggle"[\s\S]*role="menu"[\s\S]*id="query-input"/);
  assert.doesNotMatch(indexHtml, /class="tool-launcher"/);
});

test("react clarification and post-answer guidance stay visible and continue immediately", () => {
  assert.match(appJs, /payload\.status === "clarification_required"/);
  assert.match(appJs, /data\?\.clarification\?\.needsClarification\) \{/);
  assert.match(appJs, /data\?\.agentSuggestedActions\?\.actions\?\.length/);
  assert.match(appJs, /function openSuggestedCompDetail\(action, responseId = ""\)/);
  assert.match(appJs, /data-agent-action-type="comp_detail"/);
  assert.match(appJs, /data-agent-action-type="partner_unit"/);
  assert.match(appJs, /data-suggested-all-comps=/);
  assert.match(appJs, /data-agent-action-index/);
  assert.match(styles, /\.agent-action-comp/);
  assert.match(styles, /\.agent-action-partner/);
  assert.match(styles, /\.agent-suggested-actions/);
  assert.match(appJs, /queryInput\.value = suggestion;[\s\S]*setMobileView\("chat"\);[\s\S]*await requestRecommendation\(false\);/);
});

test("Bilibili video cards omit cross-ecosystem labels and internal detail failures", () => {
  assert.doesNotMatch(appJs, /双端通用|Works in both/u);
  assert.doesNotMatch(appJs, /详情暂不可用|Details unavailable/u);
  assert.doesNotMatch(appJs, /detailFailureCode|detailRestricted|detailTimeout|detailFallback/u);
  assert.match(appJs, /group\.ecosystem === "cross_ecosystem" \? ""/u);
});

test("feature-flagged chat routing keeps quick tools on recommend and normal chat on ReAct", () => {
  assert.match(appJs, /state\.runtimeStatus\?\.routing\?\.reactChatEnabled/);
  assert.match(appJs, /state\.lastQuickTask \|\| !reactChatEnabled/);
  assert.match(appJs, /"\/api\/recommend\/stream"/);
  assert.match(appJs, /"\/api\/react-chat\/stream"/);
  assert.match(appJs, /conversationId: state\.conversationId/);
  assert.match(appJs, /seasonContextId: state\.seasonContextId/);
  assert.match(appJs, /locale: getLocale\(\)/);
  assert.match(appJs, /messages: reactChatMessages\(\)/);
  assert.match(appJs, /event\.type === "diagnostic"/);
});

test("natural-language item carrier evidence renders rankings with official item details", () => {
  assert.match(appJs, /"item_carrier_rankings"/u);
  assert.match(appJs, /data-carrier-item-detail/u);
  assert.match(appJs, /value\?\.type === "item_details"/u);
  assert.match(appJs, /itemDetail/u);
});

test("natural-language tools preserve deterministic equipment, detail, and composition-change result cards", () => {
  assert.match(appJs, /"unit_item_rankings"/u);
  assert.match(appJs, /"unit_item_comparison"/u);
  assert.match(appJs, /"unit_details"/u);
  assert.match(appJs, /"item_details"/u);
  assert.match(appJs, /"trait_details"/u);
  assert.match(appJs, /function normalizeReactOfficialDetail/u);
  assert.match(appJs, /function renderCompositionChangeEvaluation/u);
  assert.match(appJs, /"composition_change_evaluation"/u);
  assert.match(styles, /\.composition-change-members/u);
  assert.match(styles, /\.composition-trait-delta/u);
  assert.match(appJs, /function comparisonItemDetail/u);
  assert.match(appJs, /entry\?\.detail/u);
  assert.match(appJs, /comparisonDetails/u);
  assert.match(appJs, /hydratedDisplayValue/u);
  assert.match(styles, /\.comparison-item-detail/u);
});

test("Pool dashboards can stream an AI explanation into chat without replacing the dashboard", () => {
  assert.match(opggPanel, /data-opgg-action="pool-ai-explain"/);
  assert.match(opggPanel, /tft:request-pool-analysis/);
  assert.match(opggPanel, /kind: "single_pool"/);
  assert.match(opggPanel, /kind: "pool_comparison"/);
  assert.match(appJs, /analysisContext: state\.activeAnalysisContext/);
  assert.match(appJs, /preserveResultPane/);
  assert.match(appJs, /conclusionRichTextHtml\(answer\)/);
  assert.match(appJs, /tft:request-pool-analysis/);
  assert.match(opggStyles, /\.opgg-page-actions/);
});

test("OP.GG review views use the result pane and preserve navigation context", () => {
  assert.match(opggPanel, /const resultEl = el\("result-content"\)/u);
  assert.doesNotMatch(opggPanel, /const resultEl = el\("result"\)/u);
  assert.match(opggPanel, /backLink\("返回选手", "player", \{ player: state\.playerId \}\)/u);
  assert.match(opggPanel, /unit\.displayName \?\? unit\.characterId/u);
  assert.match(opggPanel, /费用未知/u);
  assert.doesNotMatch(opggPanel, /trait\.numUnits \?\? "\?"/u);
  assert.match(opggPanel, /itemDisplayNames/u);
  assert.doesNotMatch(opggPanel, /<option value="kr">/u);
  assert.doesNotMatch(opggPanel, /OP\.GG 风格评论/u);
  assert.match(opggPanel, /AI 正在分析对局风格/u);
  assert.match(opggPanel, /AI 智能复盘/u);
  assert.match(opggPanel, /unitBoardHtml/u);
  assert.match(opggPanel, /observedEighthRate/u);
  assert.match(opggPanel, /pool: PERSONAL_POOL/u);
  assert.match(opggPanel, /cancel-teaching/u);
});

test("assistant messages use the Tangyuan penguin brand mark", () => {
  assert.match(indexHtml, /class="assistant-avatar"[^>]*><img src="\/favicon\.png\?v=20260727"/u);
  assert.match(conversation, /class="assistant-avatar"[^>]*><img src="\/favicon\.png\?v=20260727"/u);
  assert.match(styles, /\.assistant-avatar img \{/u);
});

test("mobile result toolbar uses one consistent control system", () => {
  assert.match(indexHtml, /class="result-heading-main"/u);
  assert.match(styles, /\.language-toggle\.top-language-toggle \{ display: none; \}/u);
  assert.match(styles, /\.mobile-result-back, \.result-heading \.subtle-button \{[^}]*height: 38px[^}]*border-radius: 11px/u);
});

test("composer keeps one refresh action and a distinct accessible clear action", () => {
  assert.doesNotMatch(indexHtml, /id="retry-button"/u);
  assert.match(indexHtml, /id="refresh-button"[^>]*data-i18n-aria="refreshTitle"[\s\S]*?<svg class="compact-action-icon"/u);
  assert.match(indexHtml, /id="clear-button"[^>]*data-i18n-aria="clearTitle"[\s\S]*?<svg class="compact-action-icon"/u);
  assert.doesNotMatch(appJs, /querySelector\("#retry-button"\)/u);
  assert.doesNotMatch(indexHtml, /id="clear-button"[^>]*>[\s\S]*?⌫/u);
  assert.match(styles, /\.compact-action-icon \{[^}]*stroke-width: 2/u);
  assert.match(styles, /#refresh-button:not\(:disabled\)/u);
  assert.match(styles, /#clear-button \{/u);
});

test("mobile special-item questions receive a query-specific chat conclusion", () => {
  assert.match(appJs, /function isSpecialItemRanking\(data\)/u);
  assert.match(appJs, /function specialItemRankingConclusionText\(data\)/u);
  assert.match(appJs, /chatCoreConclusionText\(data\)/u);
  assert.match(i18n, /chatSpecialRankingWithItems/u);
  assert.match(i18n, /特殊装备按样本等级与表现分展示/u);
});

test("equipment chat conclusions show deterministic core item icons", () => {
  assert.match(appJs, /function chatCoreItemsHtml\(data\)/u);
  assert.match(appJs, /summary\?\.items \?\? \[\]/u);
  assert.match(appJs, /typeof item !== "object" \|\| !item\.iconUrl/u);
  assert.match(appJs, /data-chat-core-items/u);
  assert.match(appJs, /assetThumb\(item\.iconUrl, label, "chat-core-item-icon"/u);
  assert.match(styles, /\.chat-core-item-icon \{[^}]*width: 20px;[^}]*height: 20px/u);
  assert.match(styles, /\.chat-core-item \{[^}]*display: inline-flex/u);
});

test("public UI exposes a visible, localized Riot fan-project notice", () => {
  assert.match(indexHtml, /class="site-legal-footer"/);
  assert.match(indexHtml, /class="settings-section legal-notice"/);
  assert.match(indexHtml, /tftclarity isn't endorsed by Riot Games/);
  assert.match(indexHtml, /https:\/\/www\.riotgames\.com\/en\/legal/);
  assert.match(indexHtml, /https:\/\/developer\.riotgames\.com\/policies\/general/);
  assert.match(i18n, /legalNoticeSummary/);
  assert.match(i18n, /legalFooterSummary/);
  assert.match(styles, /\.site-legal-footer/);
  assert.match(styles, /\.legal-notice/);
});

test("public legal pages and persistent Riot notice are visible and linked", () => {
  assert.match(indexHtml, /class="site-legal-footer"/);
  assert.match(indexHtml, /href="\/privacy"/);
  assert.match(indexHtml, /href="\/terms"/);
  assert.match(indexHtml, /tftclarity isn't endorsed by Riot Games/);
  assert.match(privacyHtml, /<h1>Privacy Policy<\/h1>/);
  assert.match(privacyHtml, /tft_visitor/);
  assert.match(privacyHtml, /up to 30 days/);
  assert.match(privacyHtml, /mailto:tftclarity@outlook\.com/);
  assert.match(termsHtml, /<h1>Terms of Service<\/h1>/);
  assert.match(termsHtml, /Game-integrity boundaries/);
  assert.match(termsHtml, /does not currently use Riot Sign On/);
  assert.match(termsHtml, /mailto:tftclarity@outlook\.com/);
  assert.doesNotMatch(`${privacyHtml}\n${termsHtml}`, /longyuyanchen@(qq|gmail)\.com/);
  assert.match(legalCss, /@media \(max-width: 620px\)/);
});

test("small-window maintenance exposes a separate filterable item catalog audit", () => {
  assert.match(indexHtml, /id="open-item-audit-button"/);
  assert.match(indexHtml, /id="item-audit-panel"/);
  assert.match(indexHtml, /id="item-audit-query"/);
  assert.match(indexHtml, /id="item-audit-patch"/);
  assert.match(indexHtml, /id="item-audit-source"/);
  assert.match(indexHtml, /id="item-audit-category"/);
  assert.match(indexHtml, /id="item-audit-status"/);
  assert.match(indexHtml, /id="item-audit-availability"/);
  assert.match(indexHtml, /id="item-audit-issues"/);
  assert.match(indexHtml, /id="item-audit-export-json"/);
  assert.match(indexHtml, /id="item-audit-export-csv"/);
  assert.match(appJs, /\/api\/item-catalog-audit/);
  assert.match(appJs, /loadItemAudit\(\{ refresh: true \}\)/);
  assert.match(appJs, /appShell\.settings\.setOpen\(false\)/);
  assert.doesNotMatch(appJs, /setSettingsOpen\(/);
  assert.match(appJs, /metric\(t\("winShort"\)/);
  assert.match(appJs, /renderItemAudit/);
  assert.match(appJs, /downloadText/);
  assert.match(styles, /\.maintenance-panel/);
  assert.match(styles, /\.audit-row/);
  assert.match(styles, /overflow-wrap: anywhere/);
  assert.match(styles, /@media \(max-width: 400px\)/);
});

test("small-window clarification renders actionable entity candidates", () => {
  assert.match(appJs, /renderEntityCandidates/);
  assert.match(appJs, /data-candidate-action="query"/);
  assert.match(appJs, /data-candidate-action="save"/);
  assert.match(appJs, /saveEntityCandidate/);
  assert.match(appJs, /\/api\/feedback/);
  assert.match(appJs, /feedbackType: "alias_candidate"/);
  assert.match(appJs, /state\.lastEntityCandidates/);
  assert.match(appJs, /escapeHtml\(data\.clarification\.question\)/);
  assert.match(styles, /\.entity-candidates/);
  assert.match(styles, /\.candidate-row/);
  assert.match(styles, /\.candidate-actions/);
});

test("system interactions render inline without a details button or evidence panel", () => {
  assert.match(appJs, /function systemInteractionAnswerHtml\(data\)/);
  assert.match(appJs, /data\?\.type === "system_interaction"/);
  assert.match(appJs, /function renderSystemInteractionResult\(data\)/);
  assert.match(appJs, /if \(data\.type === "system_interaction"\) renderSystemInteractionResult\(data\)/);
  assert.match(styles, /\.system-interaction-answer/);
  assert.match(styles, /\.system-interaction-card/);
  assert.match(appJs, /if \(!evidence\.length\) return ""/);
});

test("responsive layout supports three, two, single, and compact modes without a 460px cap", () => {
  assert.doesNotMatch(styles, /width:\s*min\(100%,\s*460px\)/);
  assert.match(styles, /grid-template-columns:\s*clamp\(320px, var\(--conversation-width\), 520px\) minmax\(360px, 1fr\)/);
  assert.match(styles, /@media \(max-width: 1099px\)/);
  assert.match(styles, /@media \(max-width: 759px\)/);
  assert.match(styles, /@media \(max-width: 519px\)/);
  assert.match(styles, /grid-template-columns:\s*repeat\(2, minmax\(0, 1fr\)\)/);
  assert.match(styles, /overflow-x:\s*hidden/);
  assert.doesNotMatch(appShell, /ColumnResizer/);
  assert.doesNotMatch(styles, /\.column-resizer/);
  assert.match(styles, /\.result-empty \.state-orbit \{[^}]*background: transparent/);
});

test("language switching uses independent dictionaries and does not issue API requests", () => {
  assert.match(indexHtml, /data-locale="zh-CN"/);
  assert.match(indexHtml, /data-locale="en-US"/);
  assert.match(i18n, /"zh-CN"/);
  assert.match(i18n, /"en-US"/);
  assert.match(i18n, /tftagent\.locale/);
  assert.match(i18n, /localizedName/);
  assert.match(i18n, /Intl\.NumberFormat/);
  assert.doesNotMatch(i18n, /fetch\(/);
  assert.match(appJs, /setLocale\(locale\)/);
  assert.match(appJs, /rerenderLocalizedState/);
  assert.match(appJs, /aria-label="\$\{escapeHtml\(t\("nextAction"\)\)\}"/);
});

test("small-window cards render the sample-risk marker", () => {
  assert.match(appJs, /card\.lowSample/);
  assert.match(appJs, /query\.excludedItemNames/);
  assert.match(appJs, /excludedSummary/);
  assert.match(styles, /\.risk/);
});

test("small-window defaults to an explained performance-role recommendation", () => {
  assert.match(indexHtml, /value="robust_first"[^>]*selected/);
  assert.match(appJs, /sort: "robust_first"/);
  assert.match(appJs, /card\.ranking\?\.method === "performance_role_v4"/);
  assert.match(appJs, /applicabilityRecommendation/);
  assert.match(i18n, /主流方案/);
  assert.match(i18n, /表现分/);
  assert.match(styles, /\.ranking-insight-badges/);
  assert.match(styles, /\.ranking-rationale/);
});

test("player pool UI supports 1-15 members, two pools, removal and comparison", () => {
  assert.match(opggPanel, /最多 2 组，每组最多 15 个角色/u);
  assert.match(opggPanel, /创建 Pool（需同时添加首个角色）/u);
  assert.match(opggPanel, /personal-remove/u);
  assert.match(opggPanel, /pool-remove-player/u);
  assert.doesNotMatch(opggPanel, /pool-import-seed/u);
  assert.doesNotMatch(opggPanel, /导入 pbeList/u);
  assert.match(opggPanel, /pool-compare/u);
  assert.match(opggPanel, /Pool 对比分析/u);
  assert.match(opggPanel, /开始对比两组 Pool/u);
  assert.match(opggPanel, /打开数据看板/u);
  assert.match(opggPanel, /对局加权 \+ 玩家等权/u);
  assert.match(opggPanel, /Pool 名称仅用于展示/u);
  assert.match(opggPanel, /禁止生成优劣/u);
  assert.match(opggPanel, /阵容偏好差异/u);
  assert.match(opggPanel, /使用率 × 前四率效果矩阵/u);
  assert.match(opggPanel, /opgg-compare-comp-card/u);
  assert.match(opggPanel, /代表棋盘/u);
  assert.match(opggPanel, /登顶率/u);
  assert.match(opggStyles, /\.opgg-dumbbell-chart/u);
  assert.match(opggStyles, /\.opgg-effect-matrix/u);
  assert.match(opggStyles, /\.opgg-compare-comp-card/u);
  assert.match(opggStyles, /\.opgg-pool-table/u);
  assert.match(opggStyles, /\.opgg-remove-button/u);
  assert.match(opggStyles, /\.opgg-pool-compare-entry/u);
  assert.match(opggStyles, /\.opgg-dashboard-chart-grid/u);
  assert.match(opggStyles, /\.opgg-single-usage-chart/u);
  assert.match(opggPanel, /阵容热度 × 前四率/u);
  assert.match(opggPanel, /阵容卡片/u);
  assert.match(opggPanel, /点击展开完整指标和代表棋盘/u);
});

test("personal account region is explicit and Riot tags are not used as server prefixes", () => {
  assert.match(opggPanel, /id="opgg-personal-environment"/u);
  assert.match(opggPanel, /<option value="pbe">PBE<\/option><option value="live">NA<\/option>/u);
  assert.match(opggPanel, /directPlayer = \{ gameName: name, tagLine: tag, environment: "pbe" \}/u);
  assert.doesNotMatch(opggPanel, /第一版仅支持 PBE数字 或 NA数字/u);
  assert.match(opggPanel, /directPlayerQuery/u);
  assert.match(opggPanel, /environment: directPlayer\.environment/u);
  assert.match(opggPanel, /region: environment === "pbe" \? "pbe" : "na"/u);
  assert.match(opggPanel, /data-opgg-action="personal-player"/u);
  assert.match(opggPanel, /personal-direct-teaching/u);
});

test("PBE review renders summary metrics, placement chart, comp aggregation, and expandable matches", () => {
  assert.match(opggPanel, /directReviewDashboardHtml/u);
  assert.match(opggPanel, /近期名次走势/u);
  assert.match(opggPanel, /阵容聚合表现/u);
  assert.match(opggPanel, /逐场阵容与要点/u);
  assert.match(opggPanel, /查看 AI 完整文字解读/u);
  assert.match(opggStyles, /\.opgg-review-placement-chart/u);
  assert.match(opggStyles, /\.opgg-review-comp-list/u);
  assert.match(opggStyles, /\.opgg-review-match-row/u);
});

test("player pools expose share codes and one-click independent imports", () => {
  assert.match(opggPanel, /用 Pool 码一键导入/u);
  assert.match(opggPanel, /pool-import-code/u);
  assert.match(opggPanel, /pool-share-code/u);
  assert.match(opggPanel, /navigator\.clipboard\.writeText/u);
  assert.match(opggPanel, /导入后可以独立增删/u);
  assert.match(opggStyles, /\.opgg-pool-share-row/u);
  assert.match(opggStyles, /\.opgg-pool-import-row/u);
});

test("model conclusion bodies retain explanation feedback controls", () => {
  assert.match(appJs, /model-conclusion-feedback/);
  assert.match(appJs, /data-explanation-response-id/);
  assert.match(appJs, /responseRecord\?\.data \?\? state\.lastResult/);
  assert.match(appJs, /data-explanation-feedback="good"/);
  assert.match(appJs, /data-explanation-feedback="bad"/);
});

test("UI-07 renders deterministic build options independently from grounded narrative", () => {
  assert.match(appJs, /entry\.buildOptions/);
  assert.match(appJs, /grounded-build-narrative\.v1/);
  assert.match(appJs, /data-build-option-id/);
  assert.match(appJs, /index === 0 \? "open"/);
  assert.match(appJs, /buildOptionsShortage/);
  assert.match(appJs, /narrativeByOption\.get\(option\.optionId\)/);
  assert.match(appJs, /item_details_batch/);
  assert.match(appJs, /mechanismDifference/);
  assert.match(appJs, /mechanism_based_advice/);
  assert.match(appJs, /currentSeasonMechanismMissing/);
  assert.match(appJs, /data-build-core-items/);
  assert.match(appJs, /coreItemSummary/);
  assert.match(appJs, /buildNarrativeNotProvided/);
  assert.match(appJs, /data-build-narrative-warning/);
  assert.match(appJs, /buildNarrativeWarningText/);
  assert.match(appJs, /buildRecommendationOverview/);
  assert.match(appJs, /buildRecommendationDecisionSummary/);
  assert.match(appJs, /buildRecommendationMetricLead/);
  assert.match(appJs, /buildRecommendationSampleTradeoff/);
  assert.match(appJs, /buildItemCopies/);
  assert.match(appJs, /data-build-knowledge-signal/);
  assert.match(appJs, /buildKnowledgeSummary/);
  assert.match(appJs, /"season_context", "patch", "queue", "star_level"/);
  assert.match(appJs, /conditionEditHint/);
  assert.match(appJs, /queryInput\.value = t\("editCondition"[\s\S]*setMobileView\("chat"\)/);
  assert.match(appJs, /resultHeader\(t\("recommendation"\), buildOverviewText, t\("recommendation"\)\)[\s\S]*conditionPanel\(data\)[\s\S]*build-options-ranking/);
  assert.match(appJs, /resultHeader\(t\("recommendation"\), buildOverviewText, t\("recommendation"\)\)/);
  assert.match(appJs, /build-narrative-technical/);
  assert.match(appJs, /build-model-summary/);
  assert.match(appJs, /maximumFractionDigits: 1/);
  assert.match(appJs, /t\("performanceScore"\)/);
  assert.match(appJs, /rankingInsightBadges\(option\.ranking\)/);
  assert.match(appJs, /t\("updated"\)/);
  assert.doesNotMatch(appJs, /buildNarrativeUnavailable/);
  assert.match(styles, /\.build-option-card/);
  assert.match(styles, /\.build-core-items/);
  assert.match(styles, /\.mechanism-inference-badge/);
  assert.match(styles, /\.build-option-card:not\(\[open\]\)/);
  assert.match(styles, /\.build-narrative-technical/);
  assert.match(styles, /\.build-model-summary/);
  assert.match(styles, /\.condition-panel-head/);
  assert.match(i18n, /仅有 \{value\} 套满足当前样本门槛/);
  assert.match(i18n, /Only \{value\} builds meet the current sample threshold/);
  assert.match(i18n, /基于装备机制推断/);
  assert.match(i18n, /缺少当前赛季装备机制证据/);
});

test("ReAct composition evidence is normalized into expandable comp cards", () => {
  assert.match(appJs, /function normalizeReactCompositionRankings\(value\)/);
  assert.match(appJs, /"composition_rankings"/);
  assert.match(appJs, /type: "comp_rankings"/);
  assert.match(appJs, /rankings: \{ \[metric\]: comps \}/);
  assert.match(appJs, /<details class="comp-card"/);
  assert.match(appJs, /data\.type === "react_chat_result" && narrative/);
  assert.doesNotMatch(appJs, /resultHeader\(t\("noResult"\), narrative/);
});

function compositionResultHarness() {
  const cards = [];
  let html = "";
  let renders = 0;
  const context = vm.createContext({
    collectCompositionResultGroups,
    hasBoundTacticalEvidence,
    conclusionDisplayText: (value) => value,
    t: (key) => key,
    escapeHtml: (value) => String(value ?? "").replaceAll('"', "&quot;").replaceAll("<", "&lt;"),
    compRankLabel: (value) => (value ?? []).join(","),
    compUpdatedLabel: (value) => value ?? "",
    compMetricLabel: (value) => value,
    renderCompPreferenceSummary: () => "",
    renderCompTrendNotice: () => "",
    sourceAndRisk: (data) => `<footer>${data.source?.updatedAt ?? ""}</footer>`,
    queueOpenCompDetailLoads: () => {},
    renderCompCard: (comp, metric, open) => {
      cards.push({ id: comp.compId, metric, open });
      return `<article>${comp.compId}</article>`;
    },
    setResponseHtml: (value) => { html = value; renders += 1; },
    state: {}
  });
  // Execute the production adapter and renderer, rather than restating their
  // selection logic in tests. Stub only DOM writes and individual card markup.
  vm.runInContext(appJs.slice(appJs.indexOf("function normalizeReactCompositionRankings("),
    appJs.indexOf("function reactChatMessages(")), context);
  vm.runInContext(appJs.slice(appJs.indexOf("function renderCompRankings("),
    appJs.indexOf("function feedbackActions(")), context);
  return {
    render(payload) {
      cards.length = 0;
      renders = 0;
      const data = context.normalizeEndpointPayload(payload);
      context.renderCompRankings(data);
      return { data, cards: [...cards], html, renders };
    }
  };
}

function compositionEvidenceFixture() {
  const rows = (prefix, count) => Array.from({ length: count }, (_, index) => ({ compId: `${prefix}-${index}`, stats: {} }));
  const trend = (direction) => ({
    evidenceId: `ev-${direction}`, toolName: "comps_trends",
    value: {
      type: "comp_trends", query: { trendDirection: direction, days: 3 },
      rising: direction === "rising" ? rows("up", 5) : [],
      falling: direction === "falling" ? rows("down", 5) : [],
      rankings: {}, source: { updatedAt: `${direction}-source` }
    }
  });
  return [trend("rising"), trend("falling"), {
    evidenceId: "ev-top4", toolName: "comps_rankings",
    value: {
      type: "composition_rankings", query: { metrics: ["top4_rate"], days: 1 },
      results: [{ compositionRef: { compId: "top4-0", name: "Top4" }, members: [], stats: { top4Rate: 0.65 } }],
      source: { updatedAt: "top4-source" }
    }
  }];
}

function compositionPayload(evidence) {
  return { ok: true, type: "react_chat_result", status: "completed", answer: "上升、下降和前四率榜单。",
    evidenceIds: evidence.map((entry) => entry.evidenceId), evidence };
}

test("ReAct renders every cited trend/ranking group regardless of tool completion order", () => {
  const evidence = compositionEvidenceFixture();
  const before = structuredClone(evidence);
  for (const order of [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]]) {
    const payload = compositionPayload(order.map((index) => evidence[index]));
    const { data, cards, html, renders } = compositionResultHarness().render(payload);
    assert.equal(data.compositionResultGroups.length, 3);
    assert.equal(data.reactAnswer, payload.answer);
    assert.equal(data.evidence, payload.evidence);
    assert.equal(cards.filter((card) => card.metric === "trend").length, 5);
    assert.equal(cards.filter((card) => card.metric === "trendDown").length, 5);
    assert.deepEqual(cards.filter((card) => card.metric === "top4Rate").map((card) => card.id), ["top4-0"]);
    assert.equal(cards.filter((card) => card.open).length, 1);
    assert.equal(renders, 1, "groups must not overwrite each other's DOM");
    for (const entry of evidence) assert.ok(html.includes(entry.value.source.updatedAt));
    const top4 = data.compositionResultGroups.find((group) => group.evidenceId === "ev-top4").result;
    assert.equal(top4.query.days, 1);
    assert.equal(top4.rankings.top4Rate[0].stats.top4Rate, 0.65);
  }
  assert.deepEqual(evidence, before, "presentation must not mutate tool evidence");
});

test("ReAct grouped results exclude uncited and historical evidence and preserve separate ranking scopes", () => {
  const evidence = compositionEvidenceFixture();
  const extraRanking = structuredClone(evidence[2]);
  extraRanking.evidenceId = "ev-top4-other-scope";
  extraRanking.value.query.days = 7;
  extraRanking.value.results[0].compositionRef.compId = "top4-other";
  const historical = { ...evidence[0], evidenceId: "ev-history", temporalStatus: "historical" };
  const uncited = { ...evidence[1], evidenceId: "ev-uncited" };
  const payload = compositionPayload([...evidence, extraRanking, historical]);
  payload.evidence.push(uncited);
  const { data, cards, html } = compositionResultHarness().render(payload);
  assert.deepEqual(Array.from(data.compositionResultGroups, (group) => group.evidenceId),
    [...evidence, extraRanking].map((entry) => entry.evidenceId));
  assert.deepEqual(cards.filter((card) => card.metric === "top4Rate").map((card) => card.id), ["top4-0", "top4-other"]);
  assert.doesNotMatch(html, /ev-history|ev-uncited/);
});

test("single results and Quick Task keep the legacy view; trend views retain additional rankings once", () => {
  const evidence = compositionEvidenceFixture();
  const one = compositionResultHarness().render(compositionPayload([evidence[1]]));
  assert.equal(one.data.compositionResultGroups, undefined);
  assert.equal(one.cards.length, 5);
  const quick = { ...evidence[0].value, rankings: { top4Rate: [{ compId: "best" }], popularity: [{ compId: "popular" }] } };
  const { data, cards } = compositionResultHarness().render(quick);
  assert.equal(data, quick);
  assert.equal(cards.filter((card) => card.metric === "trend").length, 5);
  assert.deepEqual(cards.filter((card) => card.metric === "top4Rate").map((card) => card.id), ["best"]);
  assert.deepEqual(cards.filter((card) => card.metric === "popularity").map((card) => card.id), ["popular"]);
});

test("partial and empty composition groups stay visible without inventing rows", () => {
  const evidence = compositionEvidenceFixture();
  evidence[1].value.falling = [];
  evidence[1].value.warnings = ["trend unavailable"];
  const payload = { ...compositionPayload(evidence), status: "completed_with_warning", evidenceIds: [] };
  const { data, cards, html } = compositionResultHarness().render(payload);
  assert.equal(data.compositionResultGroups.length, 3);
  assert.equal(cards.length, 6);
  assert.match(html, /noCompData/);
  assert.match(html, /trend unavailable/);
});

test("browser transport failures are localized and rendered as a compact retry state", () => {
  assert.match(appJs, /load failed\|failed to fetch\|fetch failed\|network\\s\*error/iu);
  assert.match(appJs, /requestErrorMessageKey\(message\)/);
  assert.match(appJs, /error-state compact/);
  assert.match(styles, /\.error-state\.compact \{[^}]*min-height: 0/);
  assert.match(i18n, /networkInterrupted:/);
  assert.match(i18n, /networkRetryHint:/);
});

test("stream transport interruptions retry once without replacing the conversation turn", () => {
  assert.match(appJs, /STREAM_TRANSPORT_MAX_RETRIES/);
  assert.match(appJs, /shouldRetryStreamTransport\(\{ error, attempt, signal: controller\.signal \}\)/);
  assert.match(appJs, /phase: "transport\.retrying"/);
  assert.match(appJs, /retryOfRequestId: attempt > 0 \? transportRequestId : null/);
  assert.match(i18n, /statusReconnecting:/);
});

test("streamed Agent events remain visible as a real execution timeline", () => {
  assert.match(appJs, /events: \[\]/);
  assert.match(appJs, /appendRecommendationProgressEvent\(progress, event\)/);
  assert.match(appJs, /processingTrace = \{[\s\S]*events: progress\.events/);
  assert.match(appJs, /data: event\.event\?\.data \?\? event\.event \?\? \{\}/);
  assert.match(styles, /\.agent-status-timeline/);
  assert.match(styles, /\.agent-status-event\.active/);
});

test("ReAct build metrics wrap inside their card instead of overflowing the result pane", () => {
  assert.match(styles, /\.build-option-card \{[^}]*min-width: 0;[^}]*max-width: 100%/);
  assert.match(styles, /\.build-option-summary \{[^}]*grid-template-columns: auto minmax\(0, 1fr\) auto/);
  assert.match(styles, /\.build-option-detail \.stats \{[^}]*grid-template-columns: repeat\(auto-fit, minmax\(min\(150px, 100%\), 1fr\)\)/);
});

test("small-window comparison cards distinguish winners and compared items", () => {
  assert.match(appJs, /card\.winner/);
  assert.match(appJs, /item\.compared/);
  assert.match(styles, /\.item\.compared/);
});

test("small-window renders dedicated responsive item comparison evidence", () => {
  assert.match(appJs, /data\.type === "unit_item_comparison"/);
  assert.match(appJs, /renderItemComparison/);
  assert.match(appJs, /MOBILE_CHAT_CONCLUSION_STREAM_RESULT_TYPES = new Set\(\[\s*"unit_item_comparison"/u);
  assert.match(appJs, /shouldStreamGeneratedConclusion\(data\)/u);
  assert.match(appJs, /comparison\.primaryMetric/);
  assert.match(appJs, /comparisonOverlap/);
  assert.match(appJs, /commonFullBuild/);
  assert.match(styles, /\.comparison-grid-two/);
  assert.match(styles, /@media \(min-width: 401px\) and \(max-width: 520px\)/);
  assert.match(styles, /@media \(max-width: 400px\)/);
  assert.match(styles, /grid-template-columns: 1fr/);
});

test("LLM static evidence used by a conclusion is expandable in the UI", () => {
  assert.match(appJs, /conclusion\.supportingEvidence/);
  assert.match(appJs, /conclusion-supporting-evidence/);
  assert.match(appJs, /t\("staticEvidence"\)/);
  assert.match(styles, /\.conclusion-supporting-evidence/);
  assert.match(i18n, /可展开的静态证据/);
  assert.match(i18n, /Expandable static evidence/);
});

test("small-window renders unit and trait encyclopedia result types", () => {
  assert.match(appJs, /function renderUnitDetails/);
  assert.match(appJs, /function renderTraitDetails/);
  assert.match(appJs, /data\.type === "unit_details"/);
  assert.match(appJs, /data\.type === "trait_details"/);
  assert.match(appJs, /stableItemRecommendations/);
  assert.match(styles, /\.entity-stat-grid/);
  assert.match(styles, /\.ability-card/);
  assert.match(styles, /\.stable-item-grid/);
  assert.match(styles, /\.trait-level-list/);
  assert.match(i18n, /recommendationMethod/);
});

test("mechanism cards expand to source text and disclose unresolved model omissions", () => {
  assert.match(appJs, /<details class="knowledge-card mechanism-classification-card"/u);
  assert.match(appJs, /entry\.originalDescription/u);
  assert.match(appJs, /entry\.originalLevels/u);
  assert.match(appJs, /classificationMeta\?\.incompleteEntities/u);
  assert.match(appJs, /mechanismIncomplete/u);
  assert.match(styles, /\.mechanism-original-text/u);
  assert.match(styles, /\.mechanism-incomplete-warning/u);
});

test("wallpaper UI is detached from the active frontend while season theme tokens remain intact", () => {
  assert.doesNotMatch(indexHtml, /id="wallpaper-toggle"/);
  assert.doesNotMatch(indexHtml, /id="wallpaper-select"/);
  assert.doesNotMatch(indexHtml, /id="wallpaper-mobile-button"/);
  assert.doesNotMatch(indexHtml, /id="wallpaper-mobile-menu"/);
  assert.doesNotMatch(indexHtml, /id="wallpaper-mobile-options"/);
  assert.doesNotMatch(indexHtml, /id="particle-layer"/);
  assert.doesNotMatch(indexHtml, /data-open-wallpaper/);
  assert.doesNotMatch(appJs, /WallpaperController/);
  assert.match(indexHtml, /id="topbar-starfield"/);
  assert.match(wallpaperCatalog, /"set-17"/);
  assert.match(wallpaperCatalog, /cosmic-court\.jpg/);
  assert.match(wallpaperCatalog, /stargazer-convergence\.[a-f0-9]{12}\.webp/);
  assert.match(wallpaperCatalog, /yasuo\.[a-f0-9]{12}\.webp/);
  assert.match(wallpaperCatalog, /soraka\.jpg/);
  assert.match(wallpaperCatalog, /thumbUrl/);
  assert.match(wallpaperCatalog, /focusSize: "cover"/);
  assert.ok(statSync(new URL("../src/app/small-window-ui/assets/wallpapers/set-17/cosmic-court.jpg", import.meta.url)).size > 100_000);
  assert.ok(statSync(new URL("../src/app/small-window-ui/assets/wallpapers/set-17/stargazer-convergence.png", import.meta.url)).size > 100_000);
  assert.ok(statSync(new URL("../src/app/small-window-ui/assets/wallpapers/set-17/yasuo.png", import.meta.url)).size > 100_000);
  assert.ok(statSync(new URL("../src/app/small-window-ui/assets/wallpapers/set-17/soraka.jpg", import.meta.url)).size > 100_000);
  assert.ok(statSync(new URL("../src/app/small-window-ui/assets/wallpapers/set-17/stargazer-convergence.d9a32361f3ae.webp", import.meta.url)).size < 500_000);
  assert.ok(statSync(new URL("../src/app/small-window-ui/assets/wallpapers/set-17/yasuo.ae30569d178b.webp", import.meta.url)).size < 300_000);
  for (const thumbnail of [
    "cosmic-court.thumb.f8bac1dea835.webp",
    "stargazer-convergence.thumb.d7b5ce4d3531.webp",
    "yasuo.thumb.15fb81e7d07a.webp",
    "soraka.thumb.f4d7362f79f0.webp"
  ]) {
    assert.ok(statSync(new URL(`../src/app/small-window-ui/assets/wallpapers/set-17/${thumbnail}`, import.meta.url)).size < 100_000);
  }
  assert.match(wallpaperController, /tftagent\.wallpaperEnabled/);
  assert.match(wallpaperController, /tftagent\.wallpaperId/);
  assert.match(wallpaperController, /populateMobileOptions/);
  assert.match(wallpaperController, /loadMobileThumbnails/);
  assert.match(wallpaperController, /dataset\.wallpaperThumb/);
  assert.match(wallpaperController, /setMobileMenuOpen/);
  assert.match(wallpaperController, /data-wallpaper-id/);
  assert.match(wallpaperController, /mobileToggle\.setAttribute\("aria-checked"/);
  assert.match(wallpaperController, /WALLPAPER_IDLE_MS = 7000/);
  assert.match(wallpaperController, /document\.addEventListener\("keydown"/);
  assert.match(wallpaperController, /document\.addEventListener\("mousemove"/);
  assert.match(wallpaperController, /document\.addEventListener\("click"/);
  assert.match(wallpaperController, /setTimeout\(\(\) => this\.enterIdleMode\(\), this\.idleMs\)/);
  assert.match(wallpaperController, /requestAnimationFrame/);
  assert.match(wallpaperController, /Math\.min\(130/);
  assert.match(wallpaperController, /globalCompositeOperation = "lighter"/);
  assert.match(styles, /\.shell\.wallpaper-enabled \.wallpaper-layer/);
  assert.match(styles, /\.shell\.wallpaper-enabled \.topbar-starfield/);
  assert.match(styles, /@keyframes topbar-stars-drift/);
  assert.match(styles, /@keyframes topbar-stars-twinkle/);
  assert.match(appJs, /target-star-badge/);
  assert.match(appJs, /data-fallback-src/);
  assert.match(styles, /\.target-star-badge/);
  assert.match(styles, /var\(--wallpaper-focus-size, cover\)/);
  assert.doesNotMatch(styles, /\.wallpaper-layer::after/);
  assert.doesNotMatch(wallpaperController, /wallpaper-focus-opacity/);
  assert.match(styles, /opacity: \.94/);
  assert.match(styles, /background: rgba\(248,250,255,\.12\)/);
  assert.match(styles, /backdrop-filter: none/);
  assert.match(styles, /backdrop-filter: blur\(4px\)/);
  assert.match(styles, /\.shell\.wallpaper-enabled \.assistant-message \.message-body/);
  assert.match(styles, /\.shell\.wallpaper-enabled \.result-card/);
  assert.match(styles, /\.shell\.wallpaper-enabled \.result-empty strong/);
  assert.match(styles, /\.shell\.wallpaper-enabled \.message-meta time/);
  assert.match(styles, /\.wallpaper-mobile-menu/);
  assert.match(styles, /\.wallpaper-mobile-options/);
  assert.match(styles, /\.wallpaper-mobile-option\.active/);
  assert.match(styles, /@media \(max-width: 1099px\) \{[\s\S]*\.wallpaper-toggle, \.wallpaper-select \{ display: none; \}/);
  assert.match(styles, /font-variant-numeric: tabular-nums/);
  assert.match(styles, /text-shadow: 0 1px 2px rgba\(255,255,255,1\), 0 0 4px rgba\(255,255,255,\.96\)/);
  assert.doesNotMatch(indexHtml, /class="window-controls"/);
});

test("all existing real interactions and endpoints remain wired", () => {
  for (const endpoint of [
    "/api/recommend", "/api/preferences", "/api/runtime", "/api/feedback",
    "/api/entity-aliases", "/api/entity-aliases/review", "/api/entity-aliases/review-batch",
    "/api/entity-memory/clear", "/api/cache/clear", "/api/session/clear"
  ]) assert.ok(appJs.includes(endpoint), `missing ${endpoint}`);
  assert.match(appJs, /event\.key === "Enter" && !event\.shiftKey/);
  assert.match(appJs, /state\.currentController\?\.abort/);
  assert.match(appJs, /conversationId/);
  assert.match(appJs, /data-result-feedback="good"/);
  assert.match(appJs, /data-result-feedback="bad"/);
  assert.match(appJs, /data-candidate-action="query"/);
  assert.match(appJs, /data-candidate-action="save"/);
  assert.match(appJs, /data-condition-key/);
});

test("request lifecycle isolates refreshes, retries, clears, and stale abort completions", () => {
  assert.match(appJs, /const reuseLastInput = refresh \|\| normalizedRequestOptions\.reuseLastInput === true/);
  assert.match(appJs, /const draftInput = queryInput\.value\.trim\(\)/);
  assert.match(appJs, /let input = reuseLastInput \? state\.lastInput : draftInput/);
  assert.match(appJs, /if \(!reuseLastInput\) input = composeQuotedInput\(input, quotedReplies\)/);
  assert.match(appJs, /if \(!reuseLastInput\) composer\.clear\(\)/);
  assert.match(appJs, /requestRecommendation\(false, null, \{ reuseLastInput: true \}\)/);
  assert.match(appJs, /const requestId = \+\+state\.requestSerial/);
  assert.match(appJs, /if \(requestId !== state\.requestSerial\) return/);
  assert.match(appJs, /state\.requestSerial \+= 1/);
  assert.match(appJs, /state\.currentController\?\.abort\(\)/);
  assert.match(appJs, /renderEmptyResult\(\)/);
});

test("localized view state and historical clarification actions keep stable response context", () => {
  assert.match(appJs, /resultView: \{ type: "empty" \}/);
  assert.match(appJs, /state\.resultView\.type === "loading"/);
  assert.match(appJs, /activeResponseEl\.innerHTML = recommendationProgressHtml/);
  assert.match(appJs, /data-response-id=/);
  assert.match(appJs, /state\.responsesById\.get\(candidateButton\.dataset\.responseId\)/);
  assert.match(appJs, /state\.responsesById\.get\(suggestionButton\.dataset\.responseId\)/);
  assert.match(appJs, /t\("editCondition"/);
  assert.match(i18n, /completedItems:/);
  assert.match(i18n, /noStableCompLine:/);
});

test("result templates cover recommendations, item rankings, comps, risks, and explicit states", () => {
  assert.match(appJs, /function renderRecommendationResult/);
  assert.match(appJs, /function renderItemRankings/);
  assert.match(appJs, /const ITEM_RANKING_DISPLAY_LIMIT = 10/);
  assert.match(appJs, /const MIXED_ITEM_RANKING_DISPLAY_LIMIT = 30/);
  assert.match(appJs, /rankings\.slice\(0, itemRankingDisplayLimit\(data\)\)/);
  assert.match(appJs, /data-item-ranking-mix-toggle/);
  assert.match(appJs, /MIXED_ITEM_CATEGORY_QUERY_VALUE = "\\u666e\\u901a/);
  assert.match(styles, /\.performance-tier-high/);
  assert.match(styles, /\.performance-tier-low/);
  assert.match(styles, /\.item-ranking-mode-control/);
  assert.match(appJs, /function renderCompRankings/);
  assert.match(appJs, /renderCompCards\(rising, "trend"\)/);
  assert.match(appJs, /data-comp-metric=/);
  assert.match(appJs, /renderCompCards\(falling, "trendDown"\)/);
  assert.match(appJs, /class="contested-label"/);
  assert.match(appJs, /winShareHighest/);
  assert.match(appJs, /class="best-label"/);
  assert.match(appJs, /class="alternatives"/);
  assert.match(appJs, /card\.lowSample/);
  assert.match(appJs, /item\.locked/);
  assert.match(appJs, /item\.compared/);
  assert.match(appJs, /card\.difference/);
  assert.match(appJs, /class="source-risk"/);
  assert.match(appJs, /class="condition-panel"/);
  assert.match(appJs, /class="clarification-state"/);
  assert.match(appJs, /class="empty-state"/);
  assert.match(appJs, /data-state="error"/);
  assert.match(appJs, /data-state="loading"/);
  assert.match(appJs, /<details class="comp-card"/);
  assert.match(styles, /\.result-card\.best/);
  assert.match(styles, /\.low-sample-section/);
  assert.match(styles, /\.comp-metric-switch/);
  assert.match(styles, /\.falling-section/);
  assert.match(styles, /\.unit-row \{ padding-top: 7px; align-items: flex-start; \}/);
  assert.match(styles, /\.full-unit-grid \.comp-unit\.has-star-target \{ margin-top: 7px; \}/);
});

test("comp units are keyboard-accessible shortcuts for explicit high-sample build queries", () => {
  assert.match(appJs, /const COMP_UNIT_QUERY_MIN_SAMPLES = 500/);
  assert.match(appJs, /function compSignature\(comp\)/);
  assert.match(appJs, /data-comp-signature=/);
  assert.match(appJs, /data-comp-unit-query/);
  assert.match(appJs, /role="button"/);
  assert.match(appJs, /targetStarLevel === 3 \? 3 : 2/);
  assert.match(appJs, /Comp: \$\{signature\}/);
  assert.match(appJs, /\\u4e09\\u4ef6\\u666e\\u901a\\u88c5\\u5907, \\u6837\\u672c>=\$\{COMP_UNIT_QUERY_MIN_SAMPLES\}/);
  assert.match(appJs, /requestCompUnitRecommendation/);
  assert.match(appJs, /\["Enter", " "\]/);
  assert.match(styles, /\.comp-unit-query:hover/);
  assert.match(styles, /\.comp-unit-query:focus-visible/);
  assert.match(i18n, /compUnitQueryDisplay/);
});

test("small-window exposes current-set entity catalogs with direct detail navigation", () => {
  assert.match(appJs, /id: "unit-catalog"/);
  assert.match(appJs, /id: "trait-catalog"/);
  assert.match(ui("quick-tool-preferences.js"), /task\.query \|\| task\.queryKey \|\| task\.view \|\| task\.formFields/);
  assert.match(appJs, /data-entity-catalog/);
  assert.match(appJs, /data-entity-detail/);
  assert.match(appJs, /\/api\/entity-details/);
  assert.match(appJs, /function restorePreviousCatalogResult\(\)/);
  assert.match(appJs, /data-return-catalog/);
  assert.match(styles, /\.entity-catalog-grid/);
  assert.match(styles, /\.entity-catalog-card/);
  assert.match(styles, /\.entity-catalog-empty\[hidden\]\s*\{\s*display:\s*none/);
  assert.match(styles, /\.sr-only\s*\{[\s\S]*clip:\s*rect\(0,\s*0,\s*0,\s*0\)/);
  assert.match(appJs, /class="entity-catalog-control entity-catalog-search"/);
  assert.match(appJs, /class="entity-catalog-control entity-catalog-filter"/);
  assert.match(styles, /\.entity-catalog-controls select\s*\{[\s\S]*appearance:\s*none/);
  assert.match(i18n, /unitCatalog:/);
  assert.match(i18n, /traitCatalog:/);
  assert.match(i18n, /backToCatalog:/);
});

test("comp cards lazy-load verified formation and augment details", () => {
  assert.match(appJs, /function compDetailDescriptor\(comp\)/);
  assert.ok(appJs.includes('.filter((apiName) => /^(?:TFT|DA_)[\\w-]+$/i.test(apiName))'));
  assert.match(appJs, /comp: descriptor\.compId/);
  assert.match(appJs, /clusterId: descriptor\.dataClusterId/);
  assert.match(appJs, /units: descriptor\.units\.join\(","\)/);
  assert.match(appJs, /units\.join\(","\)\]\.join\("\|"\)/);
  assert.match(appJs, /const detailDataAttribute = detailDescriptor \? `data-comp-detail-key=/);
  assert.match(appJs, /<details class="comp-card"[\s\S]*?\$\{detailDataAttribute\}/);
  assert.match(appJs, /\[data-comp-detail\]\[data-comp-detail-key\]/);
  assert.match(appJs, /function positionedFormationUnits/);
  assert.match(appJs, /const metaTftCellIndex/);
  assert.match(appJs, /\(3 - Math\.floor\(\(number - 1\) \/ 7\)\) \* 7 \+ \(\(number - 1\) % 7\)/);
  const metaTftVisualCell = (number) => (3 - Math.floor((number - 1) / 7)) * 7 + ((number - 1) % 7);
  assert.deepEqual([1, 7, 8, 22, 28].map(metaTftVisualCell), [21, 27, 14, 0, 6]);
  assert.match(appJs, /Array\.from\(\{ length: 28 \}/);
  assert.match(appJs, /resultContentEl\.addEventListener\("toggle"/);
  assert.match(appJs, /let firstCompCard = initiallyOpen/);
  assert.match(appJs, /const initiallyOpen = firstCompCard/);
  assert.match(appJs, /compDetailRequests: new Map\(\)/);
  assert.match(appJs, /function clearCompDetailState/);
  assert.match(appJs, /state\.compDetailCache\.clear\(\)/);
  assert.match(appJs, /state\.compDetailRequests\.clear\(\)/);
  assert.match(appJs, /function augmentCompatibilityTier/);
  assert.match(appJs, /\^\[SABCD\]\$/);
  assert.match(appJs, /function augmentRarity\(entry\)/);
  assert.match(appJs, /const DISPLAYED_COMP_AUGMENT_RARITIES = new Set\(\["gold", "prismatic"\]\)/);
  assert.match(appJs, /const DISPLAYED_COMP_AUGMENT_LIMIT = 6/);
  assert.match(appJs, /DISPLAYED_COMP_AUGMENT_RARITIES\.has\(augmentRarity\(entry\)\)/);
  assert.match(appJs, /entry\.enName \?\? entry\.name \?\? localizedName\(entry, entry\.apiName\)/);
  assert.match(styles, /\.comp-hex-board/);
  assert.match(styles, /\.comp-hex-cell/);
  assert.match(styles, /\.comp-augment-chip/);
  assert.match(styles, /\.comp-augment-list \{[^}]*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/);
  assert.match(styles, /\.comp-augment-tier\[data-tier="S"\]/);
  assert.match(styles, /\.comp-augment-tier\[data-tier="D"\]/);
  assert.match(i18n, /compDetailLoading:/);
  assert.match(i18n, /compFormation:/);
  assert.match(i18n, /augmentCompatibilityTier:/);
  assert.match(appJs, /data\.type === "composition_tactical_details"/);
  assert.match(appJs, /react-comp-tactical-detail/);
  assert.match(appJs, /"composition_tactical_details"/);
  assert.doesNotMatch(appJs, /tactical-result-header/);
});

test("comp unit drill-down preserves and restores the previous comp result", () => {
  assert.match(appJs, /resultNavigation: \[\]/);
  assert.match(appJs, /function captureCompNavigationSnapshot\(compName\)/);
  assert.match(appJs, /openCompKeys/);
  assert.match(appJs, /scrollTop: resultContentEl\.scrollTop/);
  assert.match(appJs, /state\.resultNavigation\.push\(navigationSnapshot\)/);
  assert.match(appJs, /function restorePreviousCompResult\(\)/);
  assert.match(appJs, /data-return-comp/);
  assert.match(appJs, /state\.compRankingMetric = snapshot\.compRankingMetric/);
  assert.match(appJs, /resultContentEl\.scrollTop = snapshot\.scrollTop/);
  assert.match(styles, /\.result-navigation/);
  assert.match(i18n, /backToComp:/);
  assert.match(i18n, /compResultPreserved:/);
  assert.match(i18n, /statusReturnedToComp:/);
});

test("settings retain preferences, alias review, export, clear, and reset controls without exposing internal runtime or raw JSON", () => {
  for (const id of [
    "sample-control", "policy-control", "sort-select", "days-select",
    "structured-parser-mode-select", "rank-control",
    "alias-list", "export-aliases-button", "download-aliases-button", "reload-aliases-button",
    "clear-entity-memory-button", "alias-state-filter", "alias-type-filter", "alias-query-filter",
    "alias-select-all", "enable-selected-aliases-button", "disable-selected-aliases-button",
    "alias-prev-button", "alias-next-button", "clear-cache-button", "reset-preferences-button"
  ]) assert.match(indexHtml, new RegExp(`id="${id}"`));
  assert.doesNotMatch(indexHtml, /context-strategy-select/);
  assert.doesNotMatch(indexHtml, /id="(?:cache-status|llm-status|runtime-detail|details|raw-output)"/);
  assert.doesNotMatch(appJs, /rawOutputEl|cacheStatusEl|llmStatusEl|runtimeDetailEl/);
  assert.match(indexHtml, /data-value="0" data-i18n="noThreshold"/);
  assert.match(appJs, /structuredParserMode: state\.structuredParserMode/);
  assert.match(appJs, /rankFilter: state\.rankFilter/);
  assert.match(appJs, /window\.confirm/);
  assert.match(appJs, /downloadAliasDraft/);
});

test("observed quick-query conclusions remain visible with an evidence warning", () => {
  assert.match(appJs, /conclusion\.status === "observed"/);
  assert.match(appJs, /data-conclusion-status="\$\{observed \? "observed" : "generated"\}"/);
  assert.match(appJs, /conclusion-validation-warning/);
  assert.match(i18n, /observedConclusion:/);
  assert.match(i18n, /observedConclusionNotice:/);
  assert.match(styles, /\.generated-conclusion\.observed/);
});

test("equipment results keep core top-3 cards primary and expose collapsible extra builds with sort and owned-item filters", () => {
  assert.match(appJs, /extraBuildsPanels: new Map\(\)/);
  assert.match(appJs, /function extraBuildsFilterCandidates\(/);
  assert.match(appJs, /function sortAndFilterExtraBuilds\(/);
  assert.match(appJs, /function renderExtraBuildsSection\(/);
  assert.match(appJs, /function updateExtraBuildsPanelDom\(/);
  assert.match(appJs, /data-extra-builds-sort/);
  assert.match(appJs, /data-extra-builds-item/);
  assert.match(appJs, /data-extra-builds-clear/);
  assert.match(appJs, /renderExtraBuildsSection\(data\.extraBuilds \?\? \[\], "rec-extra-builds"\)/);
  assert.match(appJs, /renderExtraBuildsSection\(\s*entry\.extraBuilds \?\? \[\]/);
  assert.match(styles, /\.extra-builds-panel/);
  assert.match(styles, /\.extra-builds-filter-chip\.active/);
  assert.match(styles, /\.extra-build-item\.is-matched/);
  assert.match(i18n, /moreBuildsTitle:/);
  assert.match(i18n, /moreBuildsFilterLabel:/);
  assert.match(i18n, /moreBuildsFilterClear:/);
});

test("dark mode uses consolidated semantic tokens, anti-flash bootstrap, topbar toggle, and 3-way settings control", () => {
  assert.match(indexHtml, /src="\/theme-init\.js"/);
  assert.match(indexHtml, /id="theme-toggle"/);
  assert.match(indexHtml, /data-theme-mode="light"/);
  assert.match(indexHtml, /data-theme-mode="dark"/);
  assert.match(indexHtml, /data-theme-mode="system"/);
  assert.match(appJs, /THEME_STORAGE_KEY = "tft_agent_theme_mode_v1"/);
  assert.match(appJs, /function resolveEffectiveTheme\(mode\)/);
  assert.match(appJs, /function applyThemeMode\(mode/);
  assert.match(styles, /html\[data-theme="dark"\]/);
  assert.match(styles, /--panel-elevated:/);
  assert.match(styles, /--hex-cell-bg:/);
  assert.match(styles, /--warn-bg:/);
  assert.match(i18n, /themeLabel:/);
  assert.match(i18n, /themeToggleToDark:/);
  assert.match(i18n, /themeToggleToLight:/);
});

test("comp cards expose team planner code copy, special-item carriers, and live positioning fallback on expand", () => {
  assert.match(appJs, /function copyTextToClipboard\(/);
  assert.match(appJs, /function renderCompTeamCodeButton\(/);
  assert.match(appJs, /data-copy-team-code=/);
  assert.match(appJs, /function renderCompSpecialItems\(/);
  assert.match(appJs, /data-comp-special-items/);
  assert.match(appJs, /allowLiveFallback:\s*true/);
  assert.match(styles, /\.comp-copy-code-btn\b/);
  assert.match(styles, /\.comp-special-grid\b/);
  assert.match(styles, /\.comp-carrier-chip\b/);
  assert.match(i18n, /copyTeamCode:/);
  assert.match(i18n, /compEmblemRecommendations:/);
  assert.match(i18n, /compArtifactRecommendations:/);
  assert.match(appJs, /function visibleUserWarnings\(/);
  assert.match(ui("inline-entity-icons.js"), /\.comp-special-card/);
});
