// Projects tool evidence into a compact, UI-free view for LLM prompts.
// Never mutates the source evidence returned to the frontend or validators.

const RECURSIVE_STRIP_KEYS = new Set([
  "iconUrl",
  "fallbackIconUrl",
  "unitIconUrl",
  "itemIconUrl",
  "traitIconUrl",
  "splashUrl",
  "tileUrl",
  "avatarUrl",
  "assetFallback",
  "placementCount",
  "placementCounts",
  "placement_count",
  "enrichmentSources",
  "profileBinding",
  "profileSource",
  "profileKey",
  "lineupSignature",
  "teamPlannerCode",
  "roleEvidence",
  "evidencePath"
]);

const TOP_LEVEL_STRIP_KEYS = new Set([
  "extraBuilds",
  "emblemUnitFilter",
  "seasonContext",
  "cache",
  "executionPlan",
  "executionTrace",
  "evidenceValidation",
  "capabilityMatch",
  "taskFrame",
  "diagnostics",
  "enrichment"
]);

const QUERY_STRIP_KEYS = new Set([
  "assumptions",
  "constraintSources",
  "defaultContext",
  "defaultContextSummary",
  "sessionContext",
  "catalogVersion"
]);

const STATS_META_STRIP_TYPES = new Set([
  "emblem_rankings",
  "emblem_carriers",
  "item_carrier_rankings",
  "unit_build_rankings",
  "unit_build_completion",
  "unit_best_3_items",
  "unit_item_rankings",
  "unit_emblem_rankings",
  "unit_item_comparison",
  "unit_builds_batch_results",
  "comp_rankings",
  "composition_rankings",
  "composition_resolution",
  "comp_trends",
  "comp_analysis"
]);

function sameCompIdSequence(left, right) {
  if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false;
  if (!left.length) return true;
  return left.every((entry, index) => {
    const leftId = entry?.compId ?? entry?.compositionId ?? entry?.id;
    const rightId = right[index]?.compId ?? right[index]?.compositionId ?? right[index]?.id;
    return Boolean(leftId) && leftId === rightId;
  });
}

function compactQueryObject(query) {
  if (!query || typeof query !== "object" || Array.isArray(query)) return query;
  const result = {};
  for (const [key, value] of Object.entries(query)) {
    if (QUERY_STRIP_KEYS.has(key) || RECURSIVE_STRIP_KEYS.has(key)) continue;
    result[key] = compactNestedValue(value);
  }
  return result;
}

function compactNestedValue(value, depth = 0) {
  if (depth > 16 || value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) {
    return value.map((entry) => compactNestedValue(entry, depth + 1));
  }
  const result = {};
  for (const [key, entry] of Object.entries(value)) {
    if (RECURSIVE_STRIP_KEYS.has(key)) continue;
    if (key === "extraBuilds") continue;
    result[key] = compactNestedValue(entry, depth + 1);
  }
  return result;
}

function compactCompositionRow(row, hasTopLevelSource) {
  if (!row || typeof row !== "object" || Array.isArray(row)) return compactNestedValue(row, 2);
  const compacted = {};
  for (const [key, entry] of Object.entries(row)) {
    if (RECURSIVE_STRIP_KEYS.has(key)) continue;
    if (hasTopLevelSource && key === "source") continue;
    if (key === "members" && Array.isArray(entry)) {
      compacted.members = entry.map((member) => {
        if (!member || typeof member !== "object") return member;
        const m = compactNestedValue(member, 3);
        if (m.itemizationEvidence && Array.isArray(m.itemizationEvidence.displayItems) && m.itemizationEvidence.displayItems.length) {
          const { items: _dupItems, ...restItemization } = m.itemizationEvidence;
          m.itemizationEvidence = restItemization;
        }
        return m;
      });
      continue;
    }
    if (key === "tacticalDetailQueryPlan" && entry && typeof entry === "object") {
      const { schemaVersion: _sv, ...restPlan } = compactNestedValue(entry, 3);
      compacted.tacticalDetailQueryPlan = restPlan;
      continue;
    }
    if (key === "itemContentionQueryPlan" && entry && typeof entry === "object") {
      const {
        schemaVersion: _sv,
        selectionBasis: _sb,
        totalCandidateCount: _tcc,
        omittedCandidateCount: _occ,
        ...restPlan
      } = compactNestedValue(entry, 3);
      compacted.itemContentionQueryPlan = restPlan;
      continue;
    }
    compacted[key] = compactNestedValue(entry, 2);
  }
  return compacted;
}

