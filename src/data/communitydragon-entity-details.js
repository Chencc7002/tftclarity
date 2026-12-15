import { normalizeTraitStyle } from "./trait-style.js";
import { augmentAliasOverrideByApiName } from "./augment-alias-overrides.js";

export const COMMUNITYDRAGON_PBE_TEAMPLANNER_URL =
  "https://raw.communitydragon.org/pbe/plugins/rcp-be-lol-game-data/global/zh_cn/v1/tftchampions-teamplanner.json";
export const COMMUNITYDRAGON_PBE_TRAITS_URL =
  "https://raw.communitydragon.org/pbe/plugins/rcp-be-lol-game-data/global/zh_cn/v1/tfttraits.json";
export const COMMUNITYDRAGON_LIVE_TEAMPLANNER_URL =
  "https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/zh_cn/v1/tftchampions-teamplanner.json";
export const COMMUNITYDRAGON_LIVE_TRAITS_URL =
  "https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/zh_cn/v1/tfttraits.json";

function sourceUrls(options = {}) {
  const channel = options.channel === "latest" ? "latest" : "pbe";
  return channel === "latest"
    ? {
        channel,
        teamplanner: COMMUNITYDRAGON_LIVE_TEAMPLANNER_URL,
        traits: COMMUNITYDRAGON_LIVE_TRAITS_URL
      }
    : {
        channel,
        teamplanner: COMMUNITYDRAGON_PBE_TEAMPLANNER_URL,
        traits: COMMUNITYDRAGON_PBE_TRAITS_URL
      };
}

function finite(value) {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function compact(values) {
  return [...new Set(values.filter(Boolean))];
}

function communityDragonAssetUrl(value, channel = "pbe") {
  const path = String(value ?? "").trim();
  if (!path) return null;
  const relative = path
    .replace(/^\/lol-game-data\/assets\//i, "")
    .replace(/^\/+/, "")
    .toLowerCase();
  return `https://raw.communitydragon.org/${channel}/plugins/rcp-be-lol-game-data/global/default/${relative}`;
}

function lookupUnit(apiName, rows = []) {
  return rows.find((row) => row?.apiName === apiName
    || row?.characterName === apiName
    || (row?.assetNames ?? []).includes(apiName)) ?? null;
}

function constantsMap(...sets) {
  const result = new Map();
  for (const set of sets) {
    for (const constant of set?.constants ?? []) {
      if (constant?.name) result.set(constant.name, finite(constant.value));
    }
  }
  return result;
}

function formatConstant(value, multiplier = 1) {
  const number = finite(value);
  if (number === null) return "?";
  const scaled = number * multiplier;
  return Number.isInteger(scaled) ? String(scaled) : String(Number(scaled.toFixed(2)));
}

function renderCommunityDragonText(value, constants = new Map()) {
  return String(value ?? "")
    .replace(/@([A-Za-z0-9_]+)(?:\*([0-9.]+))?@/g, (_match, name, multiplier) => (
      formatConstant(constants.get(name), multiplier ? Number(multiplier) : 1)
    ))
    .replace(/%i:scaleAS%/gi, "攻击速度")
    .replace(/%i:scaleAD%/gi, "攻击力")
    .replace(/%i:scaleAP%/gi, "法术强度")
    .replace(/<br\s*\/?\s*>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/%{2,}/g, "%")
    .replace(/%\s+%/g, "%")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function curveValue(lookup, row, column = null) {
  const entries = lookup?.curveTable?.[row] ?? lookup?.curveValues?.[row] ?? [];
  if (!Array.isArray(entries) || entries.length === 0) return null;
  if (column !== null && Number.isFinite(Number(column))) {
    return entries.find(([index]) => Number(index) === Number(column))?.[1] ?? null;
  }
  const values = entries.map((entry) => Array.isArray(entry) ? entry[1] : entry).filter((entry) => finite(entry) !== null);
  return compact(values.map((entry) => formatConstant(entry))).join("/");
}

function lookupEffectConstant(lookup, name) {
  if (!lookup || !name) return null;
  const pools = [lookup.effects, lookup.variables, lookup.constants];
  for (const pool of pools) {
    if (!pool || typeof pool !== "object" || Array.isArray(pool)) continue;
    if (Object.hasOwn(pool, name)) return finite(pool[name]);
    const lower = name.toLowerCase();
    const matchedKey = Object.keys(pool).find((k) => k.toLowerCase() === lower);
    if (matchedKey) return finite(pool[matchedKey]);
  }
  return null;
}

function renderLookupText(value, lookup) {
  return String(value ?? "")
    .replace(/<TFTAttribute\b[^>]*attributeID="([^"]+)"[^>]*\/?\s*>/gi, (_match, id) => {
      const values = lookup?.attributeValues?.[id] ?? lookup?.ability?.attributeValues?.[id] ?? [];
      return compact(values.map((entry) => formatConstant(entry))).join("/") || "?";
    })
    .replace(/<TFTCurveTable\b([^>]*)\/?\s*>/gi, (_match, attributes) => {
      const row = attributes.match(/\brow="([^"]+)"/i)?.[1];
      const column = attributes.match(/\bcolumn="([^"]+)"/i)?.[1] ?? null;
      const format = attributes.match(/\bformat="([^"]+)"/i)?.[1] ?? "";
      const raw = row ? curveValue(lookup, row, column) : null;
      const number = finite(raw);
      if (number !== null && /percentminusone/i.test(format)) {
        return `${formatConstant((number - 1) * 100)}%`;
      }
      if (number !== null && /percent/i.test(format)) return `${formatConstant(number * 100)}%`;
      return raw ?? "?";
    })
    .replace(/@([A-Za-z0-9_]+)(?:\*([0-9.]+))?@/g, (_match, name, multiplier) => {
      const constant = lookupEffectConstant(lookup, name);
      if (constant === null) return "?";
      return formatConstant(constant, multiplier ? Number(multiplier) : 1);
    })
    .replace(/%i:scaleAS%/gi, "攻击速度")
    .replace(/%i:scaleAD%/gi, "攻击力")
    .replace(/%i:scaleAP%/gi, "法术强度")
    .replace(/<br\s*\/?\s*>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/%{2,}/g, "%")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function sourceRecord(options = {}) {
  const urls = sourceUrls(options);
  return {
    version: options.version ?? (urls.channel === "latest" ? "Live current" : "PBE current"),
    season: options.tftSet ?? "TFTSet18",
    updatedAt: options.updatedAt ?? null,
    url: urls.teamplanner,
    sources: [urls.teamplanner, urls.traits]
  };
}

