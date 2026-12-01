const POSITIONING_MIN_CELL = 1;
const POSITIONING_MAX_CELL = 28;

export const AUGMENT_TIER_ORDER = Object.freeze(["S", "A", "B", "C", "D"]);

export const COMP_DETAIL_ENDPOINT = "/tft-comps-api/comp_details";
export const COMP_AUGMENT_TIERS_ENDPOINT = "/tft-comps-api/comp_augment_tiers";

function asObject(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : null;
}

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function nullableString(value) {
  if (typeof value !== "string" && typeof value !== "number") return null;

  const normalized = String(value).trim();
  return normalized || null;
}

function parseCell(value) {
  let parsed = null;

  if (typeof value === "number" && Number.isInteger(value)) {
    parsed = value;
  } else if (typeof value === "string") {
    const normalized = value.trim();
    const cellMatch = /^cell_(\d+)$/i.exec(normalized);
    const numericValue = cellMatch ? cellMatch[1] : normalized;

    if (/^\d+$/.test(numericValue)) {
      parsed = Number(numericValue);
    }
  }

  return parsed >= POSITIONING_MIN_CELL && parsed <= POSITIONING_MAX_CELL
    ? parsed
    : null;
}

function parseCount(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

function normalizeFinalUnitApiNames(finalUnits) {
  const seen = new Set();
  const apiNames = [];

  for (const unit of asArray(finalUnits)) {
    const apiName = nullableString(
      typeof unit === "string" ? unit : unit?.apiName ?? unit?.api_name ?? unit?.id,
    );

    if (!apiName || seen.has(apiName)) continue;
    seen.add(apiName);
    apiNames.push(apiName);
  }

  return apiNames;
}

function buildSource({ endpoint, response, compId, clusterId }) {
  const root = asObject(response) ?? {};
  const results = asObject(root.results) ?? {};

  return {
    provider: "MetaTFT",
    endpoint,
    compId: nullableString(compId ?? root.compId ?? root.comp_id ?? results.compId ?? results.comp_id),
    clusterId: nullableString(
      clusterId ?? root.clusterId ?? root.cluster_id ?? results.clusterId ?? results.cluster_id,
    ),
  };
}

function positionCandidatesForUnit(rawUnitPositioning) {
  const byCell = new Map();
  const positions = asArray(rawUnitPositioning?.positions);

  for (const rawPosition of positions) {
    const cell = parseCell(rawPosition?.cell);
    const count = parseCount(rawPosition?.count);

    if (cell === null || count === null) continue;

    const existing = byCell.get(cell);
    if (!existing || count > existing.count) {
      byCell.set(cell, { cell, count });
    }
  }

  return [...byCell.values()].sort((left, right) => {
    if (right.count !== left.count) return right.count - left.count;
    return left.cell - right.cell;
  });
}

function addFlowEdge(graph, from, to, cost, metadata = null) {
  const forward = {
    to,
    reverseIndex: graph[to].length,
    capacity: 1,
    cost,
    metadata
  };
  const backward = {
    to: from,
    reverseIndex: graph[from].length,
    capacity: 0,
    cost: -cost,
    metadata: null
  };
  graph[from].push(forward);
  graph[to].push(backward);
  return forward;
}

function shortestAugmentingPath(graph, source, sink) {
  const distance = Array(graph.length).fill(Infinity);
  const previous = Array(graph.length).fill(null);
  distance[source] = 0;

  for (let pass = 0; pass < graph.length - 1; pass += 1) {
    let changed = false;
    for (let from = 0; from < graph.length; from += 1) {
      if (!Number.isFinite(distance[from])) continue;
      for (let edgeIndex = 0; edgeIndex < graph[from].length; edgeIndex += 1) {
        const edge = graph[from][edgeIndex];
        if (edge.capacity <= 0) continue;
        const candidateDistance = distance[from] + edge.cost;
        if (candidateDistance >= distance[edge.to]) continue;
        distance[edge.to] = candidateDistance;
        previous[edge.to] = { from, edgeIndex };
        changed = true;
      }
    }
    if (!changed) break;
  }

  return previous[sink] ? previous : null;
}

function selectObservedPositions(candidateGroups) {
  const cells = [...new Set(candidateGroups.flatMap((group) => group.candidates.map((candidate) => candidate.cell)))];
  if (cells.length === 0) return new Map();

  const source = 0;
  const unitOffset = 1;
  const cellOffset = unitOffset + candidateGroups.length;
  const sink = cellOffset + cells.length;
  const graph = Array.from({ length: sink + 1 }, () => []);
  const cellNodeByCell = new Map(cells.map((cell, index) => [cell, cellOffset + index]));
  const candidateEdges = [];

  candidateGroups.forEach((group, unitIndex) => {
    const unitNode = unitOffset + unitIndex;
    addFlowEdge(graph, source, unitNode, 0);
    group.candidates.forEach((candidate) => {
      const edge = addFlowEdge(graph, unitNode, cellNodeByCell.get(candidate.cell), -candidate.count, {
        unitIndex,
        candidate
      });
      candidateEdges.push({ unitIndex, candidate, edge });
    });
  });
  for (const cell of cells) addFlowEdge(graph, cellNodeByCell.get(cell), sink, 0);

  while (true) {
    const previous = shortestAugmentingPath(graph, source, sink);
    if (!previous) break;
    for (let node = sink; node !== source;) {
      const { from, edgeIndex } = previous[node];
      const edge = graph[from][edgeIndex];
      edge.capacity -= 1;
      graph[node][edge.reverseIndex].capacity += 1;
      node = from;
    }
  }

  const selected = new Map();
  for (const { unitIndex, candidate, edge } of candidateEdges) {
    if (edge.capacity === 0) selected.set(unitIndex, candidate);
  }
  return selected;
}

function unavailablePositioning({ source, code, apiName = null }) {
  return {
    status: "unavailable",
    units: [],
    missingUnitApiNames: apiName ? [apiName] : [],
    reasons: [{ code, ...(apiName ? { apiName } : {}) }],
    source,
  };
}

/**
 * Normalizes the observed MetaTFT comp-details positioning for a known final
 * roster. This function never creates a position that the source did not
 * provide: a unit without an available observed cell remains unpositioned.
 *
 * @param {unknown} response MetaTFT comp_details response body.
 * @param {unknown[]} finalUnits Final roster unit API names, or objects with
 *   an apiName/api_name/id field.
 * @param {{ compId?: string, clusterId?: string }} [options]
 * @returns {{
 *   status: "available" | "partial" | "unavailable",
 *   units: Array<{ apiName: string, cell: number, cellKey: string, count: number }>,
 *   missingUnitApiNames: string[],
 *   reasons: Array<{ code: string, apiName?: string }>,
 *   source: { provider: string, endpoint: string, compId: string | null, clusterId: string | null }
 * }}
 */
export function normalizeCompDetailsPositioning(response, finalUnits, options = {}) {
  const source = buildSource({
    endpoint: COMP_DETAIL_ENDPOINT,
    response,
    compId: options.compId,
    clusterId: options.clusterId,
  });
  const finalUnitApiNames = normalizeFinalUnitApiNames(finalUnits);

  if (finalUnitApiNames.length === 0) {
    return unavailablePositioning({ source, code: "missing_final_units" });
  }

  const rawUnits = asObject(asObject(response)?.results?.positioning?.units);
  if (!rawUnits) {
    return unavailablePositioning({ source, code: "missing_positioning_units" });
  }

  const candidateGroups = [];
  const candidatesByUnitIndex = new Map();
  const reasons = [];
  const missingUnitApiNames = [];

  finalUnitApiNames.forEach((apiName, unitIndex) => {
    const rawUnitPositioning = asObject(rawUnits[apiName]);

    if (!rawUnitPositioning) {
      candidatesByUnitIndex.set(unitIndex, { apiName, candidates: [], reason: "missing_unit_positioning" });
      return;
    }

    const candidates = positionCandidatesForUnit(rawUnitPositioning);
    if (candidates.length === 0) {
      candidatesByUnitIndex.set(unitIndex, { apiName, candidates: [], reason: "no_valid_position" });
      return;
    }

    const group = { apiName, candidates, unitIndex };
    candidateGroups.push(group);
    candidatesByUnitIndex.set(unitIndex, group);
  });

  const selectionByCandidateGroupIndex = selectObservedPositions(candidateGroups);
  const units = [];
  finalUnitApiNames.forEach((apiName, unitIndex) => {
    const group = candidatesByUnitIndex.get(unitIndex);
    const groupIndex = candidateGroups.indexOf(group);
    const selected = groupIndex >= 0 ? selectionByCandidateGroupIndex.get(groupIndex) : null;
    if (!selected) {
      missingUnitApiNames.push(apiName);
      reasons.push({ code: group?.reason ?? "all_valid_cells_conflict", apiName });
      return;
    }
    units.push({
      apiName,
      cell: selected.cell,
      cellKey: `cell_${selected.cell}`,
      count: selected.count,
    });
  });

  return {
    status:
      units.length === 0
        ? "unavailable"
        : missingUnitApiNames.length > 0
          ? "partial"
          : "available",
    units,
    missingUnitApiNames,
    reasons,
    source,
  };
}

function normalizeAugmentCap(value) {
  if (value === undefined || value === null) return null;

  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : null;
}

function normalizeTier(value) {
  const tier = nullableString(value)?.toUpperCase() ?? null;
  return AUGMENT_TIER_ORDER.includes(tier) ? tier : null;
}

function unavailableAugments({ source, code }) {
  return {
    status: "unavailable",
    augments: [],
    totalAugments: 0,
    truncated: false,
    reasons: [{ code }],
    source,
  };
}

/**
 * Normalizes one comp's MetaTFT augment-tier data. Entries are returned in
 * S-to-D order and can be capped without changing the source-derived rank.
 *
 * @param {unknown} response MetaTFT comp_augment_tiers response body.
 * @param {string} compId MetaTFT comp id.
 * @param {{ clusterId?: string, cap?: number }} [options]
 * @returns {{
 *   status: "available" | "unavailable",
 *   augments: Array<{ apiName: string, tier: "S" | "A" | "B" | "C" | "D" }>,
 *   totalAugments: number,
 *   truncated: boolean,
 *   reasons: Array<{ code: string }>,
 *   source: { provider: string, endpoint: string, compId: string | null, clusterId: string | null }
 * }}
 */
export function normalizeCompAugmentTiers(response, compId, options = {}) {
  const normalizedCompId = nullableString(compId);
  const source = buildSource({
    endpoint: COMP_AUGMENT_TIERS_ENDPOINT,
    response,
    compId: normalizedCompId,
    clusterId: options.clusterId,
  });

  if (!normalizedCompId) {
    return unavailableAugments({ source, code: "missing_comp_id" });
  }

  const rawAugments = asArray(asObject(asObject(response)?.results)?.[normalizedCompId]?.augments);
  if (rawAugments.length === 0) {
    return unavailableAugments({ source, code: "missing_comp_augment_tiers" });
  }

  const byApiName = new Map();

  rawAugments.forEach((rawAugment, sourceIndex) => {
    const apiName = nullableString(rawAugment?.id ?? rawAugment?.apiName ?? rawAugment?.api_name);
    const tier = normalizeTier(rawAugment?.tier);
    if (!apiName || !tier) return;

    const normalized = { apiName, tier, sourceIndex };
    const existing = byApiName.get(apiName);
    const existingTierIndex = existing ? AUGMENT_TIER_ORDER.indexOf(existing.tier) : Infinity;
    const tierIndex = AUGMENT_TIER_ORDER.indexOf(tier);

    if (!existing || tierIndex < existingTierIndex) {
      byApiName.set(apiName, normalized);
    }
  });

  const sortedAugments = [...byApiName.values()]
    .sort((left, right) => {
      const tierDifference =
        AUGMENT_TIER_ORDER.indexOf(left.tier) - AUGMENT_TIER_ORDER.indexOf(right.tier);
      if (tierDifference !== 0) return tierDifference;
      return left.sourceIndex - right.sourceIndex;
    })
    .map(({ apiName, tier }) => ({ apiName, tier }));

  if (sortedAugments.length === 0) {
    return unavailableAugments({ source, code: "no_valid_augment_tiers" });
  }

  const cap = normalizeAugmentCap(options.cap);
  const augments = cap === null ? sortedAugments : sortedAugments.slice(0, cap);

  return {
    status: "available",
    augments,
    totalAugments: sortedAugments.length,
    truncated: augments.length < sortedAugments.length,
    reasons: [],
    source,
  };
}

const TEAM_PLANNER_SLOT_COUNT = 10;

export function normalizeTeamPlannerUnitCode(value) {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value === "number") {
    if (!Number.isInteger(value) || value <= 0 || value > 0xfff) return null;
    return value.toString(16).padStart(3, "0");
  }
  const normalized = String(value).trim().toLowerCase();
  if (!/^[0-9a-f]{1,3}$/u.test(normalized)) return null;
  const parsed = Number.parseInt(normalized, 16);
  if (!Number.isInteger(parsed) || parsed <= 0) return null;
  return parsed.toString(16).padStart(3, "0");
}

