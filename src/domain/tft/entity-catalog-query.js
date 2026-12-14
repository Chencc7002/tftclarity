import { normalizeAlias } from "../../core/normalizer.js";
import { akaliAliases, akaliForm } from "../../react/entity-confirmation.js";
import { applyEntityNameCandidates, normalizeEntityNameResolutionMode } from "./entity-name-candidates.js";

const ENTITY_TYPES = new Set(["unit", "item", "trait", "augment"]);
const MAX_LIMIT = 200;
const AUGMENT_SUFFIX_NOISE = /(?:海克斯(?:强化)?|强化符文|强化|符文)$/u;

function array(value) {
  return Array.isArray(value) ? value : value === undefined || value === null ? [] : [value];
}
function baseTraitId(value) {
  return String(value ?? "").replace(/_\d+$/, "");
}

function displayName(record = {}) {
  return record.preferredDisplayName
    ?? record.shortName
    ?? record.zhName
    ?? record.displayName
    ?? record.name
    ?? record.apiName;
}

function augmentCatalogRecords(catalog, details) {
  const byApiName = new Map();
  for (const row of array(catalog?.augments)) {
    const apiName = String(row?.apiName ?? "").trim();
    if (apiName) byApiName.set(apiName, row);
  }
  for (const [apiName, official] of details?.augments?.entries?.() ?? []) {
    const existing = byApiName.get(apiName) ?? {};
    byApiName.set(apiName, {
      ...official,
      ...existing,
      apiName,
      name: displayName({ ...official, ...existing }),
      aliases: [...new Set([...(official?.aliases ?? []), ...(existing?.aliases ?? [])])]
    });
  }
  return [...byApiName.values()];
}

function catalogRecords(catalog, entityType, details) {
  if (entityType === "unit") return array(catalog?.units);
  if (entityType === "item") return array(catalog?.items);
  if (entityType === "augment") return augmentCatalogRecords(catalog, details);
  return array(catalog?.traits);
}

function canonicalApiName(record, entityType) {
  return entityType === "trait"
    ? baseTraitId(record?.apiName ?? record?.filterId)
    : String(record?.apiName ?? "");
}

const EMBLEM_STEM_SYNONYMS = Object.freeze({
  真实伤害: ["真伤"],
  心之钢: ["心钢"],
  独立音乐人: ["独立"],
  编舞师: ["编舞者", "编舞"],
  迅击鼓手: ["迅疾鼓手", "鼓手", "迅击"],
  大触打击乐: ["大触", "打击乐"],
  高能流行: ["高能", "超流行"],
  古典乐: ["古典", "古典音乐"],
  爵士乐: ["爵士"],
  五杀乐队: ["五杀", "五杀摇滚"],
  摇滚恶魔: ["恶魔摇滚"],
  花式射手: ["花式", "弹射射手"],
  音乐制作人: ["制作人"],
  电子舞曲: ["电音", "EDM"],
  舞者: ["狂舞手"],
  天才: ["神童"],
  非主流: ["叛逆者"]
});

function derivedEmblemAliases(record, entityType) {
  if (entityType !== "item") return [];
  const rawNames = [
    record?.preferredDisplayName,
    record?.shortName,
    record?.zhName,
    record?.displayName,
    record?.name,
    ...(record?.aliases ?? [])
  ].filter(Boolean).map(String);
  const derived = [];
  for (const name of rawNames) {
    const match = /^(.{1,12}?)(?:纹章|徽章)$/u.exec(name.trim());
    if (!match) continue;
    const stem = match[1].trim();
    if (!stem) continue;
    const stems = [stem, ...(EMBLEM_STEM_SYNONYMS[stem] ?? [])];
    const shortStem = stem.replace(/(?:乐队|音乐|流行|摇滚)$/u, "");
    if (shortStem && shortStem !== stem && shortStem.length >= 2) {
      stems.push(shortStem);
    }
    for (const candidateStem of new Set(stems)) {
      derived.push(
        `${candidateStem}纹章`,
        `${candidateStem}徽章`,
        `${candidateStem}转`,
        `${candidateStem}转职`
      );
    }
  }
  return derived;
}

function unitTraitNames(record, catalog, details) {
  const apiName = String(record?.apiName ?? "");
  const official = details?.units?.get?.(apiName) ?? {};
  const names = [
    ...array(official.traitNames),
    ...array(record?.traitNames)
  ].map(String).filter(Boolean);
  if (names.length) return [...new Set(names)];
  return [...new Set(array(record?.traits).map((traitId) => {
    const id = baseTraitId(traitId);
    const trait = catalog?.traitByFilterId?.get?.(String(traitId))
      ?? catalog?.traitByApiName?.get?.(id);
    return trait ? String(displayName(trait)) : "";
  }).filter(Boolean))];
}