function normalizeUnitUnlock(unlock) {
  if (!unlock || typeof unlock !== "object") return null;
  const levelRequired = finite(unlock.levelRequired);
  const rawConditions = Array.isArray(unlock.conditions) ? unlock.conditions : [];
  const conditions = rawConditions
    .map((condition) => {
      const zhText = (String(condition?.text ?? "").trim()
        || renderLookupText(condition?.description, { curveValues: condition?.curveValues }))
        .replace(/[ \t]{2,}/g, " ")
        .trim();
      const enText = renderLookupText(condition?.en_description, { curveValues: condition?.curveValues })
        .replace(/[ \t]{2,}/g, " ")
        .trim();
      if (!zhText && !enText) return null;
      return {
        ...(condition?.apiName ? { apiName: String(condition.apiName) } : {}),
        text: zhText || enText,
        ...(enText ? { enText } : {})
      };
    })
    .filter(Boolean);
  const summary = String(unlock.manual_conditions ?? "").trim()
    || conditions.map((entry) => entry.text).join(" / ");
  const enSummary = conditions.map((entry) => entry.enText).filter(Boolean).join(" / ") || null;
  if (!summary && (levelRequired === null || levelRequired <= 0)) return null;
  return {
    required: true,
    ...(levelRequired !== null && levelRequired > 0 ? { levelRequired } : {}),
    ...(summary ? { summary } : {}),
    ...(enSummary ? { enSummary } : {}),
    conditions
  };
}

