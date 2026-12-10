/**
 * Idempotent migration & backfill script for menu-wise CRUD permissions.
 *
 * Usage:
 *   node scripts/backfillMenuPermissions.js --dry-run   # Preview changes without writing
 *   node scripts/backfillMenuPermissions.js             # Apply schema updates, seed menus, and backfill permissions
 */
require('dotenv').config();
const con = require('../config/database');

const DRY_RUN = process.argv.includes('--dry-run');

function query(sql, params = []) {
    return new Promise((resolve, reject) => {
        con.query(sql, params, (err, rows) => {
            if (err) return reject(err);
            resolve(rows);
        });
    });
}

function inferActionType(routeName = '', routeUrl = '') {
    const text = `${routeName} ${routeUrl}`.toLowerCase();
    if (/\b(delete|remove)\b/.test(text)) return 'delete';
    if (/\b(add|create|insert)\b/.test(text)) return 'add';
    if (/\b(edit|update|assign|move|change|approve|status|revert|upload|attach)\b/.test(text)) return 'edit';
    return 'view';
}

const SIDEBAR_MENUS = [
    { key: 'dashboard', name: 'Dashboard', parentKey: null, sort: 10 },

    { key: 'enquiries', name: 'Enquiries', parentKey: null, sort: 20 },
    { key: 'freight_by_admin', name: 'Freight by Admin', parentKey: 'enquiries', sort: 21 },
    { key: 'freight_by_user', name: 'Freight by User', parentKey: 'enquiries', sort: 22 },
    { key: 'custom_by_admin', name: 'Custom by Admin', parentKey: 'enquiries', sort: 23 },
    { key: 'custom_by_user', name: 'Custom by User', parentKey: 'enquiries', sort: 24 },
    { key: 'dispute', name: 'Dispute', parentKey: 'enquiries', sort: 25 },
    { key: 'notifications', name: 'Notifications', parentKey: 'enquiries', sort: 26 },

    { key: 'freight_management', name: 'Freight Management', parentKey: null, sort: 30 },
    { key: 'freight_orders', name: 'Freight Orders', parentKey: 'freight_management', sort: 31 },
    { key: 'shipments', name: 'Shipments', parentKey: 'freight_management', sort: 32 },
    { key: 'released_dashboard', name: 'Released Dashboard', parentKey: 'freight_management', sort: 33 },
    { key: 'clearance_order', name: 'Clearance Order', parentKey: 'freight_management', sort: 34 },

    { key: 'accounts', name: 'Accounts', parentKey: null, sort: 40 },
    { key: 'quotes', name: 'Quotes', parentKey: 'accounts', sort: 41 },
    { key: 'invoices', name: 'Invoices', parentKey: 'accounts', sort: 42 },
    { key: 'invoice_recon', name: 'Invoice recon', parentKey: 'accounts', sort: 43 },
    { key: 'sage_customer_invoices', name: 'Sage Customer Invoices', parentKey: 'accounts', sort: 44 },
    { key: 'cashbook', name: 'Cashbook', parentKey: 'accounts', sort: 45 },
    { key: 'supplier_invoice', name: 'Supplier Invoice', parentKey: 'accounts', sort: 46 },

    { key: 'reports', name: 'Reports', parentKey: null, sort: 50 },
    { key: 'reports_customer', name: 'Customer', parentKey: 'reports', sort: 51 },
    { key: 'customer_balance', name: 'Customer Balance', parentKey: 'reports_customer', sort: 511 },
    { key: 'customer_statement', name: 'Customer Statement', parentKey: 'reports_customer', sort: 512 },
    { key: 'customer_invoices_report', name: 'Customer Invoices', parentKey: 'reports_customer', sort: 513 },
    { key: 'customer_quotes_report', name: 'Customer Quotes', parentKey: 'reports_customer', sort: 514 },
    { key: 'quotes_by_customer', name: 'Quotes By Customer', parentKey: 'reports_customer', sort: 515 },
    { key: 'quotes_by_rep', name: 'Quotes by Rep.', parentKey: 'reports_customer', sort: 516 },
    { key: 'customer_unallocated', name: 'Customer Unallocated', parentKey: 'reports_customer', sort: 517 },
    { key: 'sage_invoice_report', name: 'Sage Invoice Report', parentKey: 'reports_customer', sort: 518 },

    { key: 'reports_sales', name: 'Sales', parentKey: 'reports', sort: 52 },
    { key: 'quote_item_summary', name: 'Quote item Summary', parentKey: 'reports_sales', sort: 521 },
    { key: 'sales_by_customer', name: 'Sales by Customer', parentKey: 'reports_sales', sort: 522 },
    { key: 'sales_by_customer_summary', name: 'Sales by Customer Summary', parentKey: 'reports_sales', sort: 523 },
    { key: 'sales_by_item', name: 'Sales by Item', parentKey: 'reports_sales', sort: 524 },
    { key: 'sales_by_sales_rep', name: 'Sales by Sales Rep', parentKey: 'reports_sales', sort: 525 },

    { key: 'reports_shipments', name: 'Shipments Reports', parentKey: 'reports', sort: 53 },
    { key: 'freight_by_admin_reports', name: 'Freight by Admin Reports', parentKey: 'reports_shipments', sort: 531 },
    { key: 'freight_by_admin_by_customer', name: 'Freight by Admin - By Customer', parentKey: 'reports_shipments', sort: 532 },
    { key: 'freight_by_admin_item_report', name: 'Freight By Admin - Item Report', parentKey: 'reports_shipments', sort: 533 },
    { key: 'freight_by_admin_sales_rep', name: 'Freight by Admin - Sales Rep', parentKey: 'reports_shipments', sort: 534 },
    { key: 'freight_orders_reports', name: 'Freight Orders Reports', parentKey: 'reports_shipments', sort: 535 },
    { key: 'freight_orders_by_customer', name: 'Freight Orders - By Customer', parentKey: 'reports_shipments', sort: 536 },
    { key: 'freight_orders_item_report', name: 'Freight Orders - Item Report', parentKey: 'reports_shipments', sort: 537 },
    { key: 'freight_orders_sales_rep', name: 'Freight Orders - Sales Rep', parentKey: 'reports_shipments', sort: 538 },
    { key: 'shipment_reports', name: 'Shipment Reports', parentKey: 'reports_shipments', sort: 539 },

    { key: 'reports_supplier', name: 'Supplier', parentKey: 'reports', sort: 54 },
    { key: 'supplier_balance_report', name: 'Supplier Balance', parentKey: 'reports_supplier', sort: 541 },
    { key: 'supplier_invoice_report', name: 'Supplier Invoice', parentKey: 'reports_supplier', sort: 542 },

    { key: 'reports_warehouse', name: 'Warehouse Reports', parentKey: 'reports', sort: 55 },
    { key: 'warehouse_days_outstanding', name: 'Warehouse Days Outstanding', parentKey: 'reports_warehouse', sort: 551 },
    { key: 'supplier_warehouse_days_outstanding', name: 'Supplier Warehouse Days Outstanding', parentKey: 'reports_warehouse', sort: 552 },

    { key: 'warehouse', name: 'Warehouse', parentKey: null, sort: 60 },
    { key: 'warehouse_order', name: 'Warehouse Order', parentKey: 'warehouse', sort: 61 },
    { key: 'supplier_warehouse_order', name: 'Supplier Warehouse Order', parentKey: 'warehouse', sort: 62 },
    { key: 'batches', name: 'Batches', parentKey: 'warehouse', sort: 63 },
    { key: 'collection_and_delivery', name: 'Collection & Delivery', parentKey: 'warehouse', sort: 64 },

    { key: 'scanning_tracking_orders', name: 'Scanning & Tracking Orders', parentKey: null, sort: 70 },

    { key: 'imports', name: 'Imports', parentKey: null, sort: 80 },
    { key: 'imports_excel', name: 'Excel', parentKey: 'imports', sort: 81 },

    { key: 'user_management', name: 'User Management', parentKey: null, sort: 90 },
    { key: 'manage_customers', name: 'Manage Customers', parentKey: 'user_management', sort: 91 },
    { key: 'manage_suppliers', name: 'Manage Suppliers', parentKey: 'user_management', sort: 92 },
    { key: 'manage_staff', name: 'Manage Staff', parentKey: 'user_management', sort: 93 },
    { key: 'company_address', name: 'Company Address', parentKey: 'user_management', sort: 94 },

    { key: 'facilities_management', name: 'Facilities Management', parentKey: null, sort: 100 },
    { key: 'facilities_warehouse', name: 'Warehouse', parentKey: 'facilities_management', sort: 101 },
    { key: 'customs_clearing_agent', name: 'Customs Clearing Agent', parentKey: 'facilities_management', sort: 102 },
    { key: 'freight_forwarder', name: 'Freight Forwarder', parentKey: 'facilities_management', sort: 103 },
    { key: 'groupage_handler', name: 'Groupage Handler', parentKey: 'facilities_management', sort: 104 },
    { key: 'road_transport', name: 'Road Transport', parentKey: 'facilities_management', sort: 105 },
    { key: 'supplier_companies', name: 'Supplier Companies', parentKey: 'facilities_management', sort: 106 },

    { key: 'client_kpi_module', name: 'Client KPI Module', parentKey: null, sort: 110 },

    { key: 'user_control', name: 'User Control', parentKey: null, sort: 120 },
    { key: 'task_manager', name: 'Task Manager', parentKey: 'user_control', sort: 121 },
    { key: 'contact_us', name: 'Contact Us', parentKey: 'user_control', sort: 122 },
    { key: 'country_of_origin', name: 'Country Of Origin', parentKey: 'user_control', sort: 123 },
    { key: 'add_links', name: 'Add Links', parentKey: 'user_control', sort: 124 },
    { key: 'terms_and_conditions', name: 'Terms and Conditions', parentKey: 'user_control', sort: 125 },
    { key: 'privacy_policy', name: 'Privacy Policy', parentKey: 'user_control', sort: 126 },
];

