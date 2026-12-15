import { normalizeAlias } from "../../core/normalizer.js";

const GENERIC_COMPOSITION_WORDS = /(?:阵容|体系|玩法|组合|套路|comp(?:osition)?)/giu;
const LEADING_CLIENT_PREFIX = /^(?:金铲铲(?:之战)?|云顶(?:之弈)?|tft)(?:里|中|的)?/iu;
const BROAD_COMPOSITION_OVERVIEW_TOKENS = /(?:金铲铲(?:之战)?|云顶(?:之弈)?|tft|s\d+|set\s*\d+|当前|目前|最新|现在|今日|今天|本|新|版本|赛季|环境|热门|强势|上分|吃鸡|登顶|前四|胜率|最强|厉害|好用|好玩|稳定|主流|梯度|排行|排名|榜单|推荐|盘点|汇总|总览|赌狗|低费|追三|d牌|搜牌|reroll|84|95|八四|九五|阵容|体系|玩法|组合|套路|有什么|有哪些|什么|哪些|几套|一下|求|看看|查看|查询|玩|的|里|中|吗|呢|啊|吧|meta|best|top|comps?|compositions?)/giu;

export function isBroadCompositionOverviewMention(value) {
  const normalized = normalizeAlias(value);
  if (!normalized) return false;
  return normalized.replace(BROAD_COMPOSITION_OVERVIEW_TOKENS, "").trim().length === 0;
}

function compact(value) {
  const normalized = normalizeAlias(value);
  if (!normalized || isBroadCompositionOverviewMention(normalized)) return "";
  const withoutClientPrefix = normalized.replace(LEADING_CLIENT_PREFIX, "");
  const target = withoutClientPrefix || normalized;
  if (isBroadCompositionOverviewMention(target)) return "";
  return target.replace(GENERIC_COMPOSITION_WORDS, "");
}

function compactIdentity(value) {
  return compact(String(value ?? "").replace(/\s+路\s+/gu, " "));
}

function values(record, fallbacks = []) {
  return [...new Set([
    ...fallbacks,
    record?.zhName,
    record?.displayName,
    record?.name,
    ...(record?.aliases ?? [])
  ].map(compact).filter(Boolean))];
}

function unitRecord(catalog, apiName) {
  return catalog?.unitByApiName?.get?.(apiName) ?? null;
}

function traitRecord(catalog, trait = {}) {
  return catalog?.traitByFilterId?.get?.(trait.filterId)
    ?? catalog?.traitByApiName?.get?.(trait.apiName)
    ?? null;
}

function isMatchableEntityAlias(alias) {
  if (!alias || alias.length < 2) return false;
  if (/^(?:tft\d*|da|cluster)/iu.test(alias)) return false;
  return true;
}