function lookupUnitDetail(apiName, lookup, source, row = null, channel = null) {
  const description = renderLookupText(lookup?.ability?.desc, lookup);
  const stats = lookup?.stats ?? {};
  const unlock = normalizeUnitUnlock(lookup?.unlock);
  const rawPlannerCode = lookup?.code ?? row?.team_planner_code;
  const teamPlannerCode = (() => {
    if (rawPlannerCode === undefined || rawPlannerCode === null || rawPlannerCode === "") return null;
    if (typeof rawPlannerCode === "number") {
      return Number.isInteger(rawPlannerCode) && rawPlannerCode > 0 && rawPlannerCode <= 0xfff
        ? rawPlannerCode.toString(16).padStart(3, "0")
        : null;
    }
    const normalized = String(rawPlannerCode).trim().toLowerCase();
    if (!/^[0-9a-f]{1,3}$/u.test(normalized)) return null;
    const parsed = Number.parseInt(normalized, 16);
    return Number.isInteger(parsed) && parsed > 0 ? parsed.toString(16).padStart(3, "0") : null;
  })();
  return {
    apiName,
    ...(!row && lookup?.shopUnit === true ? { shopUnit: true } : {}),
    ...(teamPlannerCode ? { teamPlannerCode } : {}),
    ...(unlock ? { unlock } : {}),
    name: row?.display_name ?? lookup?.name ?? apiName,
    cost: finite(row?.tier ?? lookup?.cost),
    role: Array.isArray(lookup?.roleTags) ? lookup.roleTags.map((tag) => String(tag).replace(/^Role\./, "")).join(" · ") : null,
    traitNames: row ? compact((row.traits ?? []).map((trait) => trait?.name)) : lookup.traits ?? [],
    stats: {
      health: finite(stats.hp),
      mana: finite(stats.mana),
      startingMana: finite(stats.initialMana),
      attackDamage: finite(stats.damage),
      attackDamageByStar: Array.isArray(stats.damageByStar) ? stats.damageByStar.map(finite) : null,
      armor: finite(stats.armor),
      magicResist: finite(stats.magicResist),
      attackSpeed: finite(stats.attackSpeed),
      attackRange: finite(stats.range),
      critChance: finite(stats.critChance) === null ? null : finite(stats.critChance) * 100
    },
    ability: {
      name: lookup?.ability?.name ?? null,
      type: null,
      description,
      iconUrl: null,
      sourceTokens: [],
      unresolvedTokens: [],
      scalingReferences: [],
      numericFormulaComplete: !description.includes("?")
    },
    iconUrl: row ? communityDragonAssetUrl(row.squareIconPath ?? row.squareSplashIconPath, channel) : null,
    source
  };
}

const STAT_ICON_LABELS = Object.freeze({
  ad: "攻击力",
  attackdamage: "攻击力",
  ap: "法术强度",
  abilitypower: "法术强度",
  armor: "护甲",
  mr: "魔抗",
  magicresist: "魔抗",
  as: "攻击速度",
  attackspeed: "攻击速度",
  hp: "生命值",
  health: "生命值",
  mana: "法力值",
  crit: "暴击率",
  critchance: "暴击率",
  omnivamp: "全能吸血",
  durability: "伤害减免",
  dr: "伤害减免",
  damageamp: "伤害增幅",
  da: "伤害增幅"
});

function renderLookupStatLine(statLine, lookup) {
  if (!statLine) return "";
  const parts = [];
  for (const match of String(statLine).matchAll(/<TFTCurveTable\b([^>]*)\/?\s*>/gi)) {
    const attributes = match[1] ?? "";
    const row = attributes.match(/\brow="([^"]+)"/i)?.[1];
    const column = attributes.match(/\bcolumn="([^"]+)"/i)?.[1] ?? null;
    const format = attributes.match(/\bformat="([^"]+)"/i)?.[1] ?? "";
    const icon = attributes.match(/\bicon="([^"]+)"/i)?.[1] ?? "";
    const raw = row ? curveValue(lookup, row, column) : null;
    const number = finite(raw);
    let formatted = raw;
    if (number !== null && /percentminusone/i.test(format)) {
      formatted = `${formatConstant((number - 1) * 100)}%`;
    } else if (number !== null && /percent/i.test(format)) {
      formatted = `${formatConstant(number * 100)}%`;
    } else if (number !== null) {
      formatted = formatConstant(number);
    }
    if (!formatted || formatted === "?") continue;
    const iconKey = icon.replace(/^icon\./i, "").toLowerCase();
    const label = STAT_ICON_LABELS[iconKey] ?? STAT_ICON_LABELS[String(row ?? "").replace(/[^a-z]/gi, "").toLowerCase()] ?? "";
    const signed = /^[+-]/.test(String(formatted)) ? String(formatted) : `+${formatted}`;
    parts.push(label ? `${signed}${label}` : signed);
  }
  return parts.join("、");
}