function buildDuplicateUnitDisambiguation(records, catalog, details) {
  const groups = new Map();
  for (const record of records) {
    const key = normalizeAlias(displayName(record));
    if (!key) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(record);
  }
  const byApiName = new Map();
  for (const record of records) {
    const apiName = canonicalApiName(record, "unit");
    if (!apiName) continue;
    const baseName = String(displayName(record));
    const peers = groups.get(normalizeAlias(baseName)) ?? [record];
    const form = akaliForm(apiName);
    const extraAliases = [...akaliAliases(apiName)];
    let candidateName = form?.name ?? baseName;
    if (peers.length > 1) {
      const peerTraitSets = peers.map((peer) => new Set(unitTraitNames(peer, catalog, details)));
      const ownTraits = unitTraitNames(record, catalog, details);
      const distinguishingTraits = ownTraits.filter((trait) => (
        peerTraitSets.some((set) => !set.has(trait))
      ));
      for (const trait of distinguishingTraits) {
        extraAliases.push(`${trait}${baseName}`, `${trait} ${baseName}`, `${trait}的${baseName}`, `${trait}·${baseName}`, `${baseName}${trait}`);
      }
      if (!form && distinguishingTraits.length) {
        const trait = distinguishingTraits[0];
        candidateName = /[a-z0-9]$/iu.test(trait) ? `${trait} ${baseName}` : `${trait}${baseName}`;
      }
    }
    byApiName.set(apiName, {
      candidateName,
      extraAliases: [...new Set(extraAliases)]
    });
  }
  return byApiName;
}

function derivedAugmentAliases(record, entityType) {
  if (entityType !== "augment") return [];
  const rawNames = [
    record?.preferredDisplayName,
    record?.shortName,
    record?.zhName,
    record?.displayName,
    record?.name,
    ...(record?.aliases ?? [])
  ].filter(Boolean).map(String);
  const derived = [];
  for (const name of rawNames) {
    const match = /^(.{1,12}?)(之(徽|冕|环|魂))$/u.exec(name.trim());
    if (!match) continue;
    const stem = match[1].trim();
    const fullSuffix = match[2];
    const shortSuffix = match[3];
    if (!stem) continue;
    const stems = [stem, ...(EMBLEM_STEM_SYNONYMS[stem] ?? [])];
    const shortStem = stem.replace(/(?:乐队|音乐|流行|摇滚)$/u, "");
    if (shortStem && shortStem !== stem && shortStem.length >= 2) {
      stems.push(shortStem);
    }
    for (const candidateStem of new Set(stems)) {
      derived.push(`${candidateStem}${fullSuffix}`, `${candidateStem}${shortSuffix}`);
    }
  }
  return derived;
}

function recordAliases(record, entityType, extraAliases = []) {
  return [
    canonicalApiName(record, entityType),
    record?.apiName,
    record?.preferredDisplayName,
    record?.shortName,
    record?.zhName,
    record?.displayName,
    record?.name,
    ...(record?.aliases ?? []),
    ...derivedEmblemAliases(record, entityType),
    ...derivedAugmentAliases(record, entityType),
    ...extraAliases
  ].filter(Boolean).map(String);
}

function normalizedEntityQueryCandidates(inputName, entityType) {
  const primary = normalizeAlias(inputName);
  if (!primary || entityType !== "augment") return [primary];
  const stripped = normalizeAlias(String(inputName ?? "").trim().replace(AUGMENT_SUFFIX_NOISE, ""));
  return stripped && stripped.length >= 2 && stripped !== primary
    ? [primary, stripped]
    : [primary];
}

