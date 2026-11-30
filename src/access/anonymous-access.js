import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { estimateEquivalentTokenCostCny } from "../core/admin-dashboard-metrics.js";

const COOKIE_NAME = "tft_visitor";
const VISITOR_ID_PATTERN = /^[A-Za-z0-9_-]{32,64}$/u;
const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_VISITOR_DAILY_TOKEN_LIMIT = 300_000;
const DEFAULT_IP_DAILY_TOKEN_LIMIT = 600_000;
const DEFAULT_GLOBAL_DAILY_TOKEN_LIMIT = 5_000_000;
const DEFAULT_MAX_REQUEST_TOKENS = 80_000;
const DEFAULT_FALLBACK_REQUEST_TOKENS = 10_000;
const TOKEN_DISPLAY_SCALE = 1_000;

const SQLITE_SCHEMA = `
CREATE TABLE IF NOT EXISTS anonymous_daily_usage (
  subject_type TEXT NOT NULL,
  subject_hash TEXT NOT NULL,
  usage_date TEXT NOT NULL,
  usage_count INTEGER NOT NULL DEFAULT 0 CHECK (usage_count >= 0),
  updated_at TEXT NOT NULL,
  PRIMARY KEY (subject_type, subject_hash, usage_date)
);

CREATE INDEX IF NOT EXISTS idx_anonymous_usage_date
ON anonymous_daily_usage(usage_date);
`;

function booleanValue(value, fallback = false) {
  if (value === undefined || value === null || value === "") return fallback;
  return ["1", "true", "yes", "on", "enabled"].includes(String(value).trim().toLowerCase());
}

function nonNegativeInteger(value, fallback) {
  if (value === undefined || value === null || value === "") return fallback;
  const number = Number(value);
  return Number.isInteger(number) && number >= 0 ? number : fallback;
}

function hasExplicitValue(value) {
  return value !== undefined && value !== null && String(value).trim() !== "";
}

function resolveQuotaMode(options = {}, env = process.env) {
  const explicit = String(options.quotaMode ?? env.TFT_AGENT_LLM_QUOTA_MODE ?? "").trim().toLowerCase();
  if (explicit === "tokens" || explicit === "token") return "tokens";
  if (explicit === "requests" || explicit === "request" || explicit === "count") return "requests";
  const hasTokenConfig = [
    options.visitorDailyTokenLimit,
    options.ipDailyTokenLimit,
    options.globalDailyTokenLimit,
    env.TFT_AGENT_VISITOR_DAILY_TOKEN_LIMIT,
    env.TFT_AGENT_IP_DAILY_TOKEN_LIMIT,
    env.TFT_AGENT_GLOBAL_DAILY_TOKEN_LIMIT
  ].some(hasExplicitValue);
  return hasTokenConfig ? "tokens" : "requests";
}