const AUGMENT_RARITY_LABELS = Object.freeze({
  silver: "白银",
  gold: "黄金",
  prismatic: "棱彩"
});

function normalizeAugmentRarity(value) {
  const normalized = String(value ?? "").trim().toLowerCase();
  if (normalized === "3" || /prismatic|orange|彩色|棱彩/u.test(normalized)) return "prismatic";
  if (normalized === "2" || /gold|金色|黄金/u.test(normalized)) return "gold";
  if (normalized === "1" || /silver|银色|白银/u.test(normalized)) return "silver";
  return "unknown";
}

export function buildAugmentLookupDetails(augmentRows = [], source = null) {
  const augments = new Map();
  if (!Array.isArray(augmentRows)) return augments;
  for (const row of augmentRows) {
    const apiName = String(row?.apiName ?? "").trim();
    if (!apiName || row?.disabled === true) continue;
    const override = augmentAliasOverrideByApiName.get(apiName);
    const rarity = normalizeAugmentRarity(row?.rarity ?? row?.tier);
    const description = renderLookupText(row?.desc ?? row?.description, row) || null;
    const name = String(override?.zhName ?? row?.name ?? row?.en_name ?? apiName).trim();
    augments.set(apiName, {
      apiName,
      name,
      enName: row?.en_name ? String(row.en_name).trim() : null,
      aliases: compact([
        name,
        row?.name,
        row?.en_name,
        ...(override?.aliases ?? [])
      ]),
      rarity,
      tierLabel: AUGMENT_RARITY_LABELS[rarity] ?? null,
      description,
      tags: Array.isArray(row?.tags) ? row.tags.map(String) : [],
      ...(source ? { source } : {})
    });
  }
  return augments;
}

