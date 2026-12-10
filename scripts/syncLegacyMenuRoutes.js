/**
 * Idempotent script to organize menus into proper sub-menus (like Accounts -> Quotes/Invoices/Cashbook,
 * Reports -> Customer/Sales/Shipments/Supplier/Warehouse Reports, Facilities -> Agents/Forwarders/etc.)
 * and add granular Add / Edit / View / Delete routes into tbl_menu_routes.
 *
 * Existing tbl_menu_routes.id values and tbl_users.staff_permissions are preserved untouched.
 *
 * Usage:
 *   node scripts/syncLegacyMenuRoutes.js --dry-run
 *   node scripts/syncLegacyMenuRoutes.js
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

// Target sub-menus to ensure exist in tbl_menus
const SUB_MENUS = [
    // Accounts sub-menus
    'Quotes',
    'Invoices',
    'Invoice recon',
    'Sage Customer Invoices',
    'Cashbook',
    'Supplier Invoice',

    // Reports sub-menus
    'Customer Reports',
    'Sales Reports',
    'Shipments Reports',
    'Supplier Reports',
    'Warehouse Reports',

    // Facilities Management sub-menus
    'Warehouse (Facilities)',
    'Customs Clearing Agent',
    'Freight Forwarder',
    'Groupage Handler',
    'Road Transport',
    'Supplier Companies',

    // Other top-level / missing menus
    'Scanning & Tracking Orders',
    'Client KPI Module',
    'Task Manager',
    'Contact Us',
];

// Map route_url (lowercase) -> target menu_name in tbl_menus
const ROUTE_URL_TO_MENU_NAME = {
    // Quotes
    '/admin/quotes': 'Quotes',
    '/admin/add-quote': 'Quotes',
    '/admin/edit-quote': 'Quotes',
    '/admin/delete-quote': 'Quotes',

    // Invoices
    '/admin/billing': 'Invoices',
    '/admin/invoices': 'Invoices',
    '/admin/add-invoice': 'Invoices',
    '/admin/edit-invoice': 'Invoices',
    '/admin/delete-invoice': 'Invoices',

    // Invoice recon
    '/admin/invoice-recon': 'Invoice recon',
    '/admin/add-invoice-recon': 'Invoice recon',
    '/admin/edit-invoice-recon': 'Invoice recon',
    '/admin/delete-invoice-recon': 'Invoice recon',

    // Sage Customer Invoices
    '/admin/sageinvoice': 'Sage Customer Invoices',
    '/admin/add-sageinvoice': 'Sage Customer Invoices',
    '/admin/edit-sageinvoice': 'Sage Customer Invoices',
    '/admin/delete-sageinvoice': 'Sage Customer Invoices',

    // Cashbook
    '/admin/cashbook': 'Cashbook',
    '/admin/add-cashbook': 'Cashbook',
    '/admin/edit-cashbook': 'Cashbook',
    '/admin/delete-cashbook': 'Cashbook',

    // Supplier Invoice
    '/admin/supplier_invoice': 'Supplier Invoice',
    '/admin/add-supplier-invoice': 'Supplier Invoice',
    '/admin/edit-supplier-invoice': 'Supplier Invoice',
    '/admin/delete-supplier-invoice': 'Supplier Invoice',

    // Customer Reports
    '/admin/customer-balance-report': 'Customer Reports',
    '/admin/customer-statement-report': 'Customer Reports',
    '/admin/customer-invoices-report': 'Customer Reports',
    '/admin/customer-quotes-report': 'Customer Reports',
    '/admin/quotes-by-customer-report': 'Customer Reports',
    '/admin/quotes-by-rep-report': 'Customer Reports',
    '/admin/customer-unallocated-report': 'Customer Reports',
    '/admin/sage-invoice-report': 'Customer Reports',

    // Sales Reports
    '/admin/quote-report-item': 'Sales Reports',
    '/admin/sales-by-customer-report': 'Sales Reports',
    '/admin/sales-by-customer-summary-report': 'Sales Reports',
    '/admin/sales-by-item-report': 'Sales Reports',
    '/admin/sales-by-sales-rep-report': 'Sales Reports',

    // Shipments Reports
    '/admin/freight-report': 'Shipments Reports',
    '/admin/freight-by-admin-customer-report': 'Shipments Reports',
    '/admin/freight-by-admin-item-report': 'Shipments Reports',
    '/admin/freight-by-admin-sales-rep-report': 'Shipments Reports',
    '/admin/freight-orders-report': 'Shipments Reports',
    '/admin/freight-orders-customer-report': 'Shipments Reports',
    '/admin/freight-orders-item-report': 'Shipments Reports',
    '/admin/freight-orders-sales-rep-report': 'Shipments Reports',
    '/admin/shipments-report': 'Shipments Reports',

    // Supplier Reports
    '/admin/supplier-balance-report': 'Supplier Reports',
    '/admin/supplier-invoice-report': 'Supplier Reports',

    // Warehouse Reports
    '/admin/warehouse-days-outstanding-report': 'Warehouse Reports',
    '/admin/supplier-warehouse-days-outstanding-report': 'Warehouse Reports',

    // Facilities Management
    '/admin/facilities-warehouse': 'Warehouse (Facilities)',
    '/admin/customesclearingagent': 'Customs Clearing Agent',
    '/admin/freightforwarder': 'Freight Forwarder',
    '/admin/groupagewarehouse': 'Groupage Handler',
    '/admin/roadtransporter': 'Road Transport',
    '/admin/supplier-companies': 'Supplier Companies',
};

// New granular routes to ensure exist
const ROUTES_TO_ADD = [
    // Accounts (menu_id = 28) - extra real page actions
    { menu_id: 28, name: 'View Quote', route_url: '/Admin/view-quote' },
    { menu_id: 28, name: 'Print Quote', route_url: '/Admin/print-quote' },
    { menu_id: 28, name: 'Quote Track Status', route_url: '/Admin/quote-track-status' },
    { menu_id: 28, name: 'Copy Quote', route_url: '/Admin/copy-quote' },
    { menu_id: 28, name: 'Create Invoice from Quote', route_url: '/Admin/quote-create-invoice' },
    { menu_id: 28, name: 'Quote Item', route_url: '/Admin/quote-item' },

    { menu_id: 28, name: 'Upload Sage Invoice', route_url: '/Admin/upload-sageinvoice' },

    { menu_id: 28, name: 'Split Cashbook', route_url: '/Admin/split-cashbook' },
    { menu_id: 28, name: 'Copy Cashbook', route_url: '/Admin/copy-cashbook' },
    { menu_id: 28, name: 'Cashbook Receipt Report', route_url: '/Admin/cashbook-receipt-report' },

    { menu_id: 28, name: 'View Supplier Invoice', route_url: '/Admin/view-supplier-invoice' },
    { menu_id: 28, name: 'Print Supplier Invoice', route_url: '/Admin/print-supplier-invoice' },
    { menu_id: 28, name: 'Copy Supplier Invoice', route_url: '/Admin/copy-supplier-invoice' },
    { menu_id: 28, name: 'Supplier Invoice Adjust', route_url: '/Admin/supplier-invoice-adjust' },

    // Warehouse Order (menu_id = 13) - extra real actions
    { menu_id: 13, name: 'Assign Warehouse Order', route_url: '/assign-warehouse-order' },
    { menu_id: 13, name: 'Print Warehouse Order PDF', route_url: '/print-warehouse-order' },

    // Manage Staff (menu_id = 17)
    { menu_id: 17, name: 'Staff Leave Request', route_url: '/Admin/staff-leave-request' },

    // Company Address (menu_id = 27)
    { menu_id: 27, name: 'Edit Company Address', route_url: '/Admin/edit-company-address' },

    // Invoices extra actions (View, Print, Copy, Create Supplier Adjust)
    { menu_name: 'Invoices', name: 'View Invoice', route_url: '/Admin/view-invoice' },
    { menu_name: 'Invoices', name: 'Print Invoice', route_url: '/Admin/print-invoice' },
    { menu_name: 'Invoices', name: 'Copy Invoice', route_url: '/Admin/copy-invoice' },
    { menu_name: 'Invoices', name: 'Create Supplier Adjust', route_url: '/Admin/create-supplier-adjust' },

    // Custom by Admin (menu_id = 4)
    { menu_id: 4, name: 'Add Custom by Admin', route_url: '/Admin/add-custom' },
    { menu_id: 4, name: 'Delete Custom by Admin', route_url: '/delete-clearing' },

    // Batches (menu_id = 12)
    { menu_id: 12, name: 'Add Batch', route_url: '/createBatch' },
    { menu_id: 12, name: 'Edit Batch', route_url: '/updateBatch' },

    // Warehouse Order (menu_id = 13)
    { menu_id: 13, name: 'Add Warehouse Order', route_url: '/add-warehouse-order' },
    { menu_id: 13, name: 'Delete Warehouse Order', route_url: '/delete-warehouse-order' },

    // Supplier Warehouse Order (menu_id = 34)
    { menu_id: 34, name: 'Add Supplier Warehouse Order', route_url: '/add-supplier-warehouse' },
    { menu_id: 34, name: 'Edit Supplier Warehouse Order', route_url: '/edit-supplier-warehouse' },
    { menu_id: 34, name: 'Delete Supplier Warehouse Order', route_url: '/delete-supplier-warehouse' },

    // Collection & Delivery (menu_id = 32)
    { menu_id: 32, name: 'Add Collection & Delivery', route_url: '/add-collection-delivery' },
    { menu_id: 32, name: 'Edit Collection & Delivery', route_url: '/edit-collection-delivery' },
    { menu_id: 32, name: 'Delete Collection & Delivery', route_url: '/delete-collection-delivery' },

    // Manage Customers (menu_id = 16)
    { menu_id: 16, name: 'Add Customer', route_url: '/add-customer' },
    { menu_id: 16, name: 'Edit Customer', route_url: '/edit-customer' },
    { menu_id: 16, name: 'Delete Customer', route_url: '/delete-customer' },

    // Manage Supplier (menu_id = 19)
    { menu_id: 19, name: 'Add Supplier', route_url: '/add-supplier' },
    { menu_id: 19, name: 'Edit Supplier', route_url: '/edit-supplier' },
    { menu_id: 19, name: 'Delete Supplier', route_url: '/delete-supplier' },

    // Facilities sub-menus (add/edit/delete for each)
    { menu_name: 'Warehouse (Facilities)', name: 'Add Warehouse', route_url: '/Admin/add-facilities-warehouse' },
    { menu_name: 'Warehouse (Facilities)', name: 'Edit Warehouse', route_url: '/Admin/edit-facilities-warehouse' },
    { menu_name: 'Warehouse (Facilities)', name: 'Delete Warehouse', route_url: '/Admin/delete-facilities-warehouse' },

    { menu_name: 'Customs Clearing Agent', name: 'Add Customs Clearing Agent', route_url: '/Admin/add-customs-clearing-agent' },
    { menu_name: 'Customs Clearing Agent', name: 'Edit Customs Clearing Agent', route_url: '/Admin/edit-customs-clearing-agent' },
    { menu_name: 'Customs Clearing Agent', name: 'Delete Customs Clearing Agent', route_url: '/Admin/delete-customs-clearing-agent' },

    { menu_name: 'Freight Forwarder', name: 'Add Freight Forwarder', route_url: '/Admin/add-freight-forwarder' },
    { menu_name: 'Freight Forwarder', name: 'Edit Freight Forwarder', route_url: '/Admin/edit-freight-forwarder' },
    { menu_name: 'Freight Forwarder', name: 'Delete Freight Forwarder', route_url: '/Admin/delete-freight-forwarder' },

    { menu_name: 'Groupage Handler', name: 'Add Groupage Handler', route_url: '/Admin/add-groupage-handler' },
    { menu_name: 'Groupage Handler', name: 'Edit Groupage Handler', route_url: '/Admin/edit-groupage-handler' },
    { menu_name: 'Groupage Handler', name: 'Delete Groupage Handler', route_url: '/Admin/delete-groupage-handler' },

    { menu_name: 'Road Transport', name: 'Add Road Transport', route_url: '/Admin/add-road-transport' },
    { menu_name: 'Road Transport', name: 'Edit Road Transport', route_url: '/Admin/edit-road-transport' },
    { menu_name: 'Road Transport', name: 'Delete Road Transport', route_url: '/Admin/delete-road-transport' },

    { menu_name: 'Supplier Companies', name: 'Add Supplier Company', route_url: '/Admin/add-supplier-company' },
    { menu_name: 'Supplier Companies', name: 'Edit Supplier Company', route_url: '/Admin/edit-supplier-company' },
    { menu_name: 'Supplier Companies', name: 'Delete Supplier Company', route_url: '/Admin/delete-supplier-company' },
];

async function run() {
    try {
        console.log(DRY_RUN ? '=== DRY RUN ===' : '=== ORGANIZING SUB-MENUS & ROUTES ===');

        // 1. Ensure all sub-menus exist
        const menus = await query(`SELECT * FROM tbl_menus`);
        const menuIdByName = new Map(menus.map((m) => [String(m.menu_name).trim().toLowerCase(), m.id]));

        for (const name of SUB_MENUS) {
            const key = name.toLowerCase();
            if (!menuIdByName.has(key)) {
                console.log(`[MENU+] Creating "${name}"`);
                if (!DRY_RUN) {
                    const res = await query(`INSERT INTO tbl_menus (menu_name, created_at) VALUES (?, NOW())`, [name]);
                    menuIdByName.set(key, res.insertId);
                }
            }
        }

        // 2. Re-assign existing routes in tbl_menu_routes to their specific sub-menu (preserving route IDs!)
        const existingRoutes = await query(`SELECT * FROM tbl_menu_routes`);
        let movedCount = 0;
        for (const r of existingRoutes) {
            const targetMenuName = ROUTE_URL_TO_MENU_NAME[String(r.route_url || '').trim().toLowerCase()];
            if (!targetMenuName) continue;
            const targetMenuId = menuIdByName.get(targetMenuName.toLowerCase());
            if (!targetMenuId || Number(r.menu_id) === Number(targetMenuId)) continue;

            movedCount++;
            console.log(`[MOVE] route #${r.id} "${r.name}" (${r.route_url}): menu_id ${r.menu_id} -> ${targetMenuId} (${targetMenuName})`);
            if (!DRY_RUN) {
                await query(`UPDATE tbl_menu_routes SET menu_id = ? WHERE id = ?`, [targetMenuId, r.id]);
                r.menu_id = targetMenuId;
            }
        }

        // 3. Insert any missing granular routes
        const existingKeys = new Set(
            existingRoutes.map((r) => `${r.menu_id}::${String(r.name || '').trim().toLowerCase()}`)
        );
        let addedCount = 0;
        for (const r of ROUTES_TO_ADD) {
            const menuId = r.menu_id || menuIdByName.get(String(r.menu_name).toLowerCase());
            if (!menuId) continue;

            const lookupKey = `${menuId}::${r.name.trim().toLowerCase()}`;
            if (existingKeys.has(lookupKey)) continue;

            addedCount++;
            console.log(`[ROUTE+] menu_id=${menuId} | "${r.name}" (${r.route_url})`);
            if (!DRY_RUN) {
                await query(
                    `INSERT INTO tbl_menu_routes (menu_id, route_url, name, created) VALUES (?, ?, ?, NOW())`,
                    [menuId, r.route_url, r.name]
                );
            }
            existingKeys.add(lookupKey);
        }

        // 4. Clean up generic parent menus (28=Accounts, 30=Reports, 31=Facilities Management) if they now have 0 routes
        const emptyMenus = await query(`
            SELECT m.id, m.menu_name
            FROM tbl_menus m
            LEFT JOIN tbl_menu_routes r ON r.menu_id = m.id
            WHERE m.id IN (28, 30, 31)
            GROUP BY m.id
            HAVING COUNT(r.id) = 0
        `);
        if (emptyMenus.length > 0) {
            console.log(`[CLEANUP] Removing now-empty parent menus: ${emptyMenus.map((m) => `${m.id}:${m.menu_name}`).join(', ')}`);
            if (!DRY_RUN) {
                const ids = emptyMenus.map((m) => m.id);
                await query(`DELETE FROM tbl_menus WHERE id IN (${ids.map(() => '?').join(',')})`, ids);
            }
        }

        console.log(`Done. Moved: ${movedCount}, Added: ${addedCount}.`);
        process.exit(0);
    } catch (err) {
        console.error('Sync failed:', err);
        process.exit(1);
    }
}

run();
