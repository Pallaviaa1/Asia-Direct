const { processChatMessage } = require('../core/chatOrchestrator');
const { getGeminiStatus, getClaudeStatus, isClaudeAvailable, chatWithClaude } = require('../core/llmProvider');
const { getLanePricingStats, getFreightCostComparison } = require('../../services/data/pricingAnalyticsService');
const { predictLaneTransitAndDelay, recommendQuotePrice } = require('../../services/data/predictiveAnalyticsService');
const { upsertMarketBenchmark } = require('../../services/external/marketFactorService');
const { redactCostsForCustomer } = require('../core/tools');
const { loadUserContext } = require('../../services/permissions/userContext');
const { clearSessionMemory } = require('../core/conversationStore');
const {
    getChatHistory,
    getLatestSessionId,
    createNewSession,
    HISTORY_TTL_MINUTES,
} = require('../history/chatHistoryService');

const sendMessage = async (req, res) => {
    try {
        const { message, user_id, session_id } = req.body;

        const result = await processChatMessage({
            message,
            userId: user_id,
            sessionId: session_id,
        });

        if (!result.success) {
            return res.status(400).send(result);
        }

        return res.status(200).send(result);
    } catch (error) {
        console.error('AI chat error:', error);
        return res.status(500).send({
            success: false,
            message: error.message,
        });
    }
};

/**
 * GET /api/ai-chat/history?user_id=1&session_id=optional
 * Restores the latest (or given) session for chatbot-style persistence.
 */
const getHistory = async (req, res) => {
    try {
        const userId = Number(req.query.user_id);
        if (!userId) {
            return res.status(400).send({ success: false, message: 'user_id is required.' });
        }

        let sessionId = String(req.query.session_id || '').trim() || null;
        if (!sessionId) {
            sessionId = await getLatestSessionId(userId);
        }
        if (!sessionId) {
            return res.status(200).send({
                success: true,
                sessionId: null,
                messages: [],
                ttlMinutes: HISTORY_TTL_MINUTES,
            });
        }

        const messages = await getChatHistory(userId, sessionId, { limit: 50 });
        // Expired / empty → client starts fresh (don't revive dead session id)
        return res.status(200).send({
            success: true,
            sessionId: messages.length ? sessionId : null,
            messages,
            ttlMinutes: HISTORY_TTL_MINUTES,
        });
    } catch (error) {
        return res.status(500).send({ success: false, message: error.message });
    }
};

/**
 * POST /api/ai-chat/new-session  { user_id }
 * Starts a fresh chat (like "New chat" in ChatGPT).
 */
const newSession = async (req, res) => {
    try {
        const userId = Number(req.body.user_id);
        if (!userId) {
            return res.status(400).send({ success: false, message: 'user_id is required.' });
        }
        const sessionId = await createNewSession(userId);
        clearSessionMemory(sessionId);
        return res.status(200).send({
            success: true,
            sessionId,
            ttlMinutes: HISTORY_TTL_MINUTES,
        });
    } catch (error) {
        return res.status(500).send({ success: false, message: error.message });
    }
};

