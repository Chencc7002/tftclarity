export const DEFAULT_SEASON_CONTEXT_ID = "set19-live";
export const LEGACY_SET18_SEASON_CONTEXT_ID = "set18-live";
export const LEGACY_SEASON_CONTEXT_ID = "set17-live";

export const CURRENT_PBE_SEASON_CONTEXT_ID = "set19-pbe";

const CONTEXTS = [
  {
    id: DEFAULT_SEASON_CONTEXT_ID,
    label: "Set 19 · 正式服",
    season: 19,
    environment: "live",
    mode: "standard",
    status: "live",
    visible: true,
    selectable: true,
    isDefault: true,
    catalogNamespace: DEFAULT_SEASON_CONTEXT_ID,
    source: {
      provider: "metatft-live",
      providerVersion: "metatft-live.v1",
      queue: "1100",
      patchPolicy: "latest",
      currentPatch: "19.1",
      explorerPatch: "current",
      unitBuildPatch: "current",
      compsPatch: "current",
      tftSet: "TFTSet19",
      lookupChannel: "latest",
      lookupLocale: "zh_cn",
      requestDeadlineMs: 20000
    },
    themeId: "set19",
    theme: {
      documentTitle: "TFTClarity｜云顶之弈 AI数据检索",
      subtitle: {
        "zh-CN": "S19 正式服 · 19.1",
        "en-US": "Set 19 Live · 19.1"
      },
      colors: {
        primary: "#7650ae",
        secondary: "#d477c5"
      },
      wallpaper: {
        seasonId: "set-19"
      },
      patchNoteVersion: null,
      quickQuestions: {
        "zh-CN": ["当前热门阵容", "真实伤害收菜奖励表", "娑娜怎么解锁？"],
        "en-US": ["Show popular comps", "True Damage cashout table", "How to unlock Sona?"]
      },
      riskNotice: null
    },
    notices: ["已切换至 Set 19 正式服排位数据（支持段位筛选、棋子解锁条件及概率/羁绊奖励表查询）；本站 S18 数据查询已随上游停用。"]
  },
  {
    id: LEGACY_SET18_SEASON_CONTEXT_ID,
    label: "Set 18 · 暂不可用",
    season: 18,
    environment: "live",
    mode: "standard",
    status: "unavailable",
    visible: true,
    selectable: false,
    isDefault: false,
    catalogNamespace: LEGACY_SET18_SEASON_CONTEXT_ID,
    source: {
      provider: "metatft-live",
      providerVersion: "metatft-live.v1",
      queue: "1100",
      patchPolicy: "latest",
      currentPatch: "18.7",
      explorerPatch: "current",
      unitBuildPatch: "current",
      compsPatch: "current",
      tftSet: "TFTSet18",
      lookupChannel: "latest",
      lookupLocale: "zh_cn",
      requestDeadlineMs: 20000
    },
    themeId: "set18",
    theme: {
      documentTitle: "TFTClarity｜云顶之弈 AI数据检索",
      subtitle: {
        "zh-CN": "S18 魔法森林 · 18.7",
        "en-US": "Set 18 Enchanted Wilds · 18.7"
      },
      colors: {
        primary: "#356b43",
        secondary: "#48b8c7"
      },
      wallpaper: {
        seasonId: "set-18",
        directory: "/assets/wallpapers/set-18/",
        defaultId: "set18-verdant-realm"
      },
      particles: {
        density: 0.62,
        speed: 0.62,
        tones: ["214,239,160", "121,221,197", "239,211,116"]
      },
      patchNoteVersion: "18.7",
      quickQuestions: {
        "zh-CN": ["当前有什么稳定阵容？", "当前版本阵容趋势", "阿狸最好的三件装备是什么"],
        "en-US": ["What comps are stable right now?", "Show current comp trends", "What are Ahri's best three items?"]
      },
      riskNotice: null
    },
    notices: ["MetaTFT 正式服排位接口已切换至 S19，本站 S18 数据查询暂时停用，请使用 S19 正式服。历史数据保留。"]
  },
  {
    id: CURRENT_PBE_SEASON_CONTEXT_ID,
    label: "Set 19 · PBE（已转正式服）",
    season: 19,
    environment: "pbe",
    mode: "standard",
    status: "unavailable",
    visible: false,
    selectable: false,
    isDefault: false,
    catalogNamespace: CURRENT_PBE_SEASON_CONTEXT_ID,
    source: {
      provider: "metatft-pbe",
      providerVersion: "metatft-pbe.v1",
      queue: "PBE",
      patchPolicy: "latest",
      currentPatch: "current",
      explorerPatch: "current",
      unitBuildPatch: "current",
      compsPatch: "current",
      tftSet: "TFTSet19",
      lookupChannel: "pbe",
      lookupLocale: "zh_cn",
      requestDeadlineMs: 20000
    },
    themeId: "set19",
    theme: {
      documentTitle: "TFTClarity｜云顶之弈 AI数据检索",
      subtitle: { "zh-CN": "S19 测试服", "en-US": "Prismatic Tour" },
      colors: { primary: "#7650ae", secondary: "#d477c5" },
      wallpaper: { seasonId: "set-19-pbe" },
      patchNoteVersion: null,
      quickQuestions: {
        "zh-CN": ["当前热门阵容", "安妮的技能是什么？"],
        "en-US": ["Show popular comps", "What does Annie's ability do?"]
      },
      riskNotice: {
        "zh-CN": "S19 已上线正式服，请使用 Set 19 · 正式服 查询。",
        "en-US": "Set 19 is now live. Please switch to Set 19 Live."
      }
    },
    notices: ["S19 已上线正式服，请切换至 Set 19 · 正式服。"]
  },
  {
    id: LEGACY_SEASON_CONTEXT_ID,
    label: "Set 17 · 暂不可用",
    season: 17,
    environment: "live",
    mode: "standard",
    status: "unavailable",
    visible: true,
    selectable: false,
    isDefault: false,
    catalogNamespace: LEGACY_SEASON_CONTEXT_ID,
    source: {
      provider: "metatft-live",
      providerVersion: "metatft-live.v1",
      queue: "1100",
      patchPolicy: "latest",
      currentPatch: "17.9",
      previousPatch: "17.8"
    },
    themeId: "set17",
    theme: {
      documentTitle: "TFTClarity｜云顶之弈 AI数据检索",
      subtitle: {
        "zh-CN": "星神",
        "en-US": "Cosmic"
      },
      colors: {
        primary: "#6b63df",
        secondary: "#34b9d6"
      },
      wallpaper: {
        seasonId: "set-17",
        directory: "/assets/wallpapers/set-17/",
        defaultId: "set17-stargazer-convergence"
      },
      particles: {
        density: 1,
        speed: 1
      },
      patchNoteVersion: "17.9",
      quickQuestions: {
        "zh-CN": ["推荐当前版本热门阵容", "当前版本阵容趋势"],
        "en-US": ["Recommend popular comps in the current patch", "Show current comp trends"]
      },
      riskNotice: null
    },
    notices: ["本站 S17 数据查询暂时停用，请使用 S18。历史数据保留。"]
  }
];