export function resolveAnonymousAccessConfig(options = {}, env = process.env) {
  const enabled = booleanValue(
    options.enabled ?? env.TFT_AGENT_PUBLIC_MODE,
    env.NODE_ENV === "production"
  );
  const secret = String(options.secret ?? env.TFT_AGENT_VISITOR_SECRET ?? "").trim();
  if (enabled && secret.length < 32) {
    throw new Error("TFT_AGENT_PUBLIC_MODE requires TFT_AGENT_VISITOR_SECRET with at least 32 characters");
  }
  const quotaMode = resolveQuotaMode(options, env);
  return {
    enabled,
    secret,
    quotaMode,
    secureCookies: booleanValue(
      options.secureCookies ?? env.TFT_AGENT_SECURE_COOKIES,
      env.NODE_ENV === "production"
    ),
    trustProxy: booleanValue(options.trustProxy ?? env.TFT_AGENT_TRUST_PROXY, false),
    visitorDailyLimit: nonNegativeInteger(
      options.visitorDailyLimit ?? env.TFT_AGENT_VISITOR_DAILY_LLM_LIMIT,
      10
    ),
    ipDailyLimit: nonNegativeInteger(
      options.ipDailyLimit ?? env.TFT_AGENT_IP_DAILY_LLM_LIMIT,
      20
    ),
    globalDailyLimit: nonNegativeInteger(
      options.globalDailyLimit ?? env.TFT_AGENT_GLOBAL_DAILY_LLM_LIMIT,
      500
    ),
    visitorDailyTokenLimit: nonNegativeInteger(
      options.visitorDailyTokenLimit ?? env.TFT_AGENT_VISITOR_DAILY_TOKEN_LIMIT,
      DEFAULT_VISITOR_DAILY_TOKEN_LIMIT
    ),
    ipDailyTokenLimit: nonNegativeInteger(
      options.ipDailyTokenLimit ?? env.TFT_AGENT_IP_DAILY_TOKEN_LIMIT,
      DEFAULT_IP_DAILY_TOKEN_LIMIT
    ),
    globalDailyTokenLimit: nonNegativeInteger(
      options.globalDailyTokenLimit ?? env.TFT_AGENT_GLOBAL_DAILY_TOKEN_LIMIT,
      DEFAULT_GLOBAL_DAILY_TOKEN_LIMIT
    ),
    maxRequestTokens: nonNegativeInteger(
      options.maxRequestTokens ?? env.TFT_AGENT_MAX_REQUEST_TOKENS,
      DEFAULT_MAX_REQUEST_TOKENS
    ),
    fallbackRequestTokens: nonNegativeInteger(
      options.fallbackRequestTokens ?? env.TFT_AGENT_FALLBACK_REQUEST_TOKENS,
      DEFAULT_FALLBACK_REQUEST_TOKENS
    ),
    requestsPerMinute: nonNegativeInteger(
      options.requestsPerMinute ?? env.TFT_AGENT_REQUESTS_PER_MINUTE,
      30
    ),
    feedbackVisitorPerMinute: nonNegativeInteger(
      options.feedbackVisitorPerMinute ?? env.TFT_AGENT_FEEDBACK_VISITOR_PER_MINUTE,
      20
    ),
    feedbackIpPerMinute: nonNegativeInteger(
      options.feedbackIpPerMinute ?? env.TFT_AGENT_FEEDBACK_IP_PER_MINUTE,
      60
    )
  };
}

function parseCookies(header = "") {
  return Object.fromEntries(String(header ?? "")
    .split(";")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const separator = part.indexOf("=");
      if (separator < 0) return [part, ""];
      const key = part.slice(0, separator);
      try {
        return [key, decodeURIComponent(part.slice(separator + 1))];
      } catch {
        return [key, ""];
      }
    }));
}

function safeEqual(left, right) {
  const leftBuffer = Buffer.from(String(left));
  const rightBuffer = Buffer.from(String(right));
  return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer);
}

function dateKey(nowMs) {
  return new Date(nowMs).toISOString().slice(0, 10);
}

function resetAt(nowMs) {
  const date = new Date(nowMs);
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 1)).toISOString();
}

function hashSubject(secret, type, value) {
  return createHmac("sha256", secret).update(`${type}:${value}`).digest("hex");
}

function clientIp(req, trustProxy) {
  if (trustProxy) {
    const forwarded = String(req.headers["x-forwarded-for"] ?? "").split(",")[0].trim();
    if (forwarded) return forwarded;
  }
  return req.socket?.remoteAddress ?? "unknown";
}

export function createQuotaExceededError(message = "今日 AI 增强额度已用完，基础查询仍可继续使用") {
  return Object.assign(new Error(message), {
    code: "llm_quota_exceeded",
    recoverable: true,
    statusCode: 429
  });
}

function quotaError() {
  return createQuotaExceededError();
}

function changes(result) {
  return Number(result?.changes ?? result?.changesCount ?? 0);
}

export class AnonymousAccessService {
  constructor(options = {}) {
    this.config = resolveAnonymousAccessConfig(options, options.env ?? process.env);
    this.database = options.database ?? null;
    this.rateLimitStore = options.rateLimitStore ?? null;
    this.now = options.now ?? (() => Date.now());
    this.usage = new Map();
    this.minuteWindows = new Map();
    this.feedbackMinuteWindows = new Map();
    if (this.config.enabled && this.database) this.database.exec(SQLITE_SCHEMA);
  }

  signature(visitorId) {
    return createHmac("sha256", this.config.secret).update(visitorId).digest("base64url");
  }