const getStatus = async (req, res) => {
    const gemini = getGeminiStatus();
    const claude = getClaudeStatus();
    return res.status(200).send({
        success: true,
        claude,
        geminiConfigured: gemini.configured,
        geminiAvailable: gemini.available,
        model: claude.available ? claude.model : gemini.model,
        fallbackModels: gemini.fallbackModels,
        cooldownSeconds: gemini.cooldownSeconds,
        cooldownReason: gemini.cooldownReason,
        mode: claude.available ? 'claude-primary' : gemini.available ? 'gemini-fallback' : 'rules-only',
        tools: [
            'compareLanePricing',
            'compareFreightCostVsQuote',
            'predictLaneTransit',
            'recommendQuotePrice',
            'getFreightFullDetails',
            'findSupplier',
            'getSupplierDetails',
            'countSuppliers',
            'getStaffDetails',
            'searchStaff',
            'countStaff',
            'searchClientKpi',
            'getClientKpiDetails',
            'countClientKpi',
            'getInvoicesByClient',
            'findClientsByName',
            'getMyInvoices',
            'getFreightsByClient',
            'getOrderDetails',
            'getOrdersByClient',
            'getOrdersByFreight',
            'countFreights',
            'countOrders',
            'getWarehouseOrderDetails',
            'getWarehouseOrders',
            'countWarehouseOrders',
            'getBatchDetails',
            'listBatches',
            'countBatches',
            'getShipmentDetails',
            'getShipments',
            'countShipments',
            'getClearanceDetails',
            'getClearances',
            'countClearances',
            'getClearanceOrders',
            'countClearanceOrders',
            'getClientDetails',
            'countClients',
            'getSageInvoiceDetails',
            'searchSageInvoices',
            'countSageInvoices',
            'getCashbookDetails',
            'searchCashbook',
            'countCashbook',
            'getSupplierInvoiceDetails',
            'searchSupplierInvoices',
            'countSupplierInvoices',
            'getCollectionDeliveryDetails',
            'searchCollectionDelivery',
            'countCollectionDelivery',
            'getTaskDetails',
            'searchTasks',
            'countTasks',
            'getLeaveDetails',
            'searchLeaves',
            'countLeaves',
            'getContactEnquiryDetails',
            'searchContactEnquiries',
            'countContactEnquiries',
            'getCountryOriginDetails',
            'searchCountryOrigins',
            'countCountryOrigins',
            'getPartnerDetails',
            'searchPartners',
            'countPartners',
            'getCompanyAddressDetails',
            'searchCompanyAddresses',
            'countCompanyAddresses',
        ],
    });
};

/**
 * Returns role-based chat suggestions.
 * Shortcuts only — users can still type any question.
 */
