import { DEFAULT_QUERY_OPTIONS } from "../data/static-data.js";
import { compStructuredFilterEntries } from "./comp-filter.js";
import { unitScopeFilterEntries } from "./unit-scope-filter.js";

export function createUnitTierNumItemsParam(unitApiName, starLevels, itemCount) {
  return starLevels
    .map((star) => `${unitApiName}-1_${star}_${itemCount}`)
    .join(",");
}

export function planMetaTFTUnitBuilds(query) {
  const unitScopeEntries = unitScopeFilterEntries(query);
  const hasUnitScope = unitScopeEntries.length > 0;
  const queue = String(query.queue ?? DEFAULT_QUERY_OPTIONS.queue);
  const isPbe = queue.toUpperCase() === "PBE";

  if (isPbe && !hasUnitScope) {
    const [patch, buildPatch = ""] = String(query.patch ?? DEFAULT_QUERY_OPTIONS.patch).split("_", 2);
    return {
      endpoint: "unit_builds",
      method: "GET",
      pathUnit: query.unit,
      path: "/tft-stat-api/unit_detail_items",
      params: {
        queue: "PBE",
        patch,
        b_patch: buildPatch,
        days: String(query.days ?? DEFAULT_QUERY_OPTIONS.days),
        permit_filter_adjustment: "true",
        unit: query.unit,
        num_items: String(query.itemCount ?? DEFAULT_QUERY_OPTIONS.itemCount ?? 3)
      }
    };
  }

  const params = {
    formatnoarray: "true",
    compact: "true",
    queue,
    patch: query.patch ?? DEFAULT_QUERY_OPTIONS.patch,
    days: String(query.days ?? DEFAULT_QUERY_OPTIONS.days),
    rank: isPbe ? "" : (query.rankFilter ?? DEFAULT_QUERY_OPTIONS.rankFilter).join(","),
    permit_filter_adjustment: hasUnitScope ? "false" : "true",
    unit_tier_numitems_unique: createUnitTierNumItemsParam(query.unit, query.starLevel, query.itemCount)
  };

  if (query.traitFilters?.length) {
    params.trait = query.traitFilters;
  }

  const structuredEntries = [
    ...compStructuredFilterEntries(query.comp),
    ...unitScopeEntries
  ];
  for (const [index, entry] of structuredEntries.entries()) {
    params[`sf[0][and][${index}][${entry.key}]`] = entry.value;
  }

  return {
    endpoint: "unit_builds",
    method: "GET",
    pathUnit: query.unit,
    path: `/tft-explorer-api/unit_builds/${encodeURIComponent(query.unit)}`,
    params
  };
}

export function planMetaTFTCompCandidates(query) {
  return {
    endpoint: "exact_units_traits2",
    method: "GET",
    path: "/tft-explorer-api/exact_units_traits2",
    params: {
      formatnoarray: "true",
      compact: "true",
      queue: query.queue ?? DEFAULT_QUERY_OPTIONS.queue,
      patch: query.patch ?? DEFAULT_QUERY_OPTIONS.patch,
      days: String(query.days ?? DEFAULT_QUERY_OPTIONS.days),
      rank: (query.rankFilter ?? DEFAULT_QUERY_OPTIONS.rankFilter).join(","),
      permit_filter_adjustment: "true",
      unit_unique: `${query.unit}-1`
    }
  };
}

export function planMetaTFTItemCarrierBuilds(query) {
  const item = String(query.item ?? "").trim();
  if (!item) throw new TypeError("planMetaTFTItemCarrierBuilds requires item");
  const unitScopeEntries = unitScopeFilterEntries(query);
  const hasUnitScope = unitScopeEntries.length > 0;
  const queue = String(query.queue ?? DEFAULT_QUERY_OPTIONS.queue);
  if (queue.toUpperCase() === "PBE" && !hasUnitScope) {
    const [patch, buildPatch = ""] = String(query.patch ?? DEFAULT_QUERY_OPTIONS.patch).split("_", 2);
    return {
      endpoint: "item_detail",
      method: "GET",
      path: "/tft-stat-api/item_detail",
      params: {
        queue: "PBE",
        patch,
        b_patch: buildPatch,
        days: String(query.days ?? DEFAULT_QUERY_OPTIONS.days),
        permit_filter_adjustment: "true",
        itemName: item
      }
    };
  }
  const params = {
    formatnoarray: "true",
    compact: "true",
    queue,
    patch: query.patch ?? DEFAULT_QUERY_OPTIONS.patch,
    days: String(query.days ?? DEFAULT_QUERY_OPTIONS.days),
    rank: queue.toUpperCase() === "PBE" ? "" : (query.rankFilter ?? DEFAULT_QUERY_OPTIONS.rankFilter).join(","),
    permit_filter_adjustment: hasUnitScope ? "false" : "true",
    item_unique: `${item}-1`,
    ...Object.fromEntries(unitScopeEntries.map((entry, index) => [
      `sf[0][and][${index}][${entry.key}]`,
      entry.value
    ]))
  };
  return {
    endpoint: "unit_builds",
    method: "GET",
    path: "/tft-explorer-api/unit_builds",
    params
  };
}

export function buildUrl(baseUrl, plan) {
  const url = new URL(plan.path, baseUrl);
  for (const [key, value] of Object.entries(plan.params ?? {})) {
    if (Array.isArray(value)) {
      for (const item of value) url.searchParams.append(key, item);
    } else {
      url.searchParams.set(key, value);
    }
  }
  return url;
}