function deepFreeze(value) {
  if (!value || typeof value !== "object" || Object.isFrozen(value)) return value;
  Object.values(value).forEach(deepFreeze);
  return Object.freeze(value);
}

export const SEASON_CONTEXTS = deepFreeze(CONTEXTS.map((context) => ({ ...context })));

export function normalizeSeasonContextId(value, fallback = DEFAULT_SEASON_CONTEXT_ID) {
  const normalized = String(value ?? "").trim();
  return normalized || fallback;
}

function clone(value) {
  return structuredClone(value);
}

export class SeasonContextError extends Error {
  constructor(message, options = {}) {
    super(message);
    this.name = "SeasonContextError";
    this.code = options.code ?? "invalid_season_context";
    this.statusCode = options.statusCode ?? 400;
    this.contextStatus = options.contextStatus ?? null;
    this.seasonContextId = options.seasonContextId ?? null;
  }
}

export class SeasonContextService {
  constructor(options = {}) {
    const contexts = options.contexts ?? SEASON_CONTEXTS;
    this.contexts = new Map(contexts.map((context) => [context.id, deepFreeze(clone(context))]));
    const metaTftAvailability = {
      available: true,
      status: "available",
      health: {
        status: "ready",
        lastCheckedAt: null,
        lastSuccessfulSyncAt: null,
        catalogStatus: "runtime_managed"
      }
    };
    this.providerAvailability = new Map(Object.entries({
      "metatft-live": metaTftAvailability,
      "metatft-pbe": metaTftAvailability,
      ...(options.providerAvailability ?? {})
    }));
    const defaults = [...this.contexts.values()].filter((context) => context.isDefault);
    if (defaults.length !== 1) throw new Error("SeasonContext registry requires exactly one default context");
    this.defaultContextId = defaults[0].id;
  }

  listVisible() {
    return [...this.contexts.values()].filter((context) => context.visible).map(clone);
  }