function exactAliasResolution(catalog, entityType, requestedNames, details) {
  const records = catalogRecords(catalog, entityType, details).filter((record) => record?.current !== false);
  const unitDisambiguation = entityType === "unit"
    ? buildDuplicateUnitDisambiguation(records, catalog, details)
    : null;
  const requests = requestedNames.map((inputName) => {
    const queryCandidates = normalizedEntityQueryCandidates(inputName, entityType);
    const normalizedName = queryCandidates[0];
    const byApiName = new Map();
    for (const targetKey of queryCandidates) {
      if (byApiName.size > 0) break;
      for (const record of records) {
        const apiName = canonicalApiName(record, entityType);
        const disambiguation = unitDisambiguation?.get(apiName);
        const matchedAlias = recordAliases(record, entityType, disambiguation?.extraAliases).find((alias) => (
          normalizeAlias(alias) === targetKey
        ));
        if (!matchedAlias || !apiName || byApiName.has(apiName)) continue;
        byApiName.set(apiName, {
          apiName,
          name: String(disambiguation?.candidateName ?? displayName(record)),
          matchedAlias
        });
      }
    }
    const exactMatchCount = byApiName.size;
    if (exactMatchCount === 0) {
      for (const targetKey of queryCandidates) {
        if (byApiName.size > 0) break;
        for (const record of records) {
          const matchedAlias = array(record?.fuzzyAliases).find((alias) => (
            normalizeAlias(alias) === targetKey
          ));
          const apiName = canonicalApiName(record, entityType);
          if (!matchedAlias || !apiName || byApiName.has(apiName)) continue;
          const disambiguation = unitDisambiguation?.get(apiName);
          byApiName.set(apiName, {
            apiName,
            name: String(disambiguation?.candidateName ?? displayName(record)),
            matchedAlias,
            matchType: "curated_fuzzy_alias"
          });
        }
      }
    }
    const candidates = [...byApiName.values()].sort((left, right) => (
      left.apiName.localeCompare(right.apiName)
    ));
    return {
      inputName,
      normalizedName,
      // Curated fuzzy aliases supply stable candidates but deliberately require
      // confirmation. They never acquire exact-alias authority implicitly.
      status: exactMatchCount === 1 ? "resolved" : candidates.length ? "ambiguous" : "not_found",
      candidates
    };
  });
  return { mode: "exact_alias", requests };
}

function traitNamesFor(filters, catalog) {
  return array(filters?.traits).flatMap((value) => {
    const id = baseTraitId(value);
    const record = catalog?.traitByFilterId?.get?.(String(value))
      ?? catalog?.traitByApiName?.get?.(id);
    return [String(value), id, record?.zhName, record?.displayName, ...(record?.aliases ?? [])]
      .filter(Boolean)
      .map(String);
  });
}

function matchesRequestedTraits(unit, requestedIds, requestedNames) {
  if (!requestedIds.length) return true;
  const unitIds = new Set(array(unit.traits).flatMap((value) => [String(value), baseTraitId(value)]));
  const unitNames = new Set(array(unit.traitNames).map(String));
  return requestedIds.every((value) => {
    const id = baseTraitId(value);
    if (unitIds.has(String(value)) || unitIds.has(id)) return true;
    return requestedNames.some((name) => unitNames.has(name));
  });
}

function project(record, projection) {
  const fields = array(projection).map(String).filter(Boolean);
  if (!fields.length) return record;
  return Object.fromEntries(fields.filter((field) => field in record).map((field) => [field, record[field]]));
}

function compare(sort) {
  const descending = String(sort ?? "").endsWith("_desc");
  const field = String(sort ?? "").replace(/_(?:asc|desc)$/, "") || "name";
  return (left, right) => {
    const a = left?.[field];
    const b = right?.[field];
    const value = typeof a === "number" && typeof b === "number"
      ? a - b
      : String(a ?? "").localeCompare(String(b ?? ""), "zh-CN", { numeric: true, sensitivity: "base" });
    return descending ? -value : value;
  };
}

function unitRecords(catalog, details) {
  return (catalog?.units ?? []).map((unit) => {
    const official = details?.units?.get?.(unit.apiName) ?? {};
    const traits = array(unit.traits);
    const traitNames = array(official.traitNames ?? unit.traitNames);
    const traitCount = traitNames.length || traits.length;
    return {
      apiName: unit.apiName,
      name: displayName({ ...unit, ...official }),
      cost: Number.isFinite(Number(official.cost ?? unit.cost)) ? Number(official.cost ?? unit.cost) : null,
      traits,
      traitNames,
      traitCount,
      current: unit.current !== false
    };
  });
}

function itemRecords(catalog, details) {
  return (catalog?.items ?? []).map((item) => {
    const official = details?.items?.get?.(item.apiName) ?? {};
    return {
      apiName: item.apiName,
      name: displayName({ ...item, ...official }),
      category: item.category ?? official.category ?? "unknown",
      components: array(official.components ?? official.recipe ?? item.components),
      current: item.current !== false,
      obtainable: item.obtainable !== false
    };
  });
}

function traitRecords(catalog, details) {
  const grouped = new Map();
  for (const trait of catalog?.traits ?? []) {
    const apiName = baseTraitId(trait.apiName ?? trait.filterId);
    if (!apiName || grouped.has(apiName)) continue;
    const official = details?.traits?.get?.(apiName) ?? {};
    grouped.set(apiName, {
      apiName,
      name: displayName({ ...trait, ...official }),
      description: official.description ?? trait.description ?? null,
      levels: array(official.levels ?? trait.levels),
      current: trait.current !== false
    });
  }
  return [...grouped.values()];
}