  cookieValue(visitorId) {
    return `${visitorId}.${this.signature(visitorId)}`;
  }

  parseVisitor(cookieValue) {
    const [visitorId, signature] = String(cookieValue ?? "").split(".");
    if (!VISITOR_ID_PATTERN.test(visitorId ?? "") || !signature) return null;
    return safeEqual(signature, this.signature(visitorId)) ? visitorId : null;
  }

  setCookie(res, visitorId) {
    const cookie = [
      `${COOKIE_NAME}=${encodeURIComponent(this.cookieValue(visitorId))}`,
      "Path=/",
      "HttpOnly",
      "SameSite=Lax",
      `Max-Age=${365 * 24 * 60 * 60}`,
      ...(this.config.secureCookies ? ["Secure"] : [])
    ].join("; ");
    res.setHeader("set-cookie", cookie);
  }

  identify(req, res) {
    if (!this.config.enabled) {
      return { id: "local", scope: null, ipHash: "local", anonymous: true };
    }
    const cookies = parseCookies(req.headers.cookie);
    let visitorId = this.parseVisitor(cookies[COOKIE_NAME]);
    if (!visitorId) {
      visitorId = randomBytes(24).toString("base64url");
      this.setCookie(res, visitorId);
    }
    return {
      id: visitorId,
      scope: hashSubject(this.config.secret, "scope", visitorId).slice(0, 32),
      visitorHash: hashSubject(this.config.secret, "visitor", visitorId),
      ipHash: hashSubject(this.config.secret, "ip", clientIp(req, this.config.trustProxy)),
      anonymous: true
    };
  }

  enforceRequestRate(visitor) {
    if (!this.config.enabled || this.config.requestsPerMinute === 0) return;
    const minute = Math.floor(this.now() / 60_000);
    if (this.rateLimitStore?.incrementRateLimit) {
      return this.rateLimitStore.incrementRateLimit(`request:${visitor.ipHash}:${minute}`, this.config.requestsPerMinute, 60_000)
        .then((result) => {
          if (!result.allowed) throw Object.assign(new Error("请求过于频繁，请稍后再试"), { statusCode: 429, code: "rate_limited" });
        });
    }
    const key = `${visitor.ipHash}:${minute}`;
    const next = (this.minuteWindows.get(key) ?? 0) + 1;
    this.minuteWindows.set(key, next);
    if (this.minuteWindows.size > 2000) {
      for (const entry of this.minuteWindows.keys()) {
        if (!entry.endsWith(`:${minute}`)) this.minuteWindows.delete(entry);
      }
    }
    if (next > this.config.requestsPerMinute) {
      throw Object.assign(new Error("请求过于频繁，请稍后再试"), { statusCode: 429, code: "rate_limited" });
    }
  }

  enforceFeedbackRate(visitor) {
    if (!this.config.enabled) return;
    const minute = Math.floor(this.now() / 60_000);
    const subjects = [
      [`visitor:${visitor.visitorHash}:${minute}`, this.config.feedbackVisitorPerMinute],
      [`ip:${visitor.ipHash}:${minute}`, this.config.feedbackIpPerMinute]
    ];
    if (this.rateLimitStore?.incrementRateLimit) {
      return Promise.all(subjects.filter(([, currentLimit]) => currentLimit !== 0).map(async ([key, currentLimit]) => {
        const result = await this.rateLimitStore.incrementRateLimit(`feedback:${key}`, currentLimit, 60_000);
        if (!result.allowed) throw Object.assign(new Error("反馈提交过于频繁，请稍后再试"), { statusCode: 429, code: "feedback_rate_limited" });
      })).then(() => undefined);
    }
    for (const [key, limit] of subjects) {
      if (limit === 0) continue;
      const next = (this.feedbackMinuteWindows.get(key) ?? 0) + 1;
      this.feedbackMinuteWindows.set(key, next);
      if (next > limit) {
        throw Object.assign(new Error("反馈提交过于频繁，请稍后再试"), {
          statusCode: 429,
          code: "feedback_rate_limited"
        });
      }
    }
    if (this.feedbackMinuteWindows.size > 4000) {
      for (const key of this.feedbackMinuteWindows.keys()) {
        if (!key.endsWith(`:${minute}`)) this.feedbackMinuteWindows.delete(key);
      }
    }
  }