/**
 * Builds an official Riot TFT v2 Team Planner import string:
 * `02` + 10 x 3-hex-char unit codes (empty slots padded with `000`) + set ID (e.g. `TFTSet19`).
 */
export function buildTeamPlannerCode(units, { catalog = null, entityDetails = null, tftSet = null } = {}) {
  const normalizedSet = nullableString(tftSet ?? entityDetails?.meta?.season);
  if (!normalizedSet || !/^TFTSet\d+(?:[A-Za-z0-9_-]+)?$/u.test(normalizedSet)) return null;
  const apiNames = normalizeFinalUnitApiNames(units);
  if (apiNames.length === 0) return null;

  const codes = [];
  const seenCodes = new Set();
  for (const apiName of apiNames) {
    const rawCode = catalog?.unitByApiName?.get?.(apiName)?.teamPlannerCode
      ?? entityDetails?.units?.get?.(apiName)?.teamPlannerCode
      ?? null;
    const hex = normalizeTeamPlannerUnitCode(rawCode);
    if (!hex || seenCodes.has(hex)) continue;
    seenCodes.add(hex);
    codes.push(hex);
    if (codes.length >= TEAM_PLANNER_SLOT_COUNT) break;
  }
  if (codes.length === 0) return null;

  while (codes.length < TEAM_PLANNER_SLOT_COUNT) {
    codes.push("000");
  }
  return `02${codes.join("")}${normalizedSet}`;
}