function multiEntityIntersectionScore(comp, catalog, query) {
  if (!query || query.length < 3) return null;
  const coreUnitSet = new Set((comp.coreBuilds ?? []).map((b) => b.unitApiName).filter(Boolean));
  const compNameCompact = compactIdentity(comp.name);
  let matchedUnits = 0;
  let matchedCoreUnits = 0;
  for (const unit of comp.units ?? []) {
    const unitAliases = values(unitRecord(catalog, unit.apiName), [unit.name]).filter(isMatchableEntityAlias);
    if (unitAliases.some((alias) => query.includes(alias))) {
      matchedUnits += 1;
      if (coreUnitSet.has(unit.apiName) || unitAliases.some((alias) => compNameCompact.includes(alias))) {
        matchedCoreUnits += 1;
      }
    }
  }
  let matchedTraits = 0;
  let tierBonus = 0;
  for (const trait of comp.traits ?? []) {
    const traitAliases = values(traitRecord(catalog, trait), [trait.name]).filter(isMatchableEntityAlias);
    const hitAlias = traitAliases.find((alias) => query.includes(alias));
    if (hitAlias) {
      matchedTraits += 1;
      const tierMatch = new RegExp(`(\\d{1,2})${hitAlias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "u").exec(query);
      if (tierMatch && Number(trait.tier ?? 0) >= Number(tierMatch[1])) {
        tierBonus = 2;
      }
    }
  }
  const totalMatched = matchedUnits + matchedTraits;
  if (totalMatched < 2 && !(matchedTraits === 1 && tierBonus > 0)) return null;
  const rawScore = 72 + (matchedUnits * 8) + (matchedTraits * 6) + Math.min(4, matchedCoreUnits) + tierBonus;
  return {
    score: Math.min(98, rawScore),
    matchedBy: "multi_entity_intersection"
  };
}

function collectKnownEntityAliases(candidates, catalog) {
  const aliases = new Set();
  for (const record of catalog?.unitByApiName?.values?.() ?? []) {
    for (const alias of values(record)) {
      if (isMatchableEntityAlias(alias)) aliases.add(alias);
    }
  }
  for (const record of catalog?.traitByApiName?.values?.() ?? []) {
    for (const alias of values(record)) {
      if (isMatchableEntityAlias(alias)) aliases.add(alias);
    }
  }
  for (const record of catalog?.traitByFilterId?.values?.() ?? []) {
    for (const alias of values(record)) {
      if (isMatchableEntityAlias(alias)) aliases.add(alias);
    }
  }
  for (const comp of candidates ?? []) {
    for (const unit of comp?.units ?? []) {
      for (const alias of values(unitRecord(catalog, unit.apiName), [unit.name])) {
        if (isMatchableEntityAlias(alias)) aliases.add(alias);
      }
    }
    for (const trait of comp?.traits ?? []) {
      for (const alias of values(traitRecord(catalog, trait), [trait.name])) {
        if (isMatchableEntityAlias(alias)) aliases.add(alias);
      }
    }
  }
  return [...aliases];
}

function remainderHasUnmatchedEntity(query, matchedAlias, compOwnAliases, knownEntityAliases) {
  let remainder = query.replace(matchedAlias, " ");
  for (const own of compOwnAliases) {
    if (remainder.includes(own)) remainder = remainder.replaceAll(own, " ");
  }
  const trimmed = remainder.trim();
  if (!trimmed) return false;
  return knownEntityAliases.some((entityAlias) => trimmed.includes(entityAlias));
}

function matchScore(comp, catalog, query, knownEntityAliases = []) {
  const identity = [...new Set([compact(comp.compId), compactIdentity(comp.name)].filter(Boolean))];
  const memberAliases = (comp.units ?? []).flatMap((unit) => (
    values(unitRecord(catalog, unit.apiName), [unit.apiName, unit.name])
  ));
  const traitAliases = (comp.traits ?? []).flatMap((trait) => (
    values(traitRecord(catalog, trait), [trait.apiName, trait.filterId, trait.name])
  ));
  if (identity.includes(query)) return { score: 100, matchedBy: "composition_identity" };
  const compOwnAliases = [...new Set([...identity, ...memberAliases, ...traitAliases])]
    .filter(isMatchableEntityAlias)
    .sort((left, right) => right.length - left.length);
  const hasPartialIdentity = identity.some((alias) => (
    alias.includes(query)
    || (query.includes(alias) && !remainderHasUnmatchedEntity(query, alias, compOwnAliases, knownEntityAliases))
  ));
  const intersection = multiEntityIntersectionScore(comp, catalog, query);
  if (intersection && (!hasPartialIdentity || intersection.score > 90)) {
    return intersection;
  }
  if (hasPartialIdentity) {
    return { score: 90, matchedBy: "composition_identity_partial" };
  }
  if (memberAliases.includes(query)) return { score: 70, matchedBy: "member_alias" };
  if (traitAliases.includes(query)) return { score: 65, matchedBy: "trait_alias" };
  if (memberAliases.some((alias) => alias.includes(query) || query.includes(alias))) {
    return { score: 55, matchedBy: "member_alias_partial" };
  }
  if (traitAliases.some((alias) => alias.includes(query) || query.includes(alias))) {
    return { score: 50, matchedBy: "trait_alias_partial" };
  }
  return null;
}

function itemizedEvidence(coreBuilds, apiName) {
  return (coreBuilds ?? [])
    .filter((build) => build.unitApiName === apiName)
    .sort((left, right) => Number(right.games ?? 0) - Number(left.games ?? 0))[0] ?? null;
}

function serializeMember(unit, comp, catalog, details, memberIndex) {
  const build = itemizedEvidence(comp.coreBuilds, unit.apiName);
  const official = details?.units?.get?.(unit.apiName) ?? unitRecord(catalog, unit.apiName);
  return {
    apiName: unit.apiName,
    name: unit.name,
    iconUrl: official?.iconUrl ?? unit.iconUrl ?? null,
    fallbackIconUrl: unit.fallbackIconUrl ?? null,
    targetStarLevel: unit.targetStarLevel ?? null,
    avgStarLevel: unit.avgStarLevel ?? null,
    core: Boolean(unit.core || build),
    relations: ["member_of_comp", ...(build ? ["itemized_core_candidate"] : [])],
    roleEvidence: {
      memberOfComp: "supported",
      itemizedCoreCandidate: build ? "supported" : "not_observed",
      coreMember: "unknown",
      primaryCarry: "unknown",
      primaryTank: "unknown",
      flexSlot: "unknown"
    },
    officialProfile: {
      cost: official?.cost ?? null,
      role: official?.role ?? null,
      traits: [...(official?.traitNames ?? official?.traits ?? [])]
    },
    itemizationEvidence: build ? {
      games: Number(build.games ?? 0),
      averagePlacement: build.avgPlacement ?? null,
      items: [...(build.items ?? [])],
      displayItems: (build.items ?? []).map((apiName) => ({
        apiName,
        name: catalog?.itemByApiName?.get?.(apiName)?.zhName ?? apiName,
        iconUrl: catalog?.itemByApiName?.get?.(apiName)?.iconUrl ?? null
      })),
      evidencePath: `/members/${memberIndex}/itemizationEvidence`
    } : null
  };
}

function serializeComposition(comp, catalog, details) {
  const members = (comp.units ?? []).map((unit, index) => (
    serializeMember(unit, comp, catalog, details, index)
  ));
  const itemized = members.filter((member) => (
    member.relations.includes("itemized_core_candidate")
  )).sort((left, right) => (
    Number(right.itemizationEvidence?.games ?? 0) - Number(left.itemizationEvidence?.games ?? 0)
    || String(left.apiName).localeCompare(String(right.apiName))
  ));
  const selected = itemized.slice(0, 5);
  return {
    compositionRef: {
      compId: comp.compId,
      name: comp.name,
      patch: comp.patch ?? "current",
      clusterId: comp.source?.clusterId ?? null
    },
    members,
    itemContentionQueryPlan: {
      schemaVersion: "item-contention-query-plan.v1",
      status: selected.length >= 2 ? "ready" : "insufficient_candidates",
      compositionId: comp.compId,
      selectionBasis: "itemized_core_candidate_games_desc",
      entities: selected.map((member) => ({ apiName: member.apiName, name: member.name })),
      apiNames: selected.map((member) => member.apiName),
      optionsPerUnit: 3,
      totalCandidateCount: itemized.length,
      omittedCandidateCount: Math.max(0, itemized.length - selected.length)
    },
    traits: (comp.traits ?? []).map((trait) => {
      const official = traitRecord(catalog, trait);
      return {
        apiName: trait.apiName,
        filterId: trait.filterId,
        name: trait.name,
        tier: trait.tier,
        iconUrl: official?.iconUrl ?? trait.iconUrl ?? null
      };
    }),
    stats: structuredClone(comp.stats ?? {}),
    source: structuredClone(comp.source ?? null)
  };
}

export function resolveCompositionMention(rankings, options = {}) {
  const candidates = Array.isArray(rankings?.candidates) ? rankings.candidates : [];
  const requestedLimit = Number(options.limit ?? 5);
  const limit = Number.isFinite(requestedLimit)
    ? Math.max(1, Math.min(5, Math.floor(requestedLimit)))
    : 5;
  const query = compact(options.mention);
  const knownEntityAliases = query ? collectKnownEntityAliases(candidates, options.catalog) : [];
  const scored = query
    ? candidates.map((comp) => ({ comp, ...matchScore(comp, options.catalog, query, knownEntityAliases) }))
      .filter((entry) => Number.isFinite(entry.score))
      .sort((left, right) => right.score - left.score
        || Number(right.comp.stats?.games ?? 0) - Number(left.comp.stats?.games ?? 0)
        || String(left.comp.compId).localeCompare(String(right.comp.compId)))
    : candidates.map((comp) => ({ comp, score: null, matchedBy: "unfiltered" }));
  const topScore = scored[0]?.score ?? null;
  const topMatches = topScore === null
    ? scored
    : scored.filter((entry) => entry.score === topScore);
  const status = !query
    ? "unfiltered"
    : !scored.length
      ? "not_found"
      : topMatches.length === 1
        ? "resolved"
        : "ambiguous";
  const selected = status === "resolved" ? scored.slice(0, 1) : scored.slice(0, limit);
  return {
    schemaVersion: "composition-resolution.v1",
    type: "composition_rankings",
    resolution: {
      mention: String(options.mention ?? ""),
      normalizedMention: query,
      status,
      matchedBy: status === "resolved" ? selected[0]?.matchedBy ?? null : null,
      candidateCount: scored.length
    },
    results: selected.map(({ comp }) => serializeComposition(
      comp,
      options.catalog,
      options.details
    )),
    source: structuredClone(rankings?.source ?? null),
    updatedAt: rankings?.source?.updatedAt ?? new Date().toISOString(),
    warnings: [
      ...(rankings?.warnings ?? []),
      ...(status === "not_found" ? ["composition_not_found"] : []),
      ...(status === "ambiguous" ? ["composition_ambiguous"] : [])
    ]
  };
}