  memoryCount(type, subjectHash, date) {
    return Number(this.usage.get(`${type}:${subjectHash}:${date}`) ?? 0);
  }

  sqliteCount(type, subjectHash, date) {
    const row = this.database.prepare(`
      SELECT usage_count FROM anonymous_daily_usage
      WHERE subject_type = ? AND subject_hash = ? AND usage_date = ?
    `).get(type, subjectHash, date);
    return Number(row?.usage_count ?? 0);
  }

  count(type, subjectHash, date) {
    return this.database
      ? this.sqliteCount(type, subjectHash, date)
      : this.memoryCount(type, subjectHash, date);
  }

  isTokenQuotaMode() {
    return this.config.quotaMode === "tokens";
  }

  quotaSubjectType(role) {
    return this.isTokenQuotaMode() ? `${role}_tokens` : role;
  }

  quotaSubjects(visitor, date) {
    if (this.isTokenQuotaMode()) {
      return [
        { type: "visitor_tokens", hash: visitor.visitorHash, date, limit: this.config.visitorDailyTokenLimit },
        { type: "ip_tokens", hash: visitor.ipHash, date, limit: this.config.ipDailyTokenLimit },
        { type: "global_tokens", hash: "all", date, limit: this.config.globalDailyTokenLimit }
      ];
    }
    return [
      { type: "visitor", hash: visitor.visitorHash, date, limit: this.config.visitorDailyLimit },
      { type: "ip", hash: visitor.ipHash, date, limit: this.config.ipDailyLimit },
      { type: "global", hash: "all", date, limit: this.config.globalDailyLimit }
    ];
  }

  buildQuotaSnapshot(used, nowMs) {
    const safeUsed = Math.max(0, Math.round(Number(used) || 0));
    if (this.isTokenQuotaMode()) {
      const limit = this.config.visitorDailyTokenLimit;
      const remaining = Math.max(0, limit - safeUsed);
      const percentRemaining = limit > 0
        ? Math.max(0, Math.min(100, Math.round((remaining / limit) * 100)))
        : 0;
      const displayLimit = limit > 0 ? Math.max(1, Math.round(limit / TOKEN_DISPLAY_SCALE)) : 0;
      const displayRemaining = remaining <= 0
        ? 0
        : Math.min(displayLimit, Math.max(1, Math.round(remaining / TOKEN_DISPLAY_SCALE)));
      return {
        enabled: true,
        mode: "tokens",
        unit: "tokens",
        limit,
        used: safeUsed,
        remaining,
        percentRemaining,
        displayScale: TOKEN_DISPLAY_SCALE,
        displayLimit,
        displayRemaining,
        resetsAt: resetAt(nowMs)
      };
    }
    const limit = this.config.visitorDailyLimit;
    return {
      enabled: true,
      mode: "requests",
      unit: "requests",
      limit,
      used: safeUsed,
      remaining: Math.max(0, limit - safeUsed),
      resetsAt: resetAt(nowMs)
    };
  }

  quota(visitor) {
    const nowMs = this.now();
    if (!this.config.enabled) {
      return {
        enabled: false,
        mode: this.config.quotaMode,
        unit: this.isTokenQuotaMode() ? "tokens" : "requests",
        limit: null,
        used: 0,
        remaining: null,
        resetsAt: resetAt(nowMs)
      };
    }
    const date = dateKey(nowMs);
    const subjectType = this.quotaSubjectType("visitor");
    if (this.rateLimitStore?.getQuotaCount) {
      return this.rateLimitStore.getQuotaCount(subjectType, visitor.visitorHash, date)
        .then((used) => this.buildQuotaSnapshot(used, nowMs));
    }
    const used = this.count(subjectType, visitor.visitorHash, date);
    return this.buildQuotaSnapshot(used, nowMs);
  }