const getContext = async (req, res) => {
    try {
        const userId = Number(req.query.user_id || req.body?.user_id);
        if (!userId) {
            return res.status(400).send({ success: false, message: 'user_id is required' });
        }

        const ctx = await loadUserContext(userId);
        if (!ctx) {
            return res.status(404).send({ success: false, message: 'User not found or inactive' });
        }

        const common = [
            { id: 'freight', title: 'Freight status', desc: 'Track any freight by number', needsInput: true, prompt: 'Type your freight number (format: F-2026xxxxxx)' },
            { id: 'order', title: 'Order lookup', desc: 'Find an order by number', needsInput: true, prompt: 'Type your order number (format: OR000xxx)' },
            { id: 'warehouse', title: 'Warehouse order', desc: 'By warehouse id, freight, or order', needsInput: true, prompt: 'Type warehouse id, freight (F-2026xxxxxx), or order (OR000xxx)' },
            { id: 'batch', title: 'Batch status', desc: 'Look up a batch number', needsInput: true, prompt: 'Type your batch number (format: ADAWBxxxxxxx)' },
            { id: 'shipment', title: 'Shipment / waybill', desc: 'Shipment details by waybill or load', needsInput: true, prompt: 'Type your waybill/load (format: 999-xxxxxxxx or DLxxxxxxxxx)' },
            { id: 'clearance', title: 'Clearance', desc: 'Custom clearance / Update Clearance form', needsInput: true, prompt: 'Type your clearance number (format: C-2026xxxxx)' },
            { id: 'supplier', title: 'Find supplier', desc: 'Edit Supplier profile by company, name, email, or ID', needsInput: true, prompt: 'Type company name (e.g. SANBRO), email, or supplier ID' },
            { id: 'staff', title: 'Find staff', desc: 'Edit Staff profile by name, email, or ID', needsInput: true, prompt: 'Type staff name, email, or ID (e.g. Tshegofatso)' },
            { id: 'client_kpi', title: 'Client KPI', desc: 'Freight, orders, delivered, total amount', needsInput: true, prompt: 'Type client name (e.g. TGOOD) or All' },
            { id: 'sage_invoice', title: 'Sage invoice', desc: 'By document number or customer', needsInput: true, prompt: 'Type document number (ADZWINV…) or customer name/ref' },
            { id: 'freight_invoice', title: 'Freight invoice', desc: 'By ADINV reference, freight, or customer', needsInput: true, prompt: 'Type invoice ref (ADINV…), freight (F-…), or customer name' },
            { id: 'cashbook', title: 'Cashbook', desc: 'By bank ref, customer, or order', needsInput: true, prompt: 'Type bank ref (20260729001), customer name, or order (OR000…)' },
            { id: 'supplier_invoice', title: 'Supplier invoice', desc: 'By SUPINV reference, supplier, or waybill', needsInput: true, prompt: 'Type SUPINV…, supplier name, or waybill' },
            { id: 'collection_delivery', title: 'Collection / Delivery', desc: 'By freight, order, customer, or pending', needsInput: true, prompt: 'Type freight (F-…), order (OR000…), customer name, or Pending' },
            { id: 'task_manager', title: 'Task Manager', desc: 'Freight, clearance, or custom tasks', needsInput: true, prompt: 'Type Freight tasks, Clearance tasks, Custom tasks, Pending, or a name' },
            { id: 'leave_calendar', title: 'Leave Calendar', desc: 'Staff leave requests by name, status, or month', needsInput: true, prompt: 'Type Leave calendar, Pending, August 2026, or a staff name' },
            { id: 'contact_enquiries', title: 'Contact Us Enquiries', desc: 'By name, email, country, or nature', needsInput: true, prompt: 'Type email, name, country, Sales, or All' },
            { id: 'country_origin', title: 'Country of Origin', desc: 'Cities and sea/air/land ports', needsInput: true, prompt: 'Type country name (e.g. Austria) or All' },
            { id: 'customs_agent', title: 'Custom Agent', desc: 'Email, name, phone, country, address', needsInput: true, prompt: 'Type name, email, or All' },
            { id: 'freight_forwarder', title: 'Freight Forwarder', desc: 'Email, name, phone, country, address', needsInput: true, prompt: 'Type name, email, or All' },
            { id: 'groupage_warehouse', title: 'Groupage Warehouse', desc: 'Email, name, phone, country, address', needsInput: true, prompt: 'Type name, email, or All' },
            { id: 'transporter', title: 'Transporter', desc: 'Email, name, phone, country, address', needsInput: true, prompt: 'Type name, email, or All' },
            { id: 'company_addresses', title: 'Company Addresses', desc: 'Company name, email, country, telephone, reg/tax, address', needsInput: true, prompt: 'Type company name, country, or All' },
            { id: 'quotation', title: 'Quotation / quote', desc: 'By ADQO reference, freight, or customer', needsInput: true, prompt: 'Type quote ref (ADQO…), freight (F-…), or customer name' },
        ];

        let topics;
        if (ctx.isCustomer) {
            topics = [
                ...common.slice(0, 2),
                { id: 'orders', title: 'My orders', desc: 'Orders on your account', needsInput: false, message: 'Show my orders' },
                { id: 'warehouse_mine', title: 'My warehouse', desc: 'Your warehouse orders', needsInput: false, message: 'Show my warehouse orders' },
                { id: 'clearance_orders_mine', title: 'My clearance orders', desc: 'Clearance orders on your account', needsInput: false, message: 'Show my clearance orders' },
                { id: 'invoices', title: 'My invoices', desc: 'Invoices on your account only', needsInput: false, message: 'Show my invoices' },
                ...common.slice(2),
            ];
        } else {
            // Admin / staff — look up other people's data, not "my invoices"
            topics = [
                { id: 'sea_pricing', title: 'Sea Lane Pricing', desc: 'Compare DB sea quotes vs live FX', needsInput: false, message: 'Compare our China to South Africa sea freight pricing with current USD/ZAR rates for 10 CBM' },
                { id: 'air_pricing', title: 'Air Lane Pricing', desc: 'Compare DB air quotes vs live FX', needsInput: false, message: 'Compare our China to South Africa air freight pricing for 150 kg in ZAR' },
                { id: 'freight_margin', title: 'Freight Quote vs Cost', desc: 'Check margin & benchmark', needsInput: true, prompt: 'Type freight number (e.g. F-20261106005) for quote vs cost' },
                { id: 'transit_predict', title: 'Transit & Delay Predict', desc: 'Predict lane transit & warehouse dwell', needsInput: false, message: 'Predict transit time and delay risk for China to South Africa sea freight' },
                { id: 'quote_recommend', title: 'Quote Price Advisor', desc: 'Size-tier recommended quote', needsInput: false, message: 'Recommend a quote price for 10 CBM China to South Africa sea freight in ZAR' },
                ...common.slice(0, 2),
                { id: 'orders_client', title: 'Client orders', desc: 'Look up by client name or ID', needsInput: true, prompt: 'Type a client name (e.g. John) or Client ID' },
                { id: 'warehouse_client', title: 'Client warehouse', desc: 'Warehouse orders by client', needsInput: true, prompt: 'Type a client name (e.g. John)' },
                { id: 'clearance_orders_client', title: 'Order Clearance', desc: 'By client name, C-…, or goods', needsInput: true, prompt: 'Type client name, clearance number (C-…), or goods keyword' },
                { id: 'invoices_client', title: 'Client invoices', desc: 'Look up by client name or ID', needsInput: true, prompt: 'Type a client name (e.g. John) or Client ID (e.g. 21988)' },
                { id: 'disputes', title: 'Customer Query / Dispute', desc: 'By Dispute ID or name', needsInput: true, prompt: 'Type Dispute ID (format: D-xxxxxx) or a name' },
                { id: 'release_dashboard', title: 'Release Dashboard', desc: 'By order number or customer', needsInput: true, prompt: 'Type order number (format: OR000xxx) or customer name' },
                ...common.slice(2),
                { id: 'client_search', title: 'Find client', desc: 'Customer profile by name, email, or Customer ID', needsInput: true, prompt: 'Type a name, email, or Customer ID (e.g. CE21170)' },
            ];
        }

        return res.status(200).send({
            success: true,
            user: {
                id: ctx.userId,
                name: ctx.fullName,
                userType: ctx.userType,
                isAdmin: ctx.isAdmin,
                isStaff: ctx.isStaff,
                isCustomer: ctx.isCustomer,
                roleLabel: ctx.isAdmin ? 'Admin' : ctx.isStaff ? 'Staff' : 'Customer',
            },
            topics,
            tip: 'Shortcuts are optional. You can type any question in your own words.',
        });
    } catch (error) {
        return res.status(500).send({ success: false, message: error.message });
    }
};