function compactEncounterDescription(raw) {
  if (typeof raw !== "string") return null;
  const cleaned = raw
    .replace(/<[^>]+>/gu, "")
    .replace(/\s+/gu, " ")
    .trim();
  if (!cleaned) return null;
  return cleaned.length > 100 ? `${cleaned.slice(0, 99)}…` : cleaned;
}

function compactGameMechanicsTables(value) {
  const compacted = {};
  for (const [key, entry] of Object.entries(value)) {
    if (TOP_LEVEL_STRIP_KEYS.has(key) || RECURSIVE_STRIP_KEYS.has(key)) continue;
    if (key === "schemaVersion") continue;
    if (key === "availableRewardTables" && value.status === "found") continue;
    if (key === "source" && entry && typeof entry === "object") {
      compacted.source = {
        provider: entry.provider ?? "MetaTFT",
        updatedAt: entry.updatedAt ?? value.updatedAt ?? null
      };
      continue;
    }
    if (key === "encounters" && entry && typeof entry === "object" && !Array.isArray(entry)) {
      const rows = Array.isArray(entry.encounters) ? entry.encounters : [];
      compacted.encounters = {
        ...(entry.rounds ? { rounds: entry.rounds } : {}),
        count: entry.count ?? rows.length,
        encounters: rows.map((row) => {
          if (!row || typeof row !== "object") return row;
          const desc = compactEncounterDescription(row.description);
          const item = {
            apiName: row.apiName,
            name: row.name ?? row.enName ?? row.apiName
          };
          if (desc) item.description = desc;
          if (row.championHint) item.championHint = row.championHint;
          return item;
        })
      };
      continue;
    }
    compacted[key] = compactNestedValue(entry, 1);
  }
  return compacted;
}

export function compactEvidenceValueForModel(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const resultType = String(value.type ?? "");
  if (resultType === "game_mechanics_tables") {
    return compactGameMechanicsTables(value);
  }
  const stripMeta = STATS_META_STRIP_TYPES.has(resultType);
  const omitDuplicateImproving = resultType === "comp_trends"
    && sameCompIdSequence(value.rising, value.improving);
  const isCompositionRankings = resultType === "composition_rankings" || resultType === "comp_rankings";
  const hasTopLevelSource = Boolean(value.source && typeof value.source === "object");

  const compacted = {};
  for (const [key, entry] of Object.entries(value)) {
    if (TOP_LEVEL_STRIP_KEYS.has(key) || RECURSIVE_STRIP_KEYS.has(key)) continue;
    if (stripMeta && key === "meta") continue;
    if (omitDuplicateImproving && key === "improving") continue;
    if (isCompositionRankings && key === "results" && Array.isArray(entry)) {
      compacted.results = entry.map((row) => compactCompositionRow(row, hasTopLevelSource));
      continue;
    }
    if (key === "query" && entry && typeof entry === "object" && !Array.isArray(entry)) {
      compacted.query = compactQueryObject(entry);
      continue;
    }
    compacted[key] = compactNestedValue(entry, 1);
  }
  return compacted;
}

export function compactEvidenceEntryForModel(entry) {
  if (!entry || typeof entry !== "object") return entry;
  if (!("value" in entry)) return entry;
  const compactedValue = compactEvidenceValueForModel(entry.value);
  if (compactedValue === entry.value) return entry;
  return {
    ...entry,
    value: compactedValue
  };
}
