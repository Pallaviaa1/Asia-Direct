/**
 * External market factors service: live FX exchange rates + DB-backed & default
 * carrier/fuel/market benchmark factors for pricing & cost comparison.
 */
const { query } = require('../../helpers/dbQuery');

const FX_CACHE_TTL_MS = 20 * 60 * 1000; // 20 minutes
const fxCache = new Map();
let benchmarkTableEnsured = false;

// Fallback static rates (relative to USD) used only when live FX API is unreachable
const FALLBACK_USD_RATES = {
    USD: 1,
    ZAR: 18.2,
    CNY: 7.25,
    EUR: 0.92,
    GBP: 0.79,
    ZMW: 27.0,
    BWP: 13.6,
};

const DEFAULT_MARKET_BENCHMARKS = {
    sea: {
        label: 'Sea Freight (LCL / FCL benchmark)',
        rate_per_cbm_usd: { min: 95, mid: 145, max: 220 },
        baf_fuel_surcharge_pct: 12,
        peak_season_buffer_pct: 8,
    },
    air: {
        label: 'Air Freight (General cargo benchmark)',
        rate_per_kg_usd: { min: 4.2, mid: 6.5, max: 9.8 },
        fuel_surcharge_pct: 18,
        security_handling_pct: 5,
    },
    road: {
        label: 'Road Freight (Regional cross-border benchmark)',
        rate_per_kg_usd: { min: 0.45, mid: 0.85, max: 1.45 },
        fuel_surcharge_pct: 14,
        border_clearance_buffer_pct: 6,
    },
};

async function getLiveFxRates(baseCurrency = 'USD') {
    const base = String(baseCurrency || 'USD').trim().toUpperCase();
    const cached = fxCache.get(base);
    if (cached && cached.expiresAt > Date.now()) {
        return { ...cached.data, cached: true };
    }

    try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 5000);
        const res = await fetch(`https://open.er-api.com/v6/latest/${encodeURIComponent(base)}`, {
            signal: controller.signal,
        });
        clearTimeout(timer);

        if (!res.ok) throw new Error(`FX API HTTP ${res.status}`);
        const json = await res.json();
        if (json?.result !== 'success' || !json?.rates) {
            throw new Error('Invalid FX API payload');
        }

        const data = {
            source: 'open.er-api.com (live)',
            base,
            updated_utc: json.time_last_update_utc || new Date().toISOString(),
            rates: json.rates,
            live: true,
        };
        fxCache.set(base, { data, expiresAt: Date.now() + FX_CACHE_TTL_MS });
        return { ...data, cached: false };
    } catch (err) {
        // Compute approximate cross-rates from fallback USD table
        const baseUsd = FALLBACK_USD_RATES[base] || 1;
        const rates = {};
        for (const [cur, usdRate] of Object.entries(FALLBACK_USD_RATES)) {
            rates[cur] = Number((usdRate / baseUsd).toFixed(6));
        }
        return {
            source: `fallback (${err.message})`,
            base,
            updated_utc: new Date().toISOString(),
            rates,
            live: false,
            cached: false,
        };
    }
}

function normalizeCurrencyCode(code) {
    const c = String(code || 'USD').trim().toUpperCase();
    if (c === 'RAND' || c === 'R' || c === 'ZAR') return 'ZAR';
    if (c === 'DOLLAR' || c === 'US$' || c === '$' || c === 'USD') return 'USD';
    if (c === 'RMB' || c === 'YUAN' || c === 'CNY') return 'CNY';
    if (c === 'EURO' || c === 'EUR') return 'EUR';
    if (c === 'POUND' || c === 'GBP') return 'GBP';
    return c;
}

function convertCurrency(amount, fromCurrency, toCurrency, fxData) {
    const val = Number(amount);
    if (!Number.isFinite(val)) return null;
    const from = normalizeCurrencyCode(fromCurrency);
    const to = normalizeCurrencyCode(toCurrency);
    if (from === to) return Number(val.toFixed(2));

    const rates = fxData?.rates || {};
    const base = String(fxData?.base || 'USD').toUpperCase();

    let inBase;
    if (from === base) {
        inBase = val;
    } else if (rates[from]) {
        inBase = val / rates[from];
    } else {
        return null;
    }

    if (to === base) return Number(inBase.toFixed(2));
    if (!rates[to]) return null;
    return Number((inBase * rates[to]).toFixed(2));
}