async function ensureColumn(tableName, columnName, alterSql) {
    const rows = await query(
        `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
        [tableName, columnName]
    );
    if (rows.length === 0) {
        console.log(`[SCHEMA] Adding ${tableName}.${columnName}`);
        if (!DRY_RUN) {
            await query(alterSql);
        }
    }
}

async function ensureSchema() {
    await ensureColumn('tbl_menus', 'menu_key', `ALTER TABLE tbl_menus ADD COLUMN menu_key VARCHAR(100) NULL`);
    await ensureColumn('tbl_menus', 'parent_id', `ALTER TABLE tbl_menus ADD COLUMN parent_id INT NULL`);
    await ensureColumn('tbl_menus', 'sort_order', `ALTER TABLE tbl_menus ADD COLUMN sort_order INT NOT NULL DEFAULT 0`);
    await ensureColumn('tbl_menus', 'is_active', `ALTER TABLE tbl_menus ADD COLUMN is_active TINYINT(1) NOT NULL DEFAULT 1`);
    await ensureColumn('tbl_menu_routes', 'action_type', `ALTER TABLE tbl_menu_routes ADD COLUMN action_type ENUM('add','edit','view','delete') NULL`);

    console.log('[SCHEMA] Ensuring tbl_staff_menu_permissions exists');
    if (!DRY_RUN) {
        await query(`
            CREATE TABLE IF NOT EXISTS tbl_staff_menu_permissions (
                id INT AUTO_INCREMENT PRIMARY KEY,
                staff_id INT NOT NULL,
                menu_id INT NOT NULL,
                can_add TINYINT(1) NOT NULL DEFAULT 0,
                can_edit TINYINT(1) NOT NULL DEFAULT 0,
                can_view TINYINT(1) NOT NULL DEFAULT 0,
                can_delete TINYINT(1) NOT NULL DEFAULT 0,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                UNIQUE KEY uq_staff_menu (staff_id, menu_id),
                INDEX idx_staff_id (staff_id),
                INDEX idx_menu_id (menu_id)
            )
        `);
    }
}

async function seedMenus() {
    const existingMenus = await query(`SELECT * FROM tbl_menus`);
    const keyToId = new Map();

    // First pass: match existing menus by menu_key or exact case-insensitive menu_name
    for (const item of SIDEBAR_MENUS) {
        const match = existingMenus.find(
            (m) =>
                (m.menu_key && m.menu_key === item.key) ||
                (!m.menu_key && String(m.menu_name || '').trim().toLowerCase() === item.name.toLowerCase())
        );

        if (match) {
            keyToId.set(item.key, match.id);
            if (!DRY_RUN) {
                await query(
                    `UPDATE tbl_menus SET menu_key = COALESCE(menu_key, ?), sort_order = ? WHERE id = ?`,
                    [item.key, item.sort, match.id]
                );
            }
        } else {
            console.log(`[SEED] Creating menu: ${item.name} (${item.key})`);
            if (!DRY_RUN) {
                const res = await query(
                    `INSERT INTO tbl_menus (menu_name, menu_key, sort_order, is_active, created_at) VALUES (?, ?, ?, 1, NOW())`,
                    [item.name, item.key, item.sort]
                );
                keyToId.set(item.key, res.insertId);
            }
        }
    }

    // Second pass: link parent_id
    for (const item of SIDEBAR_MENUS) {
        if (!item.parentKey) continue;
        const id = keyToId.get(item.key);
        const parentId = keyToId.get(item.parentKey);
        if (id && parentId && !DRY_RUN) {
            await query(`UPDATE tbl_menus SET parent_id = ? WHERE id = ? AND parent_id IS NULL`, [parentId, id]);
        }
    }
}

async function tagRouteActions() {
    const routes = await query(`SELECT * FROM tbl_menu_routes`);
    let taggedCount = 0;
    for (const r of routes) {
        if (r.action_type) continue;
        const inferred = inferActionType(r.name, r.route_url);
        taggedCount++;
        if (DRY_RUN) {
            console.log(`[ROUTE] #${r.id} "${r.name}" (${r.route_url}) -> ${inferred}`);
        } else {
            await query(`UPDATE tbl_menu_routes SET action_type = ? WHERE id = ?`, [inferred, r.id]);
        }
    }
    console.log(`[ROUTE] Tagged ${taggedCount} routes with action_type`);
}

