-- Menu-wise staff permissions migration (non-breaking)
-- Preserves tbl_users.staff_permissions, tbl_menus, and tbl_menu_routes for live compatibility.

-- 1. Extend tbl_menus with hierarchy and stable key (run only if columns do not exist)
-- ALTER TABLE tbl_menus ADD COLUMN menu_key VARCHAR(100) NULL;
-- ALTER TABLE tbl_menus ADD COLUMN parent_id INT NULL;
-- ALTER TABLE tbl_menus ADD COLUMN sort_order INT NOT NULL DEFAULT 0;
-- ALTER TABLE tbl_menus ADD COLUMN is_active TINYINT(1) NOT NULL DEFAULT 1;

-- 2. Extend tbl_menu_routes with CRUD action mapping
-- ALTER TABLE tbl_menu_routes ADD COLUMN action_type ENUM('add','edit','view','delete') NULL;

-- 3. New table for menu-wise CRUD permissions per staff member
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
);
