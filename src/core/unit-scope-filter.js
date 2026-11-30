export const UNIT_SCOPE_FILTER_MAX_UNITS = 3;
export const SET19_EMBLEM_EXCLUDE_UNIT = "DA_Smeech19";

export function normalizeUnitScopeList(values, options = {}) {
  const {
    fieldName = "units",
    catalog = null,
    forbiddenUnits = [],
    maxUnits = UNIT_SCOPE_FILTER_MAX_UNITS
  } = options;
  if (values == null) return [];
  if (!Array.isArray(values)) throw new TypeError(`${fieldName} must be an array`);
  const normalized = [
    ...new Set(values.map((value) => String(value ?? "").normalize("NFKC").trim()).filter(Boolean))
  ].sort();
  if (normalized.length > maxUnits) {
    throw new TypeError(`${fieldName} supports at most ${maxUnits} units`);
  }
  const forbiddenSet = new Set(
    (Array.isArray(forbiddenUnits) ? forbiddenUnits : [forbiddenUnits])
      .map((value) => String(value ?? "").trim())
      .filter(Boolean)
  );
  for (const apiName of normalized) {
    if (apiName.length > 120) {
      throw new TypeError(`${fieldName} contains an invalid unit id: ${apiName}`);
    }
    if (forbiddenSet.has(apiName)) {
      throw new TypeError(`${fieldName} cannot include target unit: ${apiName}`);
    }
    if (catalog) {
      const unit = catalog.unitByApiName?.get?.(apiName);
      if (!unit || unit.current === false) {
        throw new TypeError(`Unit is not in the current season catalog: ${apiName}`);
      }
    }
  }
  return normalized;
}

export function normalizeUnitScopeFilter(input = {}, options = {}) {
  const { catalog = null, forbiddenUnits = [], maxUnits = UNIT_SCOPE_FILTER_MAX_UNITS } = options;
  const includeUnits = normalizeUnitScopeList(input?.includeUnits, {
    fieldName: "includeUnits",
    catalog,
    forbiddenUnits,
    maxUnits
  });
  const excludeUnits = normalizeUnitScopeList(input?.excludeUnits, {
    fieldName: "excludeUnits",
    catalog,
    forbiddenUnits,
    maxUnits
  });
  const overlap = includeUnits.filter((apiName) => excludeUnits.includes(apiName));
  if (overlap.length) {
    throw new TypeError(`Units cannot be both included and excluded: ${overlap.join(", ")}`);
  }
  return { includeUnits, excludeUnits };
}

export function hasUnitScopeFilter(input = {}) {
  return Boolean(
    (Array.isArray(input?.includeUnits) && input.includeUnits.length > 0)
    || (Array.isArray(input?.excludeUnits) && input.excludeUnits.length > 0)
  );
}

export function unitScopeFilterEntries(input = {}) {
  const includeUnits = Array.isArray(input?.includeUnits)
    ? [...new Set(input.includeUnits.map((value) => String(value ?? "").trim()).filter(Boolean))].sort()
    : [];
  const excludeUnits = Array.isArray(input?.excludeUnits)
    ? [...new Set(input.excludeUnits.map((value) => String(value ?? "").trim()).filter(Boolean))].sort()
    : [];
  return [
    ...includeUnits.map((apiName) => ({ key: "unit_unique", value: `${apiName}-1` })),
    ...excludeUnits.map((apiName) => ({ key: "unit_unique", value: `!${apiName}-1` }))
  ];
}

export function unitScopeFilterParams(input = {}, options = {}) {
  const startIndex = Number.isInteger(options.startIndex) && options.startIndex >= 0
    ? options.startIndex
    : 0;
  const entries = unitScopeFilterEntries(input);
  return Object.fromEntries(entries.map((entry, index) => [
    `sf[0][and][${startIndex + index}][${entry.key}]`,
    entry.value
  ]));
}

export function appendUnitScopeExplorerParams(searchParams, input = {}) {
  for (const entry of unitScopeFilterEntries(input)) {
    searchParams.append(entry.key, entry.value);
  }
  return searchParams;
}