function classifyCompSpecialItem(apiName, catalog) {
  const category = String(catalog?.itemByApiName?.get?.(apiName)?.category ?? "").trim().toLowerCase();
  if (category === "emblem") return "emblem";
  if (category === "artifact") return "artifact";
  if (/(?:^|_)(?:emblem|crest|crown)(?:$|_)/iu.test(apiName) && !/tacticians?/iu.test(apiName)) return "emblem";
  if (/(?:^|_)artifact_/iu.test(apiName)) return "artifact";
  return null;
}

function finiteNumber(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Extracts emblem and artifact recommendations along with top observed carriers
 * from MetaTFT's `comp_details.results.itemNames` array.
 */
export function normalizeCompDetailsSpecialItems(response, options = {}) {
  const source = buildSource({
    endpoint: COMP_DETAIL_ENDPOINT,
    response,
    compId: options.compId,
    clusterId: options.clusterId,
  });
  const results = asObject(asObject(response)?.results);
  const rawItems = asArray(results?.itemNames);
  const overallCount = finiteNumber(results?.overall?.count) ?? 0;
  const overallAvg = finiteNumber(results?.overall?.avg);
  if (rawItems.length === 0) {
    return {
      status: "unavailable",
      emblems: [],
      artifacts: [],
      overallAvg,
      overallGames: overallCount,
      reasons: [{ code: "missing_comp_item_stats" }],
      source,
    };
  }

  const finalUnitSet = new Set(normalizeFinalUnitApiNames(options.finalUnits ?? []));
  const minGames = Number(options.minGames ?? (overallCount > 0 && overallCount < 2000 ? 15 : 50));
  const minCarrierGames = Number(options.minCarrierGames ?? (overallCount > 0 && overallCount < 2000 ? 5 : 15));
  const maxEmblems = Math.max(1, Number(options.maxEmblems ?? 4));
  const maxArtifacts = Math.max(1, Number(options.maxArtifacts ?? 4));
  const maxCarriers = Math.max(1, Number(options.maxCarriers ?? 3));

  const emblems = [];
  const artifacts = [];

  for (const row of rawItems) {
    const apiName = nullableString(row?.itemNames ?? row?.item ?? row?.apiName);
    if (!apiName) continue;
    const kind = classifyCompSpecialItem(apiName, options.catalog);
    if (!kind) continue;

    const games = finiteNumber(row?.count) ?? 0;
    const avgPlacement = finiteNumber(row?.avg);
    const pickRate = finiteNumber(row?.pcnt);
    if (games < minGames || avgPlacement === null) continue;

    const rawCarriers = asArray(row?.units);
    const carriers = rawCarriers
      .map((entry) => {
        const unitApiName = nullableString(entry?.units ?? entry?.unit ?? entry?.apiName);
        const carrierGames = finiteNumber(entry?.count) ?? 0;
        const carrierAvg = finiteNumber(entry?.avg);
        const frequency = finiteNumber(entry?.item_pick);
        const placeChange = finiteNumber(entry?.place_change);
        if (!unitApiName || carrierAvg === null) return null;
        if (carrierGames < minCarrierGames && (frequency === null || frequency < 0.05)) return null;
        return {
          apiName: unitApiName,
          games: carrierGames,
          avgPlacement: Number(carrierAvg.toFixed(2)),
          placeChange: placeChange === null ? null : Number(placeChange.toFixed(2)),
          frequency: frequency === null ? null : Number(frequency.toFixed(4)),
          inFinalRoster: finalUnitSet.has(unitApiName),
        };
      })
      .filter(Boolean)
      .sort((left, right) => {
        if (right.games !== left.games) return right.games - left.games;
        return left.avgPlacement - right.avgPlacement;
      })
      .slice(0, maxCarriers);

    const record = {
      apiName,
      kind,
      games,
      avgPlacement: Number(avgPlacement.toFixed(2)),
      deltaFromComp: overallAvg === null ? null : Number((avgPlacement - overallAvg).toFixed(2)),
      pickRate: pickRate === null ? null : Number(pickRate.toFixed(4)),
      carriers,
    };

    if (kind === "emblem") emblems.push(record);
    else artifacts.push(record);
  }

  const sortSpecialItems = (list) => list.sort((left, right) => {
    const leftStrong = overallAvg === null || left.avgPlacement <= overallAvg + 0.15;
    const rightStrong = overallAvg === null || right.avgPlacement <= overallAvg + 0.15;
    if (leftStrong !== rightStrong) return leftStrong ? -1 : 1;
    if (right.games !== left.games) return right.games - left.games;
    return left.avgPlacement - right.avgPlacement;
  });

  const topEmblems = sortSpecialItems(emblems).slice(0, maxEmblems);
  const topArtifacts = sortSpecialItems(artifacts).slice(0, maxArtifacts);

  return {
    status: topEmblems.length > 0 || topArtifacts.length > 0 ? "available" : "unavailable",
    emblems: topEmblems,
    artifacts: topArtifacts,
    overallAvg: overallAvg === null ? null : Number(overallAvg.toFixed(2)),
    overallGames: overallCount,
    reasons: topEmblems.length > 0 || topArtifacts.length > 0 ? [] : [{ code: "no_matching_special_items" }],
    source,
  };
}

const EARLY_TRANSITION_LEVELS = Object.freeze([4, 5, 6, 7]);

function splitUnitList(value) {
  return [...new Set(String(value ?? "")
    .split("&")
    .map((entry) => entry.trim())
    .filter(Boolean))];
}

/**
 * Extracts observed early transition boards (levels 4-7), final level
 * distribution, common leveling pace, reroll distribution, and first-carousel
 * component frequencies from MetaTFT's `comp_details.results` payload.
 * Never infers live-game pivot instructions or missing stage economy thresholds.
 */
export function normalizeCompDetailsTransitionGuide(response, options = {}) {
  const source = buildSource({
    endpoint: COMP_DETAIL_ENDPOINT,
    response,
    compId: options.compId,
    clusterId: options.clusterId,
  });
  const results = asObject(asObject(response)?.results);
  if (!results) {
    return {
      status: "unavailable",
      earlyBoards: [],
      finalLevels: [],
      levelingPace: [],
      rerollLevels: [],
      peakRerollLevel: null,
      firstCarousel: [],
      reasons: [{ code: "missing_comp_transition_stats" }],
      source,
    };
  }

  const maxBoardsPerLevel = Math.max(1, Number(options.maxBoardsPerLevel ?? 1));
  const rawEarly = asObject(results.early_options);
  const earlyBoards = [];
  if (rawEarly) {
    for (const level of EARLY_TRANSITION_LEVELS) {
      const rows = asArray(rawEarly[String(level)])
        .map((row) => {
          const units = splitUnitList(row?.unit_list);
          const games = finiteNumber(row?.count);
          const roundWinRate = finiteNumber(row?.win);
          const avgPlacement = finiteNumber(row?.avg);
          if (!units.length || games === null || games <= 0) return null;
          return {
            level,
            units,
            games: Math.round(games),
            roundWinRate: roundWinRate === null ? null : Number(roundWinRate.toFixed(4)),
            avgPlacement: avgPlacement === null ? null : Number(avgPlacement.toFixed(2)),
          };
        })
        .filter(Boolean)
        .sort((left, right) => right.games - left.games || (right.roundWinRate ?? 0) - (left.roundWinRate ?? 0));
      earlyBoards.push(...rows.slice(0, maxBoardsPerLevel));
    }
  }

  const rawFinalLevels = asArray(results.final_levels)
    .map((row) => {
      const level = Number(row?.level);
      const games = finiteNumber(row?.count);
      const avgPlacement = finiteNumber(row?.avg);
      if (!Number.isInteger(level) || level < 4 || level > 11 || games === null || games <= 0) return null;
      return {
        level,
        games: Math.round(games),
        avgPlacement: avgPlacement === null ? null : Number(avgPlacement.toFixed(2)),
      };
    })
    .filter(Boolean);
  const totalFinalGames = rawFinalLevels.reduce((sum, row) => sum + row.games, 0);
  const finalLevels = totalFinalGames > 0
    ? rawFinalLevels
      .map((row) => ({
        ...row,
        share: Number((row.games / totalFinalGames).toFixed(4)),
      }))
      .filter((row) => row.share >= 0.02)
      .sort((left, right) => left.level - right.level)
    : [];

  const levelStageMap = new Map();
  for (const row of asArray(results.levels)) {
    const level = Number(row?.level);
    const games = finiteNumber(row?.count);
    const stage = nullableString(row?.stage);
    const round = nullableString(row?.round);
    if (!Number.isInteger(level) || level < 4 || level > 9 || games === null || games <= 0 || !stage || !round) {
      continue;
    }
    const existing = levelStageMap.get(level);
    if (!existing || games > existing.games) {
      levelStageMap.set(level, {
        level,
        commonStage: `${stage}-${round}`,
        games: Math.round(games),
      });
    }
  }
  const levelingPace = [...levelStageMap.values()].sort((left, right) => left.level - right.level);

  const rawRerolls = asObject(results.rerolls);
  const allRerollLevels = [];
  if (rawRerolls) {
    for (const [key, row] of Object.entries(rawRerolls)) {
      const level = Number(key);
      if (!Number.isInteger(level) || level < 4 || level > 9) continue;
      const rerolls = finiteNumber(row?.rerolls);
      const matches = finiteNumber(row?.matches);
      if (rerolls === null || matches === null || rerolls <= 0 || matches <= 0) continue;
      allRerollLevels.push({
        level,
        matches: Math.round(matches),
        rerollsPerMatch: Number((rerolls / matches).toFixed(1)),
      });
    }
  }
  const rerollLevels = allRerollLevels
    .sort((left, right) => right.rerollsPerMatch - left.rerollsPerMatch || left.level - right.level)
    .slice(0, 3);
  const peakRerollLevel = rerollLevels[0]?.level ?? null;

  const rawCarousel = asArray(results.first_carousel)
    .map((row) => {
      const apiName = nullableString(row?.items ?? row?.item ?? row?.apiName);
      const games = finiteNumber(row?.count);
      const avgPlacement = finiteNumber(row?.avg);
      if (!apiName || games === null || games <= 0) return null;
      return {
        apiName,
        games: Math.round(games),
        avgPlacement: avgPlacement === null ? null : Number(avgPlacement.toFixed(2)),
      };
    })
    .filter(Boolean);
  const totalCarouselGames = rawCarousel.reduce((sum, row) => sum + row.games, 0);
  const firstCarousel = totalCarouselGames > 0
    ? rawCarousel
      .map((row) => ({
        ...row,
        frequency: Number((row.games / totalCarouselGames).toFixed(4)),
      }))
      .sort((left, right) => right.games - left.games || (left.avgPlacement ?? 99) - (right.avgPlacement ?? 99))
      .slice(0, 3)
    : [];

  const hasAny = earlyBoards.length > 0
    || finalLevels.length > 0
    || levelingPace.length > 0
    || rerollLevels.length > 0
    || firstCarousel.length > 0;

  return {
    status: hasAny ? "available" : "unavailable",
    earlyBoards,
    finalLevels,
    levelingPace,
    rerollLevels,
    peakRerollLevel,
    firstCarousel,
    reasons: hasAny ? [] : [{ code: "missing_comp_transition_stats" }],
    source,
  };
}
