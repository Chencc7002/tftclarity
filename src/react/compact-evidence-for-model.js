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
  "lineupSignature"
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

export function compactEvidenceValueForModel(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const resultType = String(value.type ?? "");
  const stripMeta = STATS_META_STRIP_TYPES.has(resultType);
  const omitDuplicateImproving = resultType === "comp_trends"
    && sameCompIdSequence(value.rising, value.improving);

  const compacted = {};
  for (const [key, entry] of Object.entries(value)) {
    if (TOP_LEVEL_STRIP_KEYS.has(key) || RECURSIVE_STRIP_KEYS.has(key)) continue;
    if (stripMeta && key === "meta") continue;
    if (omitDuplicateImproving && key === "improving") continue;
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