export function buildPbeLookupDetails(lookup, { tftSet, locale, channel = "pbe", assetResolver }) {
  const metadata = lookup?._metadata;
  const requirePbePatch = channel === "pbe";
  if (metadata?.set !== tftSet || (requirePbePatch && metadata?.patch !== "pbe")
      || !lookup.units?.some(unit => unit.shopUnit) || !lookup.traits?.length || !lookup.items?.length) {
    throw Object.assign(new Error("当前赛季目录暂不可用"), { statusCode: 503, code: "pbe_catalog_unavailable" });
  }
  const url = `https://data.metatft.com/lookups/${tftSet}_${channel}_${locale}.json`;
  const upstreamPatch = metadata?.patch != null ? String(metadata.patch) : null;
  // MetaTFT's live ("latest") lookup payload may retain _metadata.patch === "pbe";
  // keep the catalog available while recording provenance mismatch for diagnostics.
  const upstreamPatchMismatch = !requirePbePatch && (
    String(upstreamPatch ?? "").toLowerCase() === "pbe"
    || /\.pbe\b/iu.test(String(metadata?.release ?? ""))
  );
  const warnings = upstreamPatchMismatch ? ["lookup_upstream_pbe_metadata_on_live_channel"] : [];
  const source = {
    season: tftSet,
    channel,
    version: metadata.release,
    upstreamPatch,
    ...(upstreamPatchMismatch ? { upstreamPatchMismatch: true } : {}),
    updatedAt: metadata.generated,
    url,
    sources: [url]
  };
  const units = new Map(lookup.units.filter(unit => unit.shopUnit && unit.apiName)
    .map(unit => [unit.apiName, lookupUnitDetail(unit.apiName, unit, source)]));
  const traits = new Map(lookup.traits.filter(trait => trait.apiName).map(trait => [trait.apiName, {
    apiName: trait.apiName,
    name: trait.name,
    type: trait.type,
    description: renderLookupText(trait.desc, trait),
    levels: (trait.effects ?? []).map(tier => ({
      units: tier.minUnits,
      effect: renderLookupText(tier.desc, trait),
      style: normalizeTraitStyle(tier.style),
      styleIndex: tier.style
    })),
    source
  }]));
  const itemRows = new Map(lookup.items.filter(row => row?.apiName).map(row => [row.apiName, row]));
  const itemLabel = row => ({ apiName: row.apiName, name: row.name ?? row.apiName, enName: row.en_name,
    iconUrl: assetResolver?.resolveItem(row.apiName).iconUrl ?? null });
  const items = new Map();
  for (const row of itemRows.values()) {
    const ids = row.composition;
    const known = Array.isArray(ids) && (ids.length === 0 || (ids.length === 2 && ids.every(id => itemRows.has(id))));
    const descText = renderLookupText(row.desc, row);
    const statSummary = renderLookupStatLine(row.statLine, row);
    const effect = statSummary && descText && !/^[+-]\d/.test(descText)
      ? `${statSummary}。${descText}`
      : (descText || statSummary || null);
    items.set(row.apiName, {
      ...itemLabel(row),
      description: effect,
      effect,
      statSummary: statSummary || null,
      unique: Boolean(row.unique),
      craftable: Array.isArray(ids) && ids.length === 2,
      numericFormulaComplete: Boolean(effect) && !effect.includes("?"),
      unresolvedTokens: [],
      recipeStatus: known ? "known" : "unknown",
      recipe: known ? ids.map(id => itemLabel(itemRows.get(id))) : [],
      source,
      sourceUrl: source.url
    });
  }
  Object.defineProperty(items, "meta", {
    value: Object.freeze({ ...source, sourceUrl: source.url }),
    enumerable: false,
    configurable: false,
    writable: false
  });
  const encounters = new Map((lookup.encounters ?? [])
    .filter((row) => row?.apiName)
    .map((row) => [row.apiName, {
      apiName: row.apiName,
      name: row.name ?? row.en_name ?? row.apiName,
      enName: row.en_name ?? null,
      description: renderLookupText(row.desc ?? row.postSpawnDesc, row),
      postSpawnDescription: renderLookupText(row.postSpawnDesc, row) || null,
      tags: Array.isArray(row.tags) ? [...row.tags] : []
    }]));
  const roles = new Map(Object.entries(lookup.roles ?? {})
    .filter(([, row]) => row && typeof row === "object")
    .map(([apiName, row]) => [apiName, {
      apiName,
      name: row.name ?? row.en_name ?? apiName,
      enName: row.en_name ?? null,
      description: renderLookupText(row.desc, row),
      resourceType: row.resourceType ?? null
    }]));
  const augments = buildAugmentLookupDetails(lookup.augments, source);
  return { units, traits, items, augments, encounters, roles, meta: source, warnings };
}