const ROUTE_URL_TO_CHILD_MENU_KEY = {
    '/admin/quotes': 'quotes',
    '/admin/invoices': 'invoices',
    '/admin/billing': 'invoices',
    '/admin/sageinvoice': 'sage_customer_invoices',
    '/admin/cashbook': 'cashbook',
    '/admin/supplier_invoice': 'supplier_invoice',
    '/admin/quote-report-item': 'quote_item_summary',
    '/admin/sales-by-customer-report': 'sales_by_customer',
    '/admin/sales-by-customer-summary-report': 'sales_by_customer_summary',
    '/admin/sales-by-item-report': 'sales_by_item',
    '/admin/sales-by-sales-rep-report': 'sales_by_sales_rep',
    '/admin/supplier-balance-report': 'supplier_balance_report',
    '/admin/supplier-invoice-report': 'supplier_invoice_report',
    '/admin/customer-quotes-report': 'customer_quotes_report',
    '/admin/customer-invoices-report': 'customer_invoices_report',
    '/admin/freight-report': 'freight_by_admin_reports',
    '/admin/freight-orders-report': 'freight_orders_reports',
    '/admin/shipments-report': 'shipment_reports',
    '/admin/customer-balance-report': 'customer_balance',
    '/admin/customer-unallocated-report': 'customer_unallocated',
    '/admin/sage-invoice-report': 'sage_invoice_report',
    '/admin/customesclearingagent': 'customs_clearing_agent',
    '/admin/freightforwarder': 'freight_forwarder',
    '/admin/groupagewarehouse': 'groupage_handler',
    '/admin/roadtransporter': 'road_transport',
};