function augmentRecords(catalog, details) {
  return augmentCatalogRecords(catalog, details).map((augment) => {
    const official = details?.augments?.get?.(augment.apiName) ?? {};
    const rarity = augment.rarity ?? official.rarity ?? "unknown";
    return {
      apiName: augment.apiName,
      name: displayName({ ...official, ...augment }),
      enName: augment.enName ?? official.enName ?? null,
      rarity,
      tierLabel: augment.tierLabel ?? official.tierLabel ?? null,
      category: rarity,
      description: official.description ?? augment.description ?? null,
      tags: array(official.tags ?? augment.tags),
      current: augment.current !== false
    };
  });
}

export function queryEntityCatalog({ catalog, details, input = {}, updatedAt, nameResolution = {} } = {}) {
  const entityType = String(input.entityType ?? "");
  if (!ENTITY_TYPES.has(entityType)) throw new TypeError("entityType must be unit, item, trait or augment");
  const filters = input.filters && typeof input.filters === "object" ? input.filters : {};
  const requestedTraitIds = array(filters.traits).map(String);
  const requestedTraitNames = traitNamesFor(filters, catalog);
  const requestedNames = array(filters.names).map(String);
  if (requestedNames.length && array(filters.apiNames).length) {
    throw new TypeError("filters.names and filters.apiNames are mutually exclusive");
  }
  let resolution = requestedNames.length
    ? exactAliasResolution(catalog, entityType, requestedNames, details)
    : null;
  let results = entityType === "unit"
    ? unitRecords(catalog, details)
    : entityType === "item"
      ? itemRecords(catalog, details)
      : entityType === "augment"
        ? augmentRecords(catalog, details)
        : traitRecords(catalog, details);
  results = results.filter((record) => {
    if (filters.cost !== undefined && !array(filters.cost).map(Number).includes(Number(record.cost))) return false;
    if (filters.traitCount !== undefined && entityType === "unit" && !array(filters.traitCount).map(Number).includes(Number(record.traitCount))) return false;
    if (filters.apiNames && !array(filters.apiNames).map(String).includes(record.apiName)) return false;
    if (filters.categories && !array(filters.categories).map(String).includes(record.category)) return false;
    if (filters.current !== undefined && record.current !== filters.current) return false;
    if (filters.obtainable !== undefined && record.obtainable !== filters.obtainable) return false;
    return entityType !== "unit" || matchesRequestedTraits(record, requestedTraitIds, requestedTraitNames);
  });
  if (resolution && normalizeEntityNameResolutionMode(nameResolution.mode) !== "off") {
    const eligibleIds = new Set(results.filter(record => record.current !== false).map(record => record.apiName));
    const currentCatalogRecords = catalogRecords(catalog, entityType, details)
      .filter(record => record.current !== false && eligibleIds.has(canonicalApiName(record, entityType)));
    const unitDisambiguation = entityType === "unit"
      ? buildDuplicateUnitDisambiguation(currentCatalogRecords, catalog, details)
      : null;
    const entries = currentCatalogRecords.map(record => {
      const apiName = canonicalApiName(record, entityType);
      const disambiguation = unitDisambiguation?.get(apiName);
      return {
        apiName,
        name: String(disambiguation?.candidateName ?? displayName(record)),
        aliases: recordAliases(record, entityType, disambiguation?.extraAliases)
      };
    });
    resolution = applyEntityNameCandidates({ catalog, entityType, entries, resolution, options: nameResolution });
  }
  if (resolution) {
    const resolvedApiNames = new Set(resolution.requests.flatMap(request => request.candidates.map(candidate => candidate.apiName)));
    results = results.filter(record => resolvedApiNames.has(record.apiName));
  }
  results.sort(compare(input.sort));
  const limit = Math.max(1, Math.min(MAX_LIMIT, Number.isInteger(input.limit) ? input.limit : MAX_LIMIT));
  results = results.slice(0, limit).map((record) => project(record, input.projection));
  return {
    type: "entity_catalog_results",
    source: "official_tft_catalog",
    updatedAt: updatedAt ?? details?.meta?.updatedAt ?? new Date().toISOString(),
    entityType,
    filters: structuredClone(filters),
    ...(resolution ? { requestedNames: [...requestedNames], resolution } : {}),
    results,
    total: results.length
  };
}