const pricingCompare = async (req, res) => {
    try {
        const {
            freight_number,
            origin,
            destination,
            freight_mode,
            weight_kg,
            cbm,
            target_currency = 'ZAR',
            with_ai_summary = true,
            user_id = 1,
        } = req.body || {};

        if (!freight_number && !origin && !destination) {
            return res.status(400).send({
                success: false,
                message: 'Provide freight_number or origin/destination for pricing comparison.',
            });
        }

        const ctx = user_id ? await loadUserContext(Number(user_id)) : null;
        const rawComparison = freight_number
            ? await getFreightCostComparison({ freightNumber: freight_number, targetCurrency: target_currency })
            : await getLanePricingStats({
                  origin,
                  destination,
                  freightMode: freight_mode,
                  weightKg: weight_kg,
                  cbm,
                  targetCurrency: target_currency,
              });
        const comparison = !ctx || ctx.isCustomer ? redactCostsForCustomer(rawComparison, { isCustomer: true }) : rawComparison;

        let aiSummary = null;
        let provider = 'analytics-only';
        if (with_ai_summary && isClaudeAvailable()) {
            try {
                const prompt =
                    `Analyze this pricing & cost comparison JSON and give a concise summary (DB vs external FX/market benchmark, margin risk, and recommended pricing note):\n` +
                    JSON.stringify(comparison);
                const aiRes = await chatWithClaude(prompt, [], ctx || { userId: 1, isAdmin: true }, `pricing-${Date.now()}`);
                if (aiRes?.reply) {
                    aiSummary = aiRes.reply;
                    provider = 'claude';
                }
            } catch (err) {
                console.warn('Claude pricing summary skipped:', err.message);
            }
        }

        return res.status(200).send({
            success: true,
            provider,
            ai_summary: aiSummary,
            data: comparison,
        });
    } catch (error) {
        return res.status(500).send({
            success: false,
            message: error.message,
        });
    }
};