function getExternalModeBenchmarks(freightMode = 'Sea') {
    const m = String(freightMode || 'Sea').trim().toLowerCase();
    if (m.includes('air')) return { mode: 'Air', ...DEFAULT_MARKET_BENCHMARKS.air };
    if (m.includes('road')) return { mode: 'Road', ...DEFAULT_MARKET_BENCHMARKS.road };
    return { mode: 'Sea', ...DEFAULT_MARKET_BENCHMARKS.sea };
}

async function ensureBenchmarkTable() {
    if (benchmarkTableEnsured) return;
    try {
        await query(`
            CREATE TABLE IF NOT EXISTS ai_market_benchmarks (
                id INT AUTO_INCREMENT PRIMARY KEY,
                origin VARCHAR(100) NULL,
                destination VARCHAR(100) NULL,
                freight_mode VARCHAR(30) NOT NULL,
                rate_unit ENUM('per_cbm', 'per_kg') NOT NULL DEFAULT 'per_cbm',
                min_rate_usd DECIMAL(10, 2) NOT NULL,
                mid_rate_usd DECIMAL(10, 2) NOT NULL,
                max_rate_usd DECIMAL(10, 2) NOT NULL,
                fuel_surcharge_pct DECIMAL(5, 2) NOT NULL DEFAULT 12.00,
                extra_buffer_pct DECIMAL(5, 2) NOT NULL DEFAULT 8.00,
                notes VARCHAR(255) NULL,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
            )
        `);
        benchmarkTableEnsured = true;
    } catch (_) {
        // Non-blocking fallback to defaults
    }
}

async function getExternalModeBenchmarksAsync({ origin = null, destination = null, freightMode = 'Sea' } = {}) {
    const base = getExternalModeBenchmarks(freightMode);
    try {
        await ensureBenchmarkTable();
        const mode = base.mode;
        const rows = await query(
            `SELECT * FROM ai_market_benchmarks
             WHERE LOWER(freight_mode) = LOWER(?)
               AND (origin IS NULL OR ? IS NULL OR LOWER(?) LIKE CONCAT('%', LOWER(origin), '%'))
               AND (destination IS NULL OR ? IS NULL OR LOWER(?) LIKE CONCAT('%', LOWER(destination), '%'))
             ORDER BY (origin IS NOT NULL) DESC, (destination IS NOT NULL) DESC, id DESC
             LIMIT 1`,
            [mode, origin, origin || '', destination, destination || '']
        );
        if (!rows.length) return { ...base, source: 'default_benchmark' };

        const r = rows[0];
        const range = {
            min: Number(r.min_rate_usd),
            mid: Number(r.mid_rate_usd),
            max: Number(r.max_rate_usd),
        };
        if (r.rate_unit === 'per_kg') {
            return {
                mode,
                label: `${mode} Freight (DB benchmark)`,
                rate_per_kg_usd: range,
                fuel_surcharge_pct: Number(r.fuel_surcharge_pct),
                security_handling_pct: Number(r.extra_buffer_pct),
                source: 'ai_market_benchmarks',
            };
        }
        return {
            mode,
            label: `${mode} Freight (DB benchmark)`,
            rate_per_cbm_usd: range,
            baf_fuel_surcharge_pct: Number(r.fuel_surcharge_pct),
            peak_season_buffer_pct: Number(r.extra_buffer_pct),
            source: 'ai_market_benchmarks',
        };
    } catch (_) {
        return { ...base, source: 'default_benchmark' };
    }
}

async function upsertMarketBenchmark({
    origin = null,
    destination = null,
    freightMode = 'Sea',
    rateUnit = null,
    minRateUsd,
    midRateUsd,
    maxRateUsd,
    fuelSurchargePct = 12,
    extraBufferPct = 8,
    notes = null,
}) {
    await ensureBenchmarkTable();
    const mode = getExternalModeBenchmarks(freightMode).mode;
    const unit = rateUnit || (mode === 'Air' || mode === 'Road' ? 'per_kg' : 'per_cbm');
    const res = await query(
        `INSERT INTO ai_market_benchmarks
         (origin, destination, freight_mode, rate_unit, min_rate_usd, mid_rate_usd, max_rate_usd, fuel_surcharge_pct, extra_buffer_pct, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [origin || null, destination || null, mode, unit, Number(minRateUsd), Number(midRateUsd), Number(maxRateUsd), Number(fuelSurchargePct), Number(extraBufferPct), notes]
    );
    return { id: res.insertId, origin, destination, freight_mode: mode, rate_unit: unit };
}

module.exports = {
    getLiveFxRates,
    normalizeCurrencyCode,
    convertCurrency,
    getExternalModeBenchmarks,
    getExternalModeBenchmarksAsync,
    upsertMarketBenchmark,
};