  async globalQuotaStatus() {
    const nowMs = this.now();
    const date = dateKey(nowMs);
    const isTokens = this.isTokenQuotaMode();
    const limit = isTokens ? this.config.globalDailyTokenLimit : this.config.globalDailyLimit;
    const visitorLimit = isTokens ? this.config.visitorDailyTokenLimit : this.config.visitorDailyLimit;
    const ipLimit = isTokens ? this.config.ipDailyTokenLimit : this.config.ipDailyLimit;
    const subjectType = this.quotaSubjectType("global");
    let used = 0;
    if (this.config.enabled) {
      used = this.rateLimitStore?.getQuotaCount
        ? Number(await this.rateLimitStore.getQuotaCount(subjectType, "all", date) ?? 0)
        : this.count(subjectType, "all", date);
    }
    const remaining = Math.max(0, limit - used);
    const percentUsed = limit > 0 ? Math.min(100, Number(((used / limit) * 100).toFixed(1))) : 0;
    return {
      enabled: Boolean(this.config.enabled),
      mode: this.config.quotaMode,
      unit: isTokens ? "tokens" : "requests",
      limit,
      used,
      remaining,
      percentUsed,
      visitorDailyLimit: visitorLimit,
      ipDailyLimit: ipLimit,
      globalDailyLimit: limit,
      maxRequestTokens: isTokens ? this.config.maxRequestTokens : null,
      estimatedDailyBudgetCny: isTokens ? estimateEquivalentTokenCostCny(limit) : null,
      estimatedUsedCny: isTokens ? estimateEquivalentTokenCostCny(used) : null,
      resetsAt: resetAt(nowMs)
    };
  }

  checkTokenQuotaMemoryOrSqlite(visitor) {
    const date = dateKey(this.now());
    const subjects = this.quotaSubjects(visitor, date);
    if (subjects.some(({ type, hash, limit }) => limit === 0 || this.count(type, hash, date) >= limit)) {
      throw quotaError();
    }
  }

  consumeTokensMemory(visitor, amount) {
    const date = dateKey(this.now());
    for (const { type, hash } of this.quotaSubjects(visitor, date)) {
      const key = `${type}:${hash}:${date}`;
      this.usage.set(key, this.memoryCount(type, hash, date) + amount);
    }
  }

  consumeTokensSqlite(visitor, amount) {
    const nowMs = this.now();
    const date = dateKey(nowMs);
    const updatedAt = new Date(nowMs).toISOString();
    const subjects = this.quotaSubjects(visitor, date);
    this.database.exec("BEGIN IMMEDIATE");
    try {
      const statement = this.database.prepare(`
        INSERT INTO anonymous_daily_usage (
          subject_type, subject_hash, usage_date, usage_count, updated_at
        ) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(subject_type, subject_hash, usage_date) DO UPDATE SET
          usage_count = usage_count + excluded.usage_count,
          updated_at = excluded.updated_at
      `);
      for (const { type, hash } of subjects) {
        statement.run(type, hash, date, amount, updatedAt);
      }
      this.database.exec("COMMIT");
    } catch (error) {
      this.database.exec("ROLLBACK");
      throw error;
    }
  }

  reserveMemory(visitor) {
    const date = dateKey(this.now());
    const subjects = [
      ["visitor", visitor.visitorHash, this.config.visitorDailyLimit],
      ["ip", visitor.ipHash, this.config.ipDailyLimit],
      ["global", "all", this.config.globalDailyLimit]
    ];
    if (subjects.some(([type, hash, limit]) => limit === 0 || this.memoryCount(type, hash, date) >= limit)) {
      throw quotaError();
    }
    for (const [type, hash] of subjects) {
      const key = `${type}:${hash}:${date}`;
      this.usage.set(key, this.memoryCount(type, hash, date) + 1);
    }
  }

  reserveSqlite(visitor) {
    const date = dateKey(this.now());
    const updatedAt = new Date(this.now()).toISOString();
    const subjects = [
      ["visitor", visitor.visitorHash, this.config.visitorDailyLimit],
      ["ip", visitor.ipHash, this.config.ipDailyLimit],
      ["global", "all", this.config.globalDailyLimit]
    ];
    this.database.exec("BEGIN IMMEDIATE");
    try {
      for (const [type, hash, limit] of subjects) {
        if (limit === 0) throw quotaError();
        const result = this.database.prepare(`
          INSERT INTO anonymous_daily_usage (
            subject_type, subject_hash, usage_date, usage_count, updated_at
          ) VALUES (?, ?, ?, 1, ?)
          ON CONFLICT(subject_type, subject_hash, usage_date) DO UPDATE SET
            usage_count = usage_count + 1,
            updated_at = excluded.updated_at
          WHERE usage_count < ?
        `).run(type, hash, date, updatedAt, limit);
        if (changes(result) < 1) throw quotaError();
      }
      this.database.exec("COMMIT");
    } catch (error) {
      this.database.exec("ROLLBACK");
      throw error;
    }
  }