export function buildCommunityDragonEntityDetails(payloads = {}, options = {}) {
  const tftSet = options.tftSet ?? "TFTSet18";
  const plannerRows = Array.isArray(payloads?.teamplanner?.[tftSet])
    ? payloads.teamplanner[tftSet]
    : [];
  const traitRows = Array.isArray(payloads?.traits) ? payloads.traits : [];
  const lookupPayload = payloads?.lookup ?? {};
  const source = sourceRecord({ ...options, tftSet });
  const units = new Map();
  const traits = new Map();

  for (const row of plannerRows) {
    const apiName = String(row?.character_id ?? "").trim();
    if (!apiName) continue;
    const lookup = lookupUnit(apiName, lookupPayload.units);
    units.set(apiName, lookupUnitDetail(apiName, lookup, source, row, sourceUrls(options).channel));
  }

  for (const row of traitRows) {
    if (row?.set !== tftSet) continue;
    const apiName = String(row?.trait_id ?? "").trim();
    if (!apiName) continue;
    const lookup = (lookupPayload.traits ?? []).find((entry) => entry?.apiName === apiName) ?? null;
    const innate = row.innate_trait_sets?.[0] ?? null;
    const baseConstants = constantsMap(innate);
    const parts = String(row.tooltip_text ?? "").split(/<br\s*\/?\s*>/i);
    const description = renderCommunityDragonText(parts[0], baseConstants);
    const rows = [...String(row.tooltip_text ?? "").matchAll(/<row>([\s\S]*?)<\/row>/gi)].map((match) => match[1]);
    const levels = (row.conditional_trait_sets ?? []).map((tier, index) => {
      const constants = constantsMap(innate, tier);
      constants.set("MinUnits", finite(tier.min_units));
      constants.set("MaxUnits", finite(tier.max_units));
      const lookupEffect = lookup?.effects?.[index] ?? null;
      const lookupText = renderLookupText(lookupEffect?.desc, lookup);
      const displayedUnits = finite(lookupText.match(/^\s*\((\d+)\)/)?.[1]);
      const units = displayedUnits ?? finite(tier.min_units);
      const communityText = renderCommunityDragonText(rows[index] ?? row.tooltip_text, constants);
      return {
        units,
        effect: communityText.replace(/^\s*\(\d+\)/, `(${units})`),
        style: normalizeTraitStyle(tier.style_name),
        styleIndex: finite(tier.style_idx)
      };
    }).filter((level) => level.units !== null);
    traits.set(apiName, {
      apiName,
      name: row.display_name ?? apiName,
      type: null,
      description,
      levels,
      iconUrl: communityDragonAssetUrl(row.icon_path, sourceUrls(options).channel),
      source: { ...source, url: source.sources[1] }
    });
  }

  const augments = buildAugmentLookupDetails(lookupPayload.augments, source);
  return {
    units,
    traits,
    ...(augments.size ? { augments } : {}),
    meta: source
  };
}

export async function fetchCommunityDragonEntityDetails(options = {}) {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetchImpl !== "function") throw new Error("CommunityDragon entity details require fetch");
  const timeoutMs = Math.max(1000, Number(options.timeoutMs ?? 15000));
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  const urls = sourceUrls(options);
  try {
    const [teamplannerResponse, traitsResponse, lookup] = await Promise.all([
      fetchImpl(options.teamplannerUrl ?? urls.teamplanner, { signal: controller.signal }),
      fetchImpl(options.traitsUrl ?? urls.traits, { signal: controller.signal }),
      Promise.resolve(options.lookupPromise ?? options.lookup ?? null)
    ]);
    for (const response of [teamplannerResponse, traitsResponse]) {
      if (!response.ok) throw new Error(`CommunityDragon entity details request failed: ${response.status} ${response.statusText}`);
    }
    return buildCommunityDragonEntityDetails({
      teamplanner: await teamplannerResponse.json(),
      traits: await traitsResponse.json(),
      lookup
    }, options);
  } catch (error) {
    if (error?.name === "AbortError") throw new Error(`CommunityDragon entity details request timed out after ${timeoutMs}ms`);
    const localCachePaths = options.localCachePaths;
    if (localCachePaths?.teamplanner && localCachePaths?.traits) {
      const readJsonFile = options.readJsonFile ?? (async (path) => JSON.parse(await readFile(path, "utf8")));
      try {
        const [teamplanner, traits] = await Promise.all([
          readJsonFile(localCachePaths.teamplanner),
          readJsonFile(localCachePaths.traits)
        ]);
        let lookup = options.lookup ?? null;
        if (!lookup && options.lookupPromise) {
          try {
            lookup = await Promise.resolve(options.lookupPromise);
          } catch {
            lookup = null;
          }
        }
        if (!lookup && localCachePaths.lookup) lookup = await readJsonFile(localCachePaths.lookup);
        return buildCommunityDragonEntityDetails({ teamplanner, traits, lookup }, {
          ...options,
          updatedAt: options.localCacheUpdatedAt ?? options.updatedAt ?? null
        });
      } catch {
        // Preserve the original remote failure when neither source is usable.
      }
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}
import { readFile } from "node:fs/promises";
