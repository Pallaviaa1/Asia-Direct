/**
 * Phase 2 Predictive Analytics Service (read-only).
 * Predicts lane transit time / delay risk and size-tier recommended quote prices.
 */
const { query } = require('../../helpers/dbQuery');
const { getLanePricingStats } = require('./pricingAnalyticsService');

function toNum(v) {
    const n = parseFloat(v);
    return Number.isFinite(n) ? n : 0;
}

function round2(n) {
    return Number((Number(n) || 0).toFixed(2));
}

function median(arr) {
    if (!arr.length) return null;
    const s = [...arr].sort((a, b) => a - b);
    const mid = Math.floor(s.length / 2);
    return round2(s.length % 2 !== 0 ? s[mid] : (s[mid - 1] + s[mid]) / 2);
}

async function predictLaneTransitAndDelay({ origin = null, destination = null, freightMode = null, limit = 50 } = {}) {
    const conditions = [`(f.is_deleted = 0 OR f.is_deleted IS NULL)`];
    const params = [];

    if (origin) {
        conditions.push(`co.name LIKE ?`);
        params.push(`%${String(origin).trim()}%`);
    }
    if (destination) {
        conditions.push(`cd.name LIKE ?`);
        params.push(`%${String(destination).trim()}%`);
    }
    if (freightMode) {
        conditions.push(`COALESCE(f.freight, o.freight) LIKE ?`);
        params.push(`%${String(freightMode).trim()}%`);
    }

    const rowLimit = Math.min(Math.max(Number(limit) || 50, 1), 150);
    params.push(rowLimit);

    const rows = await query(
        `SELECT
            o.id AS order_id,
            o.order_number,
            f.transit_time,
            COALESCE(f.freight, o.freight) AS freight_mode,
            co.name AS origin_country,
            cd.name AS destination_country,
            wao.days_in_warehouse,
            wao.warehousing_date,
            wao.dispatched_date
         FROM tbl_orders o
         LEFT JOIN tbl_freight f ON f.id = o.freight_id
         LEFT JOIN countries co ON co.id = COALESCE(f.collection_from, o.collection_from)
         LEFT JOIN countries cd ON cd.id = COALESCE(f.delivery_to, o.delivery_to)
         LEFT JOIN warehouse_assign_order wao ON wao.order_id = o.id OR (f.id IS NOT NULL AND wao.freight_id = f.id)
         WHERE ${conditions.join(' AND ')}
         ORDER BY o.id DESC
         LIMIT ?`,
        params
    );

    const transitDays = [];
    const warehouseDays = [];
    let delayedCount = 0;

    for (const r of rows) {
        const tt = toNum(r.transit_time);
        if (tt > 0 && tt < 365) transitDays.push(tt);

        const wd = toNum(r.days_in_warehouse);
        if (wd > 0 && wd < 365) {
            warehouseDays.push(wd);
            if (wd > 14) delayedCount++;
        }
    }

    const expectedTransit = median(transitDays);
    const avgWarehouseDwell = warehouseDays.length
        ? round2(warehouseDays.reduce((a, b) => a + b, 0) / warehouseDays.length)
        : null;
    const delayRatePct = warehouseDays.length ? round2((delayedCount / warehouseDays.length) * 100) : null;
    const riskLevel =
        delayRatePct == null ? 'Unknown' : delayRatePct >= 35 ? 'High' : delayRatePct >= 15 ? 'Medium' : 'Low';

    return {
        filters: { origin, destination, freightMode },
        sample_orders: rows.length,
        transit_samples: transitDays.length,
        warehouse_samples: warehouseDays.length,
        prediction: {
            expected_transit_days: expectedTransit,
            min_transit_days: transitDays.length ? Math.min(...transitDays) : null,
            max_transit_days: transitDays.length ? Math.max(...transitDays) : null,
            avg_warehouse_dwell_days: avgWarehouseDwell,
            warehouse_delay_over_14d_pct: delayRatePct,
            delay_risk_level: riskLevel,
        },
    };
}

async function recommendQuotePrice({
    origin = null,
    destination = null,
    freightMode = 'Sea',
    weightKg = null,
    cbm = null,
    targetCurrency = 'ZAR',
} = {}) {
    const lane = await getLanePricingStats({
        origin,
        destination,
        freightMode,
        weightKg,
        cbm,
        targetCurrency,
        limit: 40,
    });

    const isSea = String(freightMode || 'Sea').toLowerCase().includes('sea');
    const cbmVal = toNum(cbm);
    const kgVal = toNum(weightKg);

    let sizeTier = 'standard';
    if (isSea && cbmVal > 0) {
        sizeTier = cbmVal < 1 ? 'small (<1 CBM)' : cbmVal <= 10 ? 'medium (1-10 CBM)' : 'large (10+ CBM)';
    } else if (!isSea && kgVal > 0) {
        sizeTier = kgVal < 50 ? 'small (<50 kg)' : kgVal <= 250 ? 'medium (50-250 kg)' : 'large (250+ kg)';
    }

    // Filter recent_samples to matching size tier if enough samples exist
    const tierRates = (lane.recent_samples || [])
        .filter((s) => {
            if (!s.converted_amount) return false;
            if (isSea && cbmVal > 0 && s.cbm > 0) {
                if (cbmVal < 1) return s.cbm < 1.5;
                if (cbmVal <= 10) return s.cbm >= 1 && s.cbm <= 15;
                return s.cbm >= 8;
            }
            if (!isSea && kgVal > 0 && s.weight_kg > 0) {
                if (kgVal < 50) return s.weight_kg < 75;
                if (kgVal <= 250) return s.weight_kg >= 30 && s.weight_kg <= 300;
                return s.weight_kg >= 150;
            }
            return false;
        })
        .map((s) => (isSea && s.cbm > 0 ? s.converted_amount / s.cbm : s.weight_kg > 0 ? s.converted_amount / s.weight_kg : null))
        .filter((v) => v != null && v > 0);

    const tierUnitMedian = median(tierRates);
    const fallbackUnitMedian = isSea ? lane.db_stats.median_per_cbm : lane.db_stats.median_per_kg;
    const recommendedUnitRate = tierUnitMedian || fallbackUnitMedian;
    const qty = isSea ? cbmVal : kgVal;
    const recommendedAllInQuote =
        recommendedUnitRate && qty > 0 ? round2(recommendedUnitRate * qty) : lane.db_stats.db_projected_price;

    return {
        filters: lane.filters,
        size_tier: sizeTier,
        tier_sample_count: tierRates.length,
        recommended_unit_rate: recommendedUnitRate,
        unit_label: isSea ? `${lane.db_stats.currency}/CBM` : `${lane.db_stats.currency}/kg`,
        recommended_all_in_quote: recommendedAllInQuote,
        external_freight_only_benchmark: lane.external_factors.external_projected_price,
        fx_live: lane.external_factors.fx_live,
        usd_to_target: lane.external_factors.usd_to_target,
        overall_lane_stats: lane.db_stats,
    };
}

module.exports = {
    predictLaneTransitAndDelay,
    recommendQuotePrice,
};