const predict = async (req, res) => {
    try {
        const {
            origin,
            destination,
            freight_mode = 'Sea',
            weight_kg,
            cbm,
            target_currency = 'ZAR',
        } = req.body || {};

        const [transit, quoteRecommendation] = await Promise.all([
            predictLaneTransitAndDelay({ origin, destination, freightMode: freight_mode }),
            recommendQuotePrice({
                origin,
                destination,
                freightMode: freight_mode,
                weightKg: weight_kg,
                cbm,
                targetCurrency: target_currency,
            }),
        ]);

        return res.status(200).send({
            success: true,
            data: { transit, quote_recommendation: quoteRecommendation },
        });
    } catch (error) {
        return res.status(500).send({ success: false, message: error.message });
    }
};

const saveBenchmark = async (req, res) => {
    try {
        const { user_id, origin, destination, freight_mode, rate_unit, min_rate_usd, mid_rate_usd, max_rate_usd, fuel_surcharge_pct, extra_buffer_pct, notes } = req.body || {};
        const ctx = user_id ? await loadUserContext(Number(user_id)) : null;
        if (!ctx || ctx.isCustomer) {
            return res.status(403).send({ success: false, message: 'Only Admin or Staff can update market benchmarks.' });
        }
        if (min_rate_usd == null || mid_rate_usd == null || max_rate_usd == null) {
            return res.status(400).send({ success: false, message: 'min_rate_usd, mid_rate_usd, and max_rate_usd are required.' });
        }
        const saved = await upsertMarketBenchmark({
            origin,
            destination,
            freightMode: freight_mode || 'Sea',
            rateUnit: rate_unit || null,
            minRateUsd: min_rate_usd,
            midRateUsd: mid_rate_usd,
            maxRateUsd: max_rate_usd,
            fuelSurchargePct: fuel_surcharge_pct ?? 12,
            extraBufferPct: extra_buffer_pct ?? 8,
            notes: notes || null,
        });
        return res.status(200).send({ success: true, data: saved });
    } catch (error) {
        return res.status(500).send({ success: false, message: error.message });
    }
};

const sendMessageStream = async (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    if (typeof res.flushHeaders === 'function') res.flushHeaders();

    const sendEvent = (event, payload) => {
        if (res.writableEnded) return;
        res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
    };

    try {
        const { message, user_id, session_id } = req.body || {};
        let streamedAnyToken = false;

        const result = await processChatMessage({
            message,
            userId: user_id,
            sessionId: session_id,
            streamHooks: {
                onStatus: (text) => sendEvent('status', { text }),
                onToken: (text) => {
                    streamedAnyToken = true;
                    sendEvent('token', { text });
                },
            },
        });

        if (!result.success) {
            sendEvent('error', { message: result.message || 'Request failed' });
            return res.end();
        }

        // If fallback (rules/Gemini) answered without streaming tokens, emit reply smoothly
        if (!streamedAnyToken && result.reply) {
            const chunks = result.reply.match(/\S+\s*/g) || [result.reply];
            for (const c of chunks) {
                sendEvent('token', { text: c });
            }
        }

        sendEvent('done', result);
        return res.end();
    } catch (error) {
        console.error('Claude AI stream error:', error);
        sendEvent('error', { message: error.message });
        return res.end();
    }
};

module.exports = { sendMessage, sendMessageStream, getStatus, getContext, getHistory, newSession, pricingCompare, predict, saveBenchmark };