  updateProviderPatch(contextId, currentPatch, previousPatch = null, source = "runtime_resolved") {
    const id = normalizeSeasonContextId(contextId, this.defaultContextId);
    const existing = this.contexts.get(id);
    if (!existing || existing.source?.patchPolicy !== "latest") return null;
    if (!currentPatch) return this.get(id);
    const updated = clone(existing);
    updated.source = {
      ...updated.source,
      currentPatch: String(currentPatch),
      ...(previousPatch ? { previousPatch: String(previousPatch) } : {})
    };
    updated.patchResolution = {
      source: String(source),
      resolvedAt: new Date().toISOString()
    };
    this.contexts.set(id, deepFreeze(updated));
    return this.get(id);
  }

  get(contextId) {
    const context = this.contexts.get(normalizeSeasonContextId(contextId, this.defaultContextId));
    return context ? clone(context) : null;
  }

  getDefault() {
    return this.get(this.defaultContextId);
  }

  getAvailability(context) {
    const state = this.providerAvailability.get(context.source.provider);
    if (!state) {
      return { available: false, status: "unavailable", reason: "Provider is not registered" };
    }
    if (typeof state === "function") return state(clone(context));
    return { ...state };
  }

  resolve(contextId, options = {}) {
    const id = normalizeSeasonContextId(contextId, this.defaultContextId);
    const context = this.contexts.get(id);
    if (!context || (options.requireVisible !== false && !context.visible)) {
      throw new SeasonContextError("赛季空间不存在或不可见", {
        code: "season_context_not_found",
        statusCode: 404,
        seasonContextId: id
      });
    }
    if (context.status === "archived") {
      throw new SeasonContextError("该赛季空间已归档，无法查询", {
        code: "season_context_archived",
        statusCode: 409,
        contextStatus: context.status,
        seasonContextId: id
      });
    }
    if (options.requireSelectable !== false && !context.selectable) {
      throw new SeasonContextError(
        context.status === "coming_soon" ? "该赛季数据准备中，暂不可查询" : "该赛季空间当前不可选择",
        {
          code: context.status === "coming_soon" ? "season_context_coming_soon" : "season_context_not_selectable",
          statusCode: 409,
          contextStatus: context.status,
          seasonContextId: id
        }
      );
    }
    const availability = this.getAvailability(context);
    if (options.requireAvailable !== false && !availability.available) {
      throw new SeasonContextError("该赛季数据提供者当前不可用", {
        code: availability.status === "coming_soon" ? "season_context_coming_soon" : "season_context_unavailable",
        statusCode: 503,
        contextStatus: availability.status ?? "unavailable",
        seasonContextId: id
      });
    }
    return {
      ...clone(context),
      availability,
      effectivePatch: context.source.patchPolicy === "latest" ? "current" : null,
      currentPatch: context.source.currentPatch ?? null,
      previousPatch: context.source.previousPatch ?? null,
      providerPatch: context.source.patchPolicy === "latest" ? "current" : null
    };
  }

  resolveForQuery(contextId) {
    return this.resolve(contextId, {
      requireVisible: true,
      requireSelectable: true,
      requireAvailable: true
    });
  }

  resolveForSelection(contextId) {
    const context = this.resolve(contextId, {
      requireVisible: true,
      requireSelectable: false,
      requireAvailable: false
    });
    if (!context.selectable && !context.themePreview) {
      throw new SeasonContextError("该赛季空间当前不可选择", {
        code: "season_context_not_selectable",
        statusCode: 409,
        contextStatus: context.status,
        seasonContextId: context.id
      });
    }
    return context;
  }

  publicRecord(context) {
    const availability = this.getAvailability(context);
    return {
      id: context.id,
      label: context.label,
      season: context.season,
      environment: context.environment,
      mode: context.mode,
      status: context.status,
      visible: context.visible,
      selectable: context.selectable && Boolean(availability.available),
      themePreview: Boolean(context.themePreview),
      isDefault: context.isDefault,
      currentPatch: context.source?.currentPatch ?? null,
      themeId: context.themeId,
      theme: context.theme ? clone(context.theme) : null,
      notices: [...(context.notices ?? [])],
      availability: {
        available: Boolean(availability.available),
        status: availability.status ?? (availability.available ? "available" : "unavailable"),
        health: availability.health ? clone(availability.health) : {
          status: availability.available ? "unknown" : "unavailable",
          lastCheckedAt: null,
          lastSuccessfulSyncAt: null,
          catalogStatus: "unknown"
        }
      }
    };
  }

  listPublic() {
    return this.listVisible().map((context) => this.publicRecord(context));
  }
}

export function createSeasonContextService(options = {}) {
  return new SeasonContextService(options);
}
