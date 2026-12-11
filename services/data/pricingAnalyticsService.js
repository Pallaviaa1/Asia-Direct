/**
 * Historical DB pricing & cost comparison service (read-only).
 * Reads tbl_freight, countries, shipping_estimate, and freight_quote_estimate.
 */
const { query } = require('../../helpers/dbQuery');
const { getLiveFxRates, convertCurrency, getExternalModeBenchmarksAsync } = require('../external/marketFactorService');

function toNum(v) {
    const n = parseFloat(v);
    return Number.isFinite(n) ? n : 0;
}

function round2(n) {
    return Number((Number(n) || 0).toFixed(2));
}

async function getLanePricingStats({
    origin = null,
    destination = null,
    freightMode = null,
    weightKg = null,
    cbm = null,
    targetCurrency = 'ZAR',
    limit = 25,
} = {}) {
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
        conditions.push(`f.freight LIKE ?`);
        params.push(`%${String(freightMode).trim()}%`);
    }

    const rowLimit = Math.min(Math.max(Number(limit) || 25, 1), 100);
    params.push(rowLimit);

    const rows = await query(
        `SELECT
            f.id AS freight_id,
            f.freight_number,
            f.freight AS freight_mode,
            f.incoterm,
            f.weight,
            f.dimension AS cbm,
            f.no_of_packages,
            f.date,
            co.name AS origin_country,
            cd.name AS destination_country,
            se.total_amount AS estimate_total,
            se.des_currency AS estimate_currency,
            se.freight_amount,
            se.freight_currency,
            se.freight_gp,
            se.Supplier_Quote_Amount AS supplier_quote_amount,
            se.exchange_rate AS db_exchange_rate,
            fqe.sumof_finalamount AS quote_final_amount,
            fqe.sumof_totalcost AS quote_total_cost,
            fqe.final_base_currency AS quote_currency
         FROM tbl_freight f
         LEFT JOIN countries co ON co.id = f.collection_from
         LEFT JOIN countries cd ON cd.id = f.delivery_to
         LEFT JOIN shipping_estimate se ON se.id = (
             SELECT s2.id FROM shipping_estimate s2 WHERE s2.freight_id = f.id ORDER BY s2.id DESC LIMIT 1
         )
         LEFT JOIN freight_quote_estimate fqe ON fqe.id = (
             SELECT q2.id FROM freight_quote_estimate q2
             WHERE q2.freight_id = f.id AND (q2.is_deleted = 0 OR q2.is_deleted IS NULL)
             ORDER BY q2.id DESC LIMIT 1
         )
         WHERE ${conditions.join(' AND ')}
           AND (COALESCE(se.total_amount, 0) > 0 OR COALESCE(fqe.sumof_finalamount, 0) > 0)
         ORDER BY f.id DESC
         LIMIT ?`,
        params
    );

    const fxData = await getLiveFxRates('USD');
    const targetCur = String(targetCurrency || 'ZAR').trim().toUpperCase();

    const samples = [];
    const normalizedTotals = [];
    const perKgRates = [];
    const perCbmRates = [];
    const freightOnlyPerCbmRates = [];
    let sumTotalForWeight = 0;
    let sumWeightKg = 0;
    let sumTotalForCbm = 0;
    let sumCbm = 0;
    let sumFreightOnlyForCbm = 0;
    let sumFreightOnlyCbm = 0;

    for (const r of rows) {
        const rawAmount = toNum(r.quote_final_amount) > 0 ? toNum(r.quote_final_amount) : toNum(r.estimate_total);
        const rawCurrency = String(
            (toNum(r.quote_final_amount) > 0 ? r.quote_currency : r.estimate_currency) || r.freight_currency || 'ZAR'
        ).toUpperCase();
        const converted = convertCurrency(rawAmount, rawCurrency, targetCur, fxData);
        const freightOnlyConverted =
            toNum(r.freight_amount) > 0
                ? convertCurrency(toNum(r.freight_amount), r.freight_currency || rawCurrency, targetCur, fxData)
                : null;
        const costRaw = toNum(r.supplier_quote_amount) > 0 ? toNum(r.supplier_quote_amount) : toNum(r.quote_total_cost);
        const costConverted = costRaw > 0 ? convertCurrency(costRaw, rawCurrency, targetCur, fxData) : null;
        const w = toNum(r.weight);
        const d = toNum(r.cbm);

        if (converted != null && converted > 0) {
            normalizedTotals.push(converted);
            if (w > 0) {
                perKgRates.push(converted / w);
                sumTotalForWeight += converted;
                sumWeightKg += w;
            }
            if (d > 0) {
                perCbmRates.push(converted / d);
                sumTotalForCbm += converted;
                sumCbm += d;
            }
        }
        if (freightOnlyConverted != null && freightOnlyConverted > 0 && d > 0) {
            freightOnlyPerCbmRates.push(freightOnlyConverted / d);
            sumFreightOnlyForCbm += freightOnlyConverted;
            sumFreightOnlyCbm += d;
        }

        samples.push({
            freight_number: r.freight_number,
            freight_mode: r.freight_mode,
            origin: r.origin_country,
            destination: r.destination_country,
            weight_kg: w || null,
            cbm: d || null,
            raw_amount: rawAmount,
            raw_currency: rawCurrency,
            converted_amount: converted,
            freight_only_converted: freightOnlyConverted,
            cost_in_target: costConverted,
            target_currency: targetCur,
        });
    }

    const avg = (arr) => (arr.length ? round2(arr.reduce((a, b) => a + b, 0) / arr.length) : null);
    const min = (arr) => (arr.length ? round2(Math.min(...arr)) : null);
    const max = (arr) => (arr.length ? round2(Math.max(...arr)) : null);
    const median = (arr) => {
        if (!arr.length) return null;
        const s = [...arr].sort((a, b) => a - b);
        const mid = Math.floor(s.length / 2);
        return round2(s.length % 2 !== 0 ? s[mid] : (s[mid - 1] + s[mid]) / 2);
    };

    const avgPerKg = avg(perKgRates);
    const medianPerKg = median(perKgRates);
    const avgPerCbm = avg(perCbmRates);
    const medianPerCbm = median(perCbmRates);
    const freightOnlyMedianPerCbm = median(freightOnlyPerCbmRates);
    const ext = await getExternalModeBenchmarksAsync({
        origin,
        destination,
        freightMode: freightMode || rows[0]?.freight_mode || 'Sea',
    });

    // Compute suggested external benchmark in targetCurrency if weightKg or cbm is provided
    let externalEstimateTarget = null;
    if (ext.rate_per_cbm_usd && toNum(cbm) > 0) {
        const baseUsd = toNum(cbm) * ext.rate_per_cbm_usd.mid;
        const withSurcharges = baseUsd * (1 + (ext.baf_fuel_surcharge_pct + ext.peak_season_buffer_pct) / 100);
        externalEstimateTarget = convertCurrency(withSurcharges, 'USD', targetCur, fxData);
    } else if (ext.rate_per_kg_usd && toNum(weightKg) > 0) {
        const baseUsd = toNum(weightKg) * ext.rate_per_kg_usd.mid;
        const withSurcharges = baseUsd * (1 + (ext.fuel_surcharge_pct + (ext.security_handling_pct || ext.border_clearance_buffer_pct || 0)) / 100);
        externalEstimateTarget = convertCurrency(withSurcharges, 'USD', targetCur, fxData);
    }

    const bestPerCbm = medianPerCbm || avgPerCbm;
    const bestPerKg = medianPerKg || avgPerKg;
    const dbProjectedTarget =
        toNum(cbm) > 0 && bestPerCbm
            ? round2(toNum(cbm) * bestPerCbm)
            : toNum(weightKg) > 0 && bestPerKg
                ? round2(toNum(weightKg) * bestPerKg)
                : avg(normalizedTotals);

    return {
        filters: { origin, destination, freightMode, weightKg, cbm, targetCurrency: targetCur },
        sample_count: samples.length,
        db_stats: {
            currency: targetCur,
            min_total: min(normalizedTotals),
            avg_total: avg(normalizedTotals),
            max_total: max(normalizedTotals),
            avg_per_kg: avgPerKg,
            median_per_kg: medianPerKg,
            avg_per_cbm: avgPerCbm,
            median_per_cbm: medianPerCbm,
            freight_only_median_per_cbm: freightOnlyMedianPerCbm,
            db_projected_price: dbProjectedTarget,
        },
        external_factors: {
            fx_source: fxData.source,
            fx_live: fxData.live,
            usd_to_target: fxData.rates[targetCur] || null,
            cny_to_target: convertCurrency(1, 'CNY', targetCur, fxData),
            market_benchmark: ext,
            external_projected_price: externalEstimateTarget,
        },
        recent_samples: samples.slice(0, 8),
    };
}