async function backfillStaffPermissions() {
    const menus = await query(`SELECT id, menu_key FROM tbl_menus WHERE COALESCE(is_active, 1) = 1`);
    const keyToMenuId = new Map(menus.filter((m) => m.menu_key).map((m) => [m.menu_key, m.id]));

    const routes = await query(`SELECT * FROM tbl_menu_routes`);
    const routeMap = new Map();
    for (const r of routes) {
        const childKey = ROUTE_URL_TO_CHILD_MENU_KEY[String(r.route_url || '').trim().toLowerCase()];
        const targetMenuId = (childKey && keyToMenuId.get(childKey)) || r.menu_id;
        routeMap.set(String(r.id), {
            menu_id: targetMenuId,
            action: r.action_type || inferActionType(r.name, r.route_url),
        });
    }

    const users = await query(
        `SELECT id, full_name, staff_permissions FROM tbl_users WHERE is_deleted = 0 AND staff_permissions IS NOT NULL AND TRIM(staff_permissions) != ''`
    );
    console.log(`[BACKFILL] Found ${users.length} users with legacy staff_permissions`);

    for (const user of users) {
        const routeIds = user.staff_permissions
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean);

        const menuCrud = new Map();
        for (const rId of routeIds) {
            const mapped = routeMap.get(rId);
            if (!mapped || !mapped.menu_id) continue;
            if (!menuCrud.has(mapped.menu_id)) {
                menuCrud.set(mapped.menu_id, { can_add: 0, can_edit: 0, can_view: 0, can_delete: 0 });
            }
            const perms = menuCrud.get(mapped.menu_id);
            if (mapped.action === 'add') perms.can_add = 1;
            else if (mapped.action === 'edit') perms.can_edit = 1;
            else if (mapped.action === 'delete') perms.can_delete = 1;
            else perms.can_view = 1;
        }

        if (DRY_RUN) {
            console.log(`[BACKFILL] User #${user.id} (${user.full_name}): ${menuCrud.size} menus`);
            continue;
        }

        for (const [menuId, perms] of menuCrud.entries()) {
            await query(
                `INSERT INTO tbl_staff_menu_permissions (staff_id, menu_id, can_add, can_edit, can_view, can_delete)
                 VALUES (?, ?, ?, ?, ?, ?)
                 ON DUPLICATE KEY UPDATE
                   can_add = GREATEST(can_add, VALUES(can_add)),
                   can_edit = GREATEST(can_edit, VALUES(can_edit)),
                   can_view = GREATEST(can_view, VALUES(can_view)),
                   can_delete = GREATEST(can_delete, VALUES(can_delete))`,
                [user.id, menuId, perms.can_add, perms.can_edit, perms.can_view, perms.can_delete]
            );
        }
    }
}

async function run() {
    try {
        console.log(DRY_RUN ? '=== DRY RUN MODE ===' : '=== APPLYING MIGRATION ===');
        await ensureSchema();
        await seedMenus();
        await tagRouteActions();
        await backfillStaffPermissions();
        console.log('Migration completed successfully.');
        process.exit(0);
    } catch (err) {
        console.error('Migration failed:', err);
        process.exit(1);
    }
}

run();