  reserveLlmUse(visitor) {
    if (!this.config.enabled) return this.quota(visitor);
    if (this.isTokenQuotaMode()) {
      const nowMs = this.now();
      const date = dateKey(nowMs);
      const subjects = this.quotaSubjects(visitor, date);
      if (this.rateLimitStore?.checkQuota) {
        return this.rateLimitStore.checkQuota(subjects).then((allowed) => {
          if (!allowed) throw quotaError();
          return this.quota(visitor);
        });
      }
      if (this.rateLimitStore?.getQuotaCount) {
        return Promise.all(
          subjects.map(async ({ type, hash, limit }) => {
            if (limit === 0) return false;
            const current = Number(await this.rateLimitStore.getQuotaCount(type, hash, date) ?? 0);
            return current < limit;
          })
        ).then((checks) => {
          if (checks.some((allowed) => !allowed)) throw quotaError();
          return this.quota(visitor);
        });
      }
      this.checkTokenQuotaMemoryOrSqlite(visitor);
      return this.quota(visitor);
    }
    if (this.rateLimitStore?.reserveQuota) {
      const nowMs = this.now();
      const date = dateKey(nowMs);
      const ttlMs = Math.max(1, Date.parse(resetAt(nowMs)) - nowMs);
      return this.rateLimitStore.reserveQuota([
        { type: "visitor", hash: visitor.visitorHash, date, limit: this.config.visitorDailyLimit },
        { type: "ip", hash: visitor.ipHash, date, limit: this.config.ipDailyLimit },
        { type: "global", hash: "all", date, limit: this.config.globalDailyLimit }
      ], ttlMs).then((reserved) => {
        if (!reserved) throw quotaError();
        return this.quota(visitor);
      });
    }
    if (this.database) this.reserveSqlite(visitor);
    else this.reserveMemory(visitor);
    return this.quota(visitor);
  }

  recordLlmTokenUsage(visitor, equivalentTokens) {
    if (!visitor) return null;
    if (!this.config.enabled || !this.isTokenQuotaMode()) {
      return this.quota(visitor);
    }
    const amount = Math.max(0, Math.round(Number(equivalentTokens) || 0));
    if (amount <= 0) return this.quota(visitor);
    const nowMs = this.now();
    const date = dateKey(nowMs);
    const subjects = this.quotaSubjects(visitor, date);
    if (this.rateLimitStore?.consumeQuota) {
      const ttlMs = Math.max(1, Date.parse(resetAt(nowMs)) - nowMs);
      return this.rateLimitStore.consumeQuota(subjects, amount, ttlMs)
        .then((visitorUsed) => this.buildQuotaSnapshot(visitorUsed, nowMs));
    }
    if (this.database) this.consumeTokensSqlite(visitor, amount);
    else this.consumeTokensMemory(visitor, amount);
    return this.quota(visitor);
  }

  publicStatus(visitor) {
    const quota = this.quota(visitor);
    return quota instanceof Promise
      ? quota.then((resolved) => ({ anonymous: true, quota: resolved }))
      : { anonymous: true, quota };
  }
}

export function createAnonymousAccessService(runtime, options = {}, env = process.env) {
  return new AnonymousAccessService({
    ...options,
    env,
    database: options.database ?? null,
    rateLimitStore: options.rateLimitStore ?? runtime?.storageRuntime?.ephemeral ?? null
  });
}

export function anonymousScopeKey(scope, key) {
  const normalizedScope = String(scope ?? "local").replace(/[^A-Za-z0-9_-]/gu, "").slice(0, 64) || "local";
  return `visitor:${normalizedScope}:${key}`;
}