async function getFreightCostComparison({ freightNumber, targetCurrency = 'ZAR' } = {}) {
    if (!freightNumber) {
        throw new Error('freightNumber is required');
    }

    const freights = await query(
        `SELECT f.id, f.freight_number, f.freight AS freight_mode, f.weight, f.dimension AS cbm,
                f.no_of_packages, f.incoterm, co.name AS origin_country, cd.name AS destination_country
         FROM tbl_freight f
         LEFT JOIN countries co ON co.id = f.collection_from
         LEFT JOIN countries cd ON cd.id = f.delivery_to
         WHERE f.freight_number = ? AND (f.is_deleted = 0 OR f.is_deleted IS NULL)
         LIMIT 1`,
        [String(freightNumber).trim()]
    );

    if (!freights.length) {
        return { found: false, freight_number: freightNumber };
    }

    const f = freights[0];
    const [estimates, quotes] = await Promise.all([
        query(
            `SELECT id, total_amount, des_currency, freight_amount, freight_currency, freight_gp,
                    origin_amount, des_amount, sub_amount, Supplier_Quote_Amount, exchange_rate
             FROM shipping_estimate WHERE freight_id = ? ORDER BY id DESC LIMIT 1`,
            [f.id]
        ).catch(() => []),
        query(
            `SELECT id, reference_no, final_base_currency, sumof_totalcost, sumof_finalamount, sumof_vatincl, status
             FROM freight_quote_estimate
             WHERE freight_id = ? AND (is_deleted = 0 OR is_deleted IS NULL)
             ORDER BY id DESC LIMIT 1`,
            [f.id]
        ).catch(() => []),
    ]);

    const fxData = await getLiveFxRates('USD');
    const targetCur = String(targetCurrency || 'ZAR').trim().toUpperCase();
    const est = estimates[0] || null;
    const quo = quotes[0] || null;

    const quoteAmount = quo ? toNum(quo.sumof_finalamount) : (est ? toNum(est.total_amount) : 0);
    const quoteCur = (quo?.final_base_currency || est?.des_currency || est?.freight_currency || 'ZAR').toUpperCase();
    const supplierCost = est ? toNum(est.Supplier_Quote_Amount) : (quo ? toNum(quo.sumof_totalcost) : 0);
    const costCur = (est?.freight_currency || quoteCur).toUpperCase();

    const quoteInTarget = convertCurrency(quoteAmount, quoteCur, targetCur, fxData);
    const costInTarget = convertCurrency(supplierCost, costCur, targetCur, fxData);
    const freightOnlyInTarget =
        est && toNum(est.freight_amount) > 0
            ? convertCurrency(toNum(est.freight_amount), est.freight_currency || quoteCur, targetCur, fxData)
            : null;
    const originChargesInTarget =
        est && toNum(est.origin_amount) > 0
            ? convertCurrency(toNum(est.origin_amount), est.des_currency || quoteCur, targetCur, fxData)
            : null;
    const destinationChargesInTarget =
        est && toNum(est.des_amount) > 0
            ? convertCurrency(toNum(est.des_amount), est.des_currency || quoteCur, targetCur, fxData)
            : null;
    const marginAmount = quoteInTarget != null && costInTarget != null ? round2(quoteInTarget - costInTarget) : null;
    const marginPct = quoteInTarget > 0 && marginAmount != null ? round2((marginAmount / quoteInTarget) * 100) : null;

    const laneBench = await getLanePricingStats({
        origin: f.origin_country,
        destination: f.destination_country,
        freightMode: f.freight_mode,
        weightKg: f.weight,
        cbm: f.dimension ?? f.cbm,
        targetCurrency: targetCur,
        limit: 15,
    });

    return {
        found: true,
        freight: {
            freight_id: f.id,
            freight_number: f.freight_number,
            freight_mode: f.freight_mode,
            origin: f.origin_country,
            destination: f.destination_country,
            weight_kg: toNum(f.weight) || null,
            cbm: toNum(f.cbm) || null,
            incoterm: f.incoterm,
        },
        quote_vs_cost: {
            target_currency: targetCur,
            quoted_amount_raw: quoteAmount || null,
            quoted_currency: quoteCur,
            quoted_in_target: quoteInTarget,
            freight_only_in_target: freightOnlyInTarget,
            origin_charges_in_target: originChargesInTarget,
            destination_charges_in_target: destinationChargesInTarget,
            supplier_or_cost_raw: supplierCost || null,
            cost_currency: costCur,
            cost_in_target: costInTarget,
            estimated_margin: marginAmount,
            estimated_margin_pct: marginPct,
            db_recorded_exchange_rate: est?.exchange_rate || null,
            live_fx_rate_quote_to_target: convertCurrency(1, quoteCur, targetCur, fxData),
        },
        lane_comparison: laneBench.db_stats,
        external_factors: laneBench.external_factors,
    };
}

module.exports = {
    getLanePricingStats,
    getFreightCostComparison,
};
