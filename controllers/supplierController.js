const con = require('../config/database');
const fs = require('fs');
const path = require('path');
const { validationResult, Result } = require('express-validator');
const bcrypt = require('bcryptjs');
async function hashPassword(password) {
    return await bcrypt.hash(password, 10);
}

const AddSupplier = (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
        return res.status(400).json({
            success: false,
            errors: errors.array()
        });
    }

    try {
        const {
            supplier_company_id,
            supplier_name,
            supplier_email,
            password,
            country,
            country_code,
            phone_no,
            user_type = 1,
            company_name,
            address,
            country_based,
            service_type,
        } = req.body;

        const selectQuery = `
            SELECT id FROM tbl_suppliers 
            WHERE email = ? AND is_deleted = 0
        `;

        con.query(selectQuery, [supplier_email], async (err, data) => {
            if (err) {
                return res.status(500).json({ success: false, message: err.message });
            }

            if (data.length > 0) {
                return res.status(400).json({
                    success: false,
                    message: "Email already exists!"
                });
            }

            let resolvedCompanyId = null;
            let resolvedCompanyName = company_name ?? null;
            let resolvedAddress = address ?? null;
            let resolvedCountryBased = country_based ?? null;
            let resolvedServiceType = service_type ?? null;

            if (supplier_company_id !== undefined && supplier_company_id !== null && supplier_company_id !== "") {
                const parsedCompanyId = Number(supplier_company_id);
                if (!Number.isInteger(parsedCompanyId) || parsedCompanyId <= 0) {
                    return res.status(400).json({
                        success: false,
                        message: "Invalid supplier_company_id"
                    });
                }

                const companyRows = await new Promise((resolve, reject) => {
                    con.query(
                        `SELECT id, company_name, address, country_based, service_type FROM tbl_supplier_company WHERE id = ? AND is_deleted = 0 LIMIT 1`,
                        [parsedCompanyId],
                        (cErr, rows) => (cErr ? reject(cErr) : resolve(rows))
                    );
                });

                if (!companyRows.length) {
                    return res.status(404).json({
                        success: false,
                        message: "Supplier company not found"
                    });
                }

                resolvedCompanyId = companyRows[0].id;
                resolvedCompanyName = resolvedCompanyName || companyRows[0].company_name;
                resolvedAddress = resolvedAddress || companyRows[0].address;
                resolvedCountryBased = resolvedCountryBased || companyRows[0].country_based;
                resolvedServiceType = resolvedServiceType || companyRows[0].service_type;
            }

            // Hash password
            const encryptedPassword = await hashPassword(password);

            const insertQuery = `
                INSERT INTO tbl_suppliers 
                (supplier_company_id, name, email, password, country, country_code, phone_no, user_type, company_name, address, country_based, service_type)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `;

            con.query(
                insertQuery,
                [
                    resolvedCompanyId,
                    supplier_name,
                    supplier_email,
                    encryptedPassword,
                    country,
                    country_code,
                    phone_no,
                    user_type,
                    resolvedCompanyName,
                    resolvedAddress,
                    resolvedCountryBased,
                    resolvedServiceType
                ],
                (err, result) => {
                    if (err) {
                        return res.status(500).json({ success: false, message: err.message });
                    }

                    return res.status(200).json({
                        success: true,
                        message: "Supplier added successfully",
                        supplier_id: result.insertId,
                        supplier_company_id: resolvedCompanyId,
                        company_name: resolvedCompanyName,
                        user_type: user_type
                    });
                }
            );
        });

    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

const LoginSupplier = (req, res) => {
    const { email, password } = req.body;

    const query = `
        SELECT
            s.*,
            sc.company_name AS linked_company_name,
            sc.status AS company_status,
            sc.is_deleted AS company_is_deleted
        FROM tbl_suppliers s
        LEFT JOIN tbl_supplier_company sc ON sc.id = s.supplier_company_id
        WHERE s.email = ? AND s.is_deleted = 0
    `;

    con.query(query, [email], (err, rows) => {
        if (err) {
            return res.status(500).json({ success: false, message: err.message });
        }

        if (rows.length === 0) {
            return res.status(400).json({
                success: false,
                message: "Invalid email"
            });
        }

        const supplier = rows[0];

        if (supplier.supplier_company_id && (supplier.company_is_deleted === 1 || supplier.company_status === 0)) {
            return res.status(403).json({
                success: false,
                message: "Associated supplier company is inactive or deleted"
            });
        }

        // Password Check
        const isMatch = bcrypt.compareSync(password, supplier.password);
        if (!isMatch) {
            return res.status(400).json({
                success: false,
                message: "Invalid password"
            });
        }

        // Determine login type
        let loginType = "";
        if (supplier.user_type == 1) {
            loginType = "Supplier Login successfully";
        } else if (supplier.user_type == 2) {
            loginType = "Warehouse Login successfully";
        }

        res.status(200).json({
            success: true,
            message: loginType,
            data: {
                id: supplier.id,
                supplier_company_id: supplier.supplier_company_id || null,
                company_name: supplier.linked_company_name || supplier.company_name || null,
                name: supplier.name,
                email: supplier.email,
                user_type: supplier.user_type
            }
        });
    });
};

const SupplierList = async (req, res) => {
    try {
        const selectQuery = `
            SELECT 
                tbl_suppliers.id, 
                tbl_suppliers.supplier_company_id,
                COALESCE(NULLIF(sc.company_name, ''), tbl_suppliers.company_name) AS company_name,
                tbl_suppliers.name, 
                tbl_suppliers.email, 
                tbl_suppliers.country, 
                tbl_suppliers.country_code, 
                tbl_suppliers.phone_no, 
                c.name AS country_name
            FROM tbl_suppliers
            LEFT JOIN tbl_supplier_company sc ON sc.id = tbl_suppliers.supplier_company_id AND sc.is_deleted = 0
            LEFT JOIN countries c ON c.id = tbl_suppliers.country
            WHERE tbl_suppliers.is_deleted = ?
            ORDER BY tbl_suppliers.created_at DESC
        `;

        // Wrap in a promise
        const data = await new Promise((resolve, reject) => {
            con.query(selectQuery, [0], (err, results) => {
                if (err) return reject(err);
                resolve(results);
            });
        });

        if (data.length > 0) {
            res.status(200).send({
                success: true,
                data: data
            });
        } else {
            res.status(400).send({
                success: false,
                message: "No list Available"
            });
        }

    } catch (error) {
        res.status(500).send({
            success: false,
            message: error.message
        });
    }
};

const getSupplierList = async (req, res) => {
    try {
        const selectQuery = `
            SELECT 
                tbl_suppliers.id, 
                tbl_suppliers.supplier_company_id,
                COALESCE(NULLIF(sc.company_name, ''), tbl_suppliers.company_name) AS company_name,
                tbl_suppliers.name, 
                tbl_suppliers.email, 
                tbl_suppliers.country, 
                tbl_suppliers.country_code, 
                tbl_suppliers.phone_no, 
                c.name AS country_name
            FROM tbl_suppliers
            LEFT JOIN tbl_supplier_company sc ON sc.id = tbl_suppliers.supplier_company_id AND sc.is_deleted = 0
            LEFT JOIN countries c ON c.id = tbl_suppliers.country
            WHERE tbl_suppliers.is_deleted = ? and user_type = 1
            ORDER BY tbl_suppliers.created_at DESC
        `;

        // Wrap in a promise
        const data = await new Promise((resolve, reject) => {
            con.query(selectQuery, [0], (err, results) => {
                if (err) return reject(err);
                resolve(results);
            });
        });

        if (data.length > 0) {
            res.status(200).send({
                success: true,
                data: data
            });
        } else {
            res.status(400).send({
                success: false,
                message: "No list Available"
            });
        }

    } catch (error) {
        res.status(500).send({
            success: false,
            message: error.message
        });
    }
};

const getWarehouseSupplierList = async (req, res) => {
    try {
        const selectQuery = `
            SELECT 
                tbl_suppliers.id, 
                tbl_suppliers.supplier_company_id,
                COALESCE(NULLIF(sc.company_name, ''), tbl_suppliers.company_name) AS company_name,
                tbl_suppliers.name, 
                tbl_suppliers.email, 
                tbl_suppliers.country, 
                tbl_suppliers.country_code, 
                tbl_suppliers.phone_no, 
                c.name AS country_name
            FROM tbl_suppliers
            LEFT JOIN tbl_supplier_company sc ON sc.id = tbl_suppliers.supplier_company_id AND sc.is_deleted = 0
            LEFT JOIN countries c ON c.id = tbl_suppliers.country
            WHERE tbl_suppliers.is_deleted = ? and user_type = 2
            ORDER BY tbl_suppliers.created_at DESC
        `;

        // Wrap in a promise
        const data = await new Promise((resolve, reject) => {
            con.query(selectQuery, [0], (err, results) => {
                if (err) return reject(err);
                resolve(results);
            });
        });

        if (data.length > 0) {
            res.status(200).send({
                success: true,
                data: data
            });
        } else {
            res.status(400).send({
                success: false,
                message: "No list Available"
            });
        }

    } catch (error) {
        res.status(500).send({
            success: false,
            message: error.message
        });
    }
};

const NewSupplierList = async (req, res) => {
    try {
        const { search, supplier_company_id, page = 1, limit = 10 } = req.body;

        let condition = `WHERE tbl_suppliers.is_deleted = ?`;
        let params = [0];

        if (supplier_company_id) {
            condition += ` AND tbl_suppliers.supplier_company_id = ?`;
            params.push(Number(supplier_company_id));
        }

        // Add global search condition across multiple fields
        if (search) {
            condition += ` AND (
                tbl_suppliers.name LIKE ?
                OR tbl_suppliers.email LIKE ?
                OR tbl_suppliers.country LIKE ? 
                OR tbl_suppliers.phone_no LIKE ?
                OR tbl_suppliers.company_name LIKE ?
                OR sc.company_name LIKE ?
                OR c.name LIKE ?
            )`;
            const searchParam = `%${search}%`;
            params.push(searchParam, searchParam, searchParam, searchParam, searchParam, searchParam, searchParam);
        }

        // Build base query for joins and conditions
        const baseQuery = `
            FROM tbl_suppliers
            LEFT JOIN tbl_supplier_company sc ON sc.id = tbl_suppliers.supplier_company_id AND sc.is_deleted = 0
            LEFT JOIN countries c ON c.id = tbl_suppliers.country
            ${condition}
        `;

        // Query for total count
        const countQuery = `SELECT COUNT(*) as total ${baseQuery}`;
        const totalResult = await new Promise((resolve, reject) => {
            con.query(countQuery, params, (err, rows) => {
                if (err) return reject(err);
                resolve(rows);
            });
        });
        const total = totalResult[0].total;

        // Calculate offset for pagination
        const offset = (page - 1) * limit;

        const selectQuery = `
            SELECT 
                tbl_suppliers.id, 
                tbl_suppliers.supplier_company_id,
                tbl_suppliers.name, 
                tbl_suppliers.email, 
                tbl_suppliers.country, 
                tbl_suppliers.country_code, 
                tbl_suppliers.phone_no,
                tbl_suppliers.user_type,
                COALESCE(NULLIF(sc.company_name, ''), tbl_suppliers.company_name) AS company_name,
                tbl_suppliers.address,
                tbl_suppliers.country_based,
                tbl_suppliers.service_type,
                c.name AS country_name
            ${baseQuery}
            ORDER BY tbl_suppliers.created_at DESC
            LIMIT ? OFFSET ?
        `;

        // Add limit and offset to params
        const dataParams = [...params, limit, offset];

        // Wrap in a promise
        const data = await new Promise((resolve, reject) => {
            con.query(selectQuery, dataParams, (err, results) => {
                if (err) return reject(err);
                resolve(results);
            });
        });

        // Always return success with data (empty array if no records), total, page, limit
        res.status(200).send({
            success: true,
            data: data,
            total: total,
            page: parseInt(page),
            limit: parseInt(limit)
        });

    } catch (error) {
        res.status(500).send({
            success: false,
            message: error.message
        });
    }
};

const queryAsync = (sql, params = []) => {
    return new Promise((resolve, reject) => {
        con.query(sql, params, (err, result) => {
            if (err) {
                return reject(err);
            }
            resolve(result);
        });
    });
};

const UpdateSupplier = async (req, res) => {
    try {
        const {
            supplier_id,
            supplier_company_id,
            supplier_email,
            supplier_name,
            country,
            country_code,
            phone_no,
            password,
            company_name,
            address,
            country_based,
            service_type,
            user_type
        } = req.body;

        // Required field validation
        if (!supplier_id || !supplier_email || !supplier_name) {
            return res.status(400).json({
                success: false,
                message: "supplier_id, supplier_email, and supplier_name are required"
            });
        }

        // Supplier ID validation
        if (
            !Number.isInteger(Number(supplier_id)) ||
            Number(supplier_id) <= 0
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid supplier_id"
            });
        }

        // Check supplier exists
        const supplier = await queryAsync(
            `SELECT id, supplier_company_id FROM tbl_suppliers
             WHERE id = ? AND is_deleted = 0`,
            [supplier_id]
        );

        if (supplier.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Supplier not found"
            });
        }

        // Check duplicate email
        const existingEmail = await queryAsync(
            `SELECT id FROM tbl_suppliers
             WHERE email = ?
             AND id <> ?
             AND is_deleted = 0`,
            [supplier_email, supplier_id]
        );

        if (existingEmail.length > 0) {
            return res.status(400).json({
                success: false,
                message: "Email already exists!"
            });
        }

        let resolvedCompanyId = supplier[0].supplier_company_id || null;
        let resolvedCompanyName = company_name ?? null;
        let resolvedAddress = address ?? null;
        let resolvedCountryBased = country_based ?? null;
        let resolvedServiceType = service_type ?? null;

        if (supplier_company_id !== undefined && supplier_company_id !== null && supplier_company_id !== "") {
            const parsedCompanyId = Number(supplier_company_id);
            if (!Number.isInteger(parsedCompanyId) || parsedCompanyId <= 0) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid supplier_company_id"
                });
            }

            const companyRows = await queryAsync(
                `SELECT id, company_name, address, country_based, service_type FROM tbl_supplier_company WHERE id = ? AND is_deleted = 0 LIMIT 1`,
                [parsedCompanyId]
            );
            if (!companyRows.length) {
                return res.status(404).json({
                    success: false,
                    message: "Supplier company not found"
                });
            }

            resolvedCompanyId = companyRows[0].id;
            resolvedCompanyName = resolvedCompanyName || companyRows[0].company_name;
            resolvedAddress = resolvedAddress || companyRows[0].address;
            resolvedCountryBased = resolvedCountryBased || companyRows[0].country_based;
            resolvedServiceType = resolvedServiceType || companyRows[0].service_type;
        }

        // Build update query
        let updateQuery = `
            UPDATE tbl_suppliers SET
                supplier_company_id = ?,
                name = ?,
                email = ?,
                country = ?,
                country_code = ?,
                phone_no = ?,
                company_name = ?,
                address = ?,
                country_based = ?,
                service_type = ?
        `;

        let params = [
            resolvedCompanyId,
            supplier_name,
            supplier_email,
            country ?? null,
            country_code ?? null,
            phone_no ?? null,
            resolvedCompanyName,
            resolvedAddress,
            resolvedCountryBased,
            resolvedServiceType
        ];

        // Update user_type if provided
        if (user_type !== undefined) {
            updateQuery += `, user_type = ?`;
            params.push(user_type);
        }

        // Update profile image if uploaded
        if (req.file) {
            updateQuery += `, profile = ?`;
            params.push(req.file.filename);
        }

        // Update password if provided
        if (password && password.trim() !== "") {
            const hashedPassword = await bcrypt.hash(password, 10);

            updateQuery += `, password = ?`;
            params.push(hashedPassword);
        }

        // Add WHERE condition
        updateQuery += ` WHERE id = ? AND is_deleted = 0`;
        params.push(supplier_id);

        // Execute update query
        const updateData = await queryAsync(
            updateQuery,
            params
        );

        // Success response
        return res.status(200).json({
            success: true,
            message: "Supplier details updated successfully",
            data: {
                supplier_id: supplier_id,
                supplier_company_id: resolvedCompanyId,
                company_name: resolvedCompanyName,
                profile: req.file ? req.file.filename : undefined
            }
        });

    } catch (error) {
        console.error("UpdateSupplier Error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to update supplier",
            error: error.message
        });
    }
};

const GetSupplierByid = async (req, res) => {
    try {
        const { supplier_id } = req.body;
        if (!supplier_id) {
            res.status(400).send({
                success: false,
                message: "Please provide supplier id"
            })
        }
        else {
            const selectQuery = `
                SELECT
                    s.*,
                    COALESCE(NULLIF(sc.company_name, ''), s.company_name) AS company_name,
                    sc.email AS company_email,
                    sc.address AS company_address,
                    sc.service_type AS company_service_type,
                    sc.country_based AS company_country_based
                FROM tbl_suppliers s
                LEFT JOIN tbl_supplier_company sc ON sc.id = s.supplier_company_id AND sc.is_deleted = 0
                WHERE s.id = ?
            `;
            await con.query(selectQuery, [supplier_id], (err, data) => {
                if (err) throw err;
                if (data.length > 0) {
                    res.status(200).send({
                        success: true,
                        data: data[0]
                    })
                }
                else {
                    res.status(400).send({
                        success: false,
                        message: "Data not found"
                    })
                }
            })
        }
    }
    catch (error) {
        res.status(500).send({
            success: false,
            message: error.message
        })
    }
}

const DeleteSupplier = async (req, res) => {
    try {
        const { supplier_id } = req.body;
        if (!supplier_id) {
            res.status(400).send({
                success: false,
                message: "Please provide supplier id"
            })
        }
        else {
            const selectQuery = `select is_deleted from tbl_suppliers where id=?`;
            await con.query(selectQuery, [supplier_id], (err, data) => {
                if (err) throw err;
                if (data.length > 0) {
                    if (data[0].is_deleted == 1) {
                        res.status(400).send({
                            success: false,
                            message: "Supplier is already deleted"
                        })
                    }
                    else {
                        const updateQuery = `update tbl_suppliers set is_deleted=? where id=?`;
                        con.query(updateQuery, [1, supplier_id], (err, result) => {
                            if (err) throw err;
                            if (result.affectedRows > 0) {
                                res.status(200).send({
                                    success: true,
                                    message: "Supplier deleted successfully"
                                })
                            }
                            else {
                                res.status(400).send({
                                    success: false,
                                    message: "Failed to delete supplier"
                                })
                            }
                        })
                    }
                }
                else {
                    res.status(400).send({
                        success: false,
                        message: "Data not found"
                    })
                }
            })
        }
    }
    catch (error) {
        res.status(500).send({
            success: false,
            message: error.message
        })
    }
}

const assignFreightToSupplier = async (req, res) => {
    try {
        const { freight_id, supplier_id } = req.body;

        if (!freight_id || !supplier_id) {
            return res.status(400).send({
                success: false,
                message: "freight_id and supplier_id are required"
            });
        }

        con.query(
            `SELECT id FROM tbl_suppliers WHERE id=? AND is_deleted=0`,
            [supplier_id],
            (err, supplierResult) => {
                if (err) return res.status(500).send({ success: false, message: err.message });

                if (supplierResult.length === 0) {
                    return res.status(404).send({
                        success: false,
                        message: "Supplier not found"
                    });
                }

                con.query(
                    `SELECT supplier_task_assign_id 
                     FROM tbl_freight 
                     WHERE id=? AND is_deleted=0`,
                    [freight_id],
                    (err, freightResult) => {
                        if (err) return res.status(500).send({ success: false, message: err.message });

                        if (freightResult.length === 0) {
                            return res.status(404).send({
                                success: false,
                                message: "Freight not found"
                            });
                        }

                        if (freightResult[0].supplier_task_assign_id) {
                            return res.status(409).send({
                                success: false,
                                message: "Supplier already assigned to this freight"
                            });
                        }

                        con.query(
                            `UPDATE tbl_freight 
                             SET supplier_task_assign_id=?, updated_at=NOW()
                             WHERE id=?`,
                            [supplier_id, freight_id],
                            (err) => {
                                if (err) {
                                    return res.status(500).send({
                                        success: false,
                                        message: err.message
                                    });
                                }

                                return res.status(200).send({
                                    success: true,
                                    message: "Supplier assigned to freight successfully"
                                });
                            }
                        );
                    }
                );
            }
        );

    } catch (error) {
        return res.status(500).send({
            success: false,
            message: error.message
        });
    }
};

const getFreightsBySupplier = async (req, res) => {
    try {
        const { supplier_id } = req.body;

        if (!supplier_id) {
            return res.status(400).send({
                success: false,
                message: "supplier_id is required"
            });
        }

        const query = `
            SELECT 
                f.*,

                s.id AS supplier_id,
                s.name AS supplier_name,
                s.email AS supplier_email,
                s.phone_no,
                s.country

            FROM tbl_freight f
            INNER JOIN tbl_suppliers s 
                ON s.id = f.supplier_task_assign_id
            WHERE 
                f.supplier_task_assign_id = ?
                AND f.is_deleted = 0
                AND s.is_deleted = 0
            ORDER BY f.created_at DESC
        `;

        con.query(query, [supplier_id], (err, result) => {
            if (err) {
                return res.status(500).send({
                    success: false,
                    message: err.message
                });
            }

            return res.status(200).send({
                success: true,
                count: result.length,
                data: result
            });
        });

    } catch (error) {
        return res.status(500).send({
            success: false,
            message: error.message
        });
    }
};

const getAllAssignedFreightsForAdmin = async (req, res) => {
    try {
        const query = `
            SELECT 
                f.*,

                s.id       AS supplier_id,
                s.name     AS supplier_name,
                s.email    AS supplier_email,
                s.phone_no AS supplier_phone,
                s.country  AS supplier_country

            FROM tbl_freight f
            INNER JOIN tbl_suppliers s 
                ON s.id = f.supplier_task_assign_id
            WHERE 
                f.supplier_task_assign_id IS NOT NULL
                AND f.is_deleted = 0
                AND s.is_deleted = 0
            ORDER BY f.created_at DESC
        `;

        con.query(query, (err, result) => {
            if (err) {
                return res.status(500).send({
                    success: false,
                    message: err.message
                });
            }

            return res.status(200).send({
                success: true,
                total_assigned_freights: result.length,
                data: result
            });
        });

    } catch (error) {
        return res.status(500).send({
            success: false,
            message: error.message
        });
    }
};

const updateSupplierStatusOfFreight = async (req, res) => {
    try {
        const {
            freight_id,
            assign_supplier_status,
            user_id,
            user_type
        } = req.body;

        if (!freight_id || assign_supplier_status === undefined) {
            return res.status(400).send({
                success: false,
                message: "freight_id and assign_supplier_status are required"
            });
        }

        /* ===== VALIDATE STATUS ===== */
        const validStatus = [0, 1, 2];
        if (!validStatus.includes(Number(assign_supplier_status))) {
            return res.status(400).send({
                success: false,
                message: "Invalid assign_supplier_status (0=Pending,1=Accept,2=Reject)"
            });
        }

        /* ===== ALL ACCESS USERS ===== */
        const ALL_ACCESS_USERS = [1, 19855];

        /* ===== CHECK FREIGHT EXISTS ===== */
        let checkQuery = `
            SELECT id, supplier_task_assign_id
            FROM tbl_freight
            WHERE id = ? AND is_deleted = 0
        `;

        con.query(checkQuery, [freight_id], (err, freightData) => {
            if (err) {
                return res.status(500).send({
                    success: false,
                    message: err.message
                });
            }

            if (freightData.length === 0) {
                return res.status(404).send({
                    success: false,
                    message: "Freight not found"
                });
            }

            const freight = freightData[0];

            /* ===== PERMISSION CHECK ===== */
            if (
                !ALL_ACCESS_USERS.includes(Number(user_id)) &&
                user_type == 2 &&
                freight.supplier_task_assign_id != user_id
            ) {
                return res.status(403).send({
                    success: false,
                    message: "You are not authorized to update this freight"
                });
            }

            /* ===== UPDATE QUERY ===== */
            const updateQuery = `
                UPDATE tbl_freight
                SET 
                    assign_supplier_status = ?,
                    updated_at = NOW()
                WHERE id = ?
            `;

            con.query(
                updateQuery,
                [assign_supplier_status, freight_id],
                (updateErr, result) => {
                    if (updateErr) {
                        return res.status(500).send({
                            success: false,
                            message: updateErr.message
                        });
                    }

                    return res.status(200).send({
                        success: true,
                        message: "Supplier status updated successfully",
                        data: {
                            freight_id,
                            assign_supplier_status
                        }
                    });
                }
            );
        });

    } catch (error) {
        return res.status(500).send({
            success: false,
            message: error.message
        });
    }
};

const GetSupplierFreights = (req, res) => {
    const supplier_id = parseInt(req.body.supplier_id, 10);

    if (!supplier_id || isNaN(supplier_id) || supplier_id <= 0)
        return res.status(400).json({ success: false, message: "supplier_id required" });

    const query = `
        SELECT 
            f.*, 
            u.full_name AS client_name, 
            u.client_number AS client_number, 
            s.id AS estimate_id,
            c.name AS delivery_to_name, 
            co.name AS collection_from_name,
            esq.id as quote_estimate_id,
            esq.is_approved,
            fqe.id as freight_quote_estimate_id,
            fqe.is_approved as approve_status
        FROM tbl_freight f
        LEFT JOIN freight_quote_estimate fqe
            ON fqe.id = (
                SELECT MAX(fqe2.id)
                FROM freight_quote_estimate fqe2
                WHERE fqe2.freight_id = f.id
                  AND fqe2.supplier_id = ?
                  AND fqe2.quote_type = 'SUPPLIER'
                  AND fqe2.is_deleted = 0
            )
        LEFT JOIN estimate_shipping_quote esq
            ON esq.id = (
                SELECT MAX(esq2.id)
                FROM estimate_shipping_quote esq2
                WHERE esq2.freight_id = f.id
                  AND esq2.supplier_id = ?
            )
        LEFT JOIN shipping_estimate s ON s.freight_id = f.id 
        LEFT JOIN tbl_users u ON u.id = f.client_id
        LEFT JOIN countries AS c ON c.id = f.delivery_to
        LEFT JOIN countries AS co ON co.id = f.collection_from
        WHERE FIND_IN_SET(?, f.assign_id) > 0
          AND f.is_deleted = 0
        GROUP BY f.id
        ORDER BY f.created_at DESC
    `;

    con.query(query, [supplier_id, supplier_id, supplier_id], (err, data) => {
        if (err) return res.status(500).json({ success: false, message: err.message });

        res.status(200).json({ success: true, data });
    });
};

const AssignSuppliersToFreight = (req, res) => {
    const { freight_id, supplier_ids } = req.body;

    if (!freight_id || !supplier_ids || !Array.isArray(supplier_ids) || supplier_ids.length === 0) {
        return res.status(400).json({
            success: false,
            message: "freight_id and supplier_ids array are required"
        });
    }

    // 1 Check if freight exists
    const checkFreightQuery = `SELECT * FROM tbl_freight WHERE id = ? AND is_deleted = 0`;
    con.query(checkFreightQuery, [freight_id], (err, freightData) => {
        if (err) return res.status(500).json({ success: false, message: err.message });

        if (freightData.length === 0) {
            return res.status(400).json({ success: false, message: "Freight not found" });
        }

        // 2 Convert supplier_ids array to comma-separated string
        const supplierString = supplier_ids.join(",");

        // 3 Update freight assign_id
        const updateQuery = `UPDATE tbl_freight SET assign_id = ? WHERE id = ?`;
        con.query(updateQuery, [supplierString, freight_id], (err, result) => {
            if (err) return res.status(500).json({ success: false, message: err.message });

            return res.status(200).json({
                success: true,
                message: "Suppliers assigned successfully",
                freight_id: freight_id,
                assigned_suppliers: supplier_ids
            });
        });
    });
};

const GetSupplierProfile = async (req, res) => {
    try {
        const { supplier_id } = req.body;

        if (!supplier_id) {
            return res.status(400).send({
                success: false,
                message: "supplier_id is required"
            });
        }

        const query = `
            SELECT 
                s.id as supplier_id,
                s.supplier_company_id,
                COALESCE(NULLIF(sc.company_name, ''), s.company_name) AS company_name,
                s.name,
                s.email,
                s.country,
                s.country_code,
                c.name as country_name,
                s.phone_no,
                s.user_type,
                s.profile,
                s.created_at
            FROM tbl_suppliers s
            LEFT JOIN tbl_supplier_company sc ON sc.id = s.supplier_company_id AND sc.is_deleted = 0
            LEFT JOIN countries c ON s.country = c.id
            WHERE s.id = ? AND s.is_deleted = 0
        `;

        con.query(query, [supplier_id], (err, data) => {
            if (err) {
                return res.status(500).send({
                    success: false,
                    message: err.message
                });
            }

            if (data.length === 0) {
                return res.status(404).send({
                    success: false,
                    message: "Supplier not found"
                });
            }

            return res.status(200).send({
                success: true,
                data: data[0]
            });
        });

    } catch (error) {
        return res.status(500).send({
            success: false,
            message: error.message
        });
    }
};

const UpdateSupplierProfile = async (req, res) => {
    try {
        const {
            supplier_id,
            name,
            email,
            country,
            country_code,
            phone_no,
            password
        } = req.body;
        // console.log(req.body);
        // console.log(req.file);
        if (!supplier_id) {
            return res.status(400).send({
                success: false,
                message: "supplier_id is required"
            });
        }

        if (!email) {
            return res.status(400).json({
                success: false,
                message: "Please enter the email"
            });
        }

        if (email) {
            const emailCheckQuery = `
                SELECT id 
                FROM tbl_suppliers 
                WHERE email = ? 
                AND id != ? 
                AND is_deleted = 0
            `;

            const emailExists = await new Promise((resolve, reject) => {
                con.query(emailCheckQuery, [email, supplier_id], (err, rows) => {
                    if (err) return reject(err);
                    resolve(rows.length > 0);
                });
            });

            if (emailExists) {
                return res.status(400).send({
                    success: false,
                    message: "Email already exists"
                });
            }
        }

        let updateFields = [];
        let params = [];

        if (name) {
            updateFields.push("name = ?");
            params.push(name);
        }

        if (email) {
            updateFields.push("email = ?");
            params.push(email);
        }

        if (country) {
            updateFields.push("country = ?");
            params.push(country);
        }

        if (country_code) {
            updateFields.push("country_code = ?");
            params.push(country_code);
        }

        if (phone_no) {
            updateFields.push("phone_no = ?");
            params.push(phone_no);
        }

        if (password) {
            const hashedPassword = await bcrypt.hash(password, 10);
            updateFields.push("password = ?");
            params.push(hashedPassword);
        }

        if (req.file) {
            updateFields.push("profile = ?");
            params.push(req.file.filename);
        }

        if (updateFields.length === 0) {
            return res.status(400).send({
                success: false,
                message: "Nothing to update"
            });
        }

        params.push(supplier_id);

        const query = `
            UPDATE tbl_suppliers
            SET ${updateFields.join(", ")}
            WHERE id = ? AND is_deleted = 0
        `;

        con.query(query, params, (err, result) => {
            if (err) {
                return res.status(500).send({
                    success: false,
                    message: err.message
                });
            }

            return res.status(200).send({
                success: true,
                message: "Supplier profile updated successfully"
            });
        });

    } catch (error) {
        return res.status(500).send({
            success: false,
            message: error.message
        });
    }
};

// important
// const createOrderAndWarehouse = (req, res) => {
//     const {
//         goods_description,
//         ware_receipt_no,
//         total_dimension,
//         total_weight,
//         cartons,
//         express_no,
//         supplier_contact,
//         CBM,
//         warehousing_date,
//         collection_from,
//         delivery_to,
//         client_name,
//         supplier_id,
//         freight,
//         // new keys
//         courier_waybill_ref,
//         date_entry_created,
//         dispatched_date,
//         // package info
//         customer_ref,
//         box_marking,
//         package_type,
//         hazardous,
//         total_packeges,
//         hazard_description,
//         package_comment,
//         // damages
//         damage_goods,
//         damaged_pkg_qty,
//         damage_packed,
//         damage_comment,

//         supplier_company,
//         supplier_person,
//         supplier_address,
//         //cargo handling
//         warehouse_order_id,
//         warehouse_collect,
//         costs_to_collect,
//         warehouse_storage,
//         warehouse_cost,
//         handling_required,
//         handling_cost,
//         warehouse_dispatch,
//         cost_to_dispatch,
//         warehouse_comment,

//         added_by,

//     } = req.body;
//     console.log(req.body);
//     console.log(req.files);
//     const productImages = req.files?.product_images || [];
//     const damageImages = req.files?.damage_images || [];
//     const documents = req.files?.documents || [];

//     let calculatedDays = null;

//     if (warehousing_date && dispatched_date) {

//         const startDate = new Date(warehousing_date);
//         const endDate = new Date(dispatched_date);

//         // remove time portion
//         startDate.setHours(0, 0, 0, 0);
//         endDate.setHours(0, 0, 0, 0);

//         if (endDate < startDate) {
//             return res.status(400).json({
//                 success: false,
//                 message: "Dispatch date cannot be before warehouse date"
//             });
//         }

//         const diffTime = endDate.getTime() - startDate.getTime();

//         calculatedDays = Math.floor(diffTime / (1000 * 60 * 60 * 24));
//     }
//     // Check that at least one field is provided
//     if (
//         !goods_description &&
//         !ware_receipt_no &&
//         !express_no &&
//         !total_dimension &&
//         !total_weight &&
//         !cartons &&
//         !supplier_contact &&
//         !CBM &&
//         !warehousing_date &&
//         !collection_from &&
//         !delivery_to &&
//         !client_name &&
//         !freight &&
//         !courier_waybill_ref &&
//         !date_entry_created &&
//         !dispatched_date &&
//         !customer_ref &&
//         !box_marking &&
//         !package_type &&
//         !hazardous &&
//         !total_packeges &&
//         !hazard_description &&
//         !package_comment &&
//         // damages
//         !damage_goods &&
//         !damaged_pkg_qty &&
//         !damage_packed &&
//         !damage_comment &&

//         !supplier_company &&
//         !supplier_person &&
//         !supplier_address &&
//         //cargo handling
//         !warehouse_order_id &&
//         !warehouse_collect &&
//         !costs_to_collect &&
//         !warehouse_storage &&
//         !warehouse_cost &&
//         !handling_required &&
//         !handling_cost &&
//         !warehouse_dispatch &&
//         !cost_to_dispatch &&
//         !warehouse_comment
//     ) {
//         return res.status(400).send({
//             success: false,
//             message: "At least one product detail is required"
//         });
//     }
//     // if (!supplier_id) {
//     //     return res.status(400).send({
//     //         success: false,
//     //         message: "Supplier ID is required"
//     //     });
//     // }

//     //  Insert order directly
//     con.query(
//         `INSERT INTO tbl_orders
//      (goods_description, dimensions, weight, warehouse_status, cartons, CBM, collection_from, delivery_to, client_name, supplier_id, freight_type, added_by )
//      VALUES (?,?,?,?,?,?,?,?,?,?, ?, ?)`,
//         [
//             goods_description || null,
//             total_dimension || null,
//             total_weight || null,
//             1,
//             cartons || 0,
//             CBM || null,
//             collection_from || 0,
//             delivery_to || 0,
//             client_name || null,
//             supplier_id || 0,
//             freight || null,
//             added_by || 1,
//         ],
//         (err, orderResult) => {
//             if (err) {
//                 console.error(err);
//                 return res.status(500).send({
//                     success: false,
//                     message: "Failed to create order"
//                 });
//             }

//             const order_id = orderResult.insertId;

//             // Assign order to warehouse
//             con.query(
//                 `INSERT INTO warehouse_assign_order
// (order_id, ware_receipt_no, warehouse_status, express_no, supplier_contact_no,
// total_dimension, total_weight, warehousing_date, supplier_id, added_by,
// courier_waybill_ref, date_entry_created, dispatched_date, days_in_warehouse, warehouse_comment,

// customer_ref, box_marking, package_type, hazardous, total_packeges,
// hazard_description, package_comment,

// damage_goods, damaged_pkg_qty, damage_packed, damage_comment,

// supplier_company, supplier_person, supplier_address, warehouse_order_id,

// warehouse_collect, costs_to_collect, warehouse_storage, warehouse_cost,
// handling_required, handling_cost, warehouse_dispatch, cost_to_dispatch)

// VALUES (?,?,?,?,?,?,?,?,?, ?,?,?,?,?,?,
// ?,?,?,?,?,?,
// ?,?,?,?,?,
// ?,?,?,
// ?,?,?,?,?,?,?,?,?)`,
//                 [
//                     order_id,
//                     ware_receipt_no || null,
//                     1,
//                     express_no || null,
//                     supplier_contact || null,
//                     total_dimension || 0,
//                     total_weight || 0,
//                     warehousing_date || null,
//                     supplier_id || 0,
//                     added_by || 1,
//                     courier_waybill_ref || null,
//                     date_entry_created || null,
//                     dispatched_date || null,
//                     calculatedDays || 0,
//                     warehouse_comment || null,

//                     customer_ref || null,
//                     box_marking || null,
//                     package_type || null,
//                     hazardous || null,
//                     total_packeges || null,
//                     hazard_description || null,
//                     package_comment || null,

//                     damage_goods || null,
//                     damaged_pkg_qty || null,
//                     damage_packed || null,
//                     damage_comment || null,

//                     supplier_company || null,
//                     supplier_person || null,
//                     supplier_address || null,
//                     warehouse_order_id || null,
//                     warehouse_collect || null,
//                     costs_to_collect || null,
//                     warehouse_storage || null,
//                     warehouse_cost || null,
//                     handling_required || null,
//                     handling_cost || null,
//                     warehouse_dispatch || null,
//                     cost_to_dispatch || null
//                 ],
//                 (err, result) => {

//                     if (err) {
//                         console.error(err);
//                         return res.status(500).send({
//                             success: false,
//                             message: "Failed to assign order to warehouse"
//                         });
//                     }

//                     const warehouseId = result.insertId;

//                     const year = new Date().getFullYear();

//                     const warehouseNumber = `WH-${year}-${String(warehouseId).padStart(5, "0")}`;

//                     // update warehouse number
//                     con.query(
//                         `UPDATE warehouse_assign_order SET warehouse_number=? WHERE id=?`,
//                         [warehouseNumber, warehouseId],
//                         (err) => {

//                             if (err) {
//                                 console.error(err);
//                             }
//                             const saveFiles = (files, type) => {

//                                 if (!files.length) return;

//                                 const values = files.map(file => [
//                                     warehouseId,
//                                     type,
//                                     file.filename
//                                 ]);

//                                 con.query(
//                                     `INSERT INTO warehouse_files (warehouse_id, file_type, file_name) VALUES ?`,
//                                     [values],
//                                     (err) => {
//                                         if (err) console.error("File insert error:", err);
//                                     }
//                                 );
//                             };
//                             saveFiles(productImages, "product");
//                             saveFiles(damageImages, "damage");
//                             saveFiles(documents, "document");
//                             return res.status(200).send({
//                                 success: true,
//                                 message: "Order created and added to warehouse successfully",
//                                 order_id,
//                                 warehouse_number: warehouseNumber
//                             });
//                         }
//                     );
//                 }
//             );
//         });
// };


/**
 * Generate unique sequential warehouse order reference: AWO-YYYYMMXXXX (e.g. AWO-2026110001)
 * Automatically increments sequentially and resets to 0001 at the beginning of each new month.
 * Guaranteed unique in supplier_warehouse_orders database table.
 */
const generateWarehouseOrderReference = async (date = new Date()) => {
    const yearStr = date.getFullYear();
    const monthStr = String(date.getMonth() + 1).padStart(2, '0');
    const prefix = `AWO-${yearStr}${monthStr}`; // e.g. AWO-202611

    const rows = await new Promise((resolve) => {
        con.query(
            `SELECT warehouse_order_id FROM supplier_warehouse_orders 
             WHERE warehouse_order_id LIKE ? 
             ORDER BY LENGTH(warehouse_order_id) DESC, warehouse_order_id DESC 
             LIMIT 1`,
            [`${prefix}%`],
            (err, res) => resolve(res || [])
        );
    });

    let nextSeq = 1;
    if (rows && rows.length > 0 && rows[0].warehouse_order_id) {
        const rawRef = String(rows[0].warehouse_order_id).trim();
        const match = rawRef.match(new RegExp(`^${prefix}(\\d+)$`, 'i'));
        if (match && match[1]) {
            nextSeq = parseInt(match[1], 10) + 1;
        }
    }

    let candidate = `${prefix}${String(nextSeq).padStart(4, '0')}`;
    let isUnique = false;
    while (!isUnique) {
        const exists = await new Promise((resolve) => {
            con.query(
                'SELECT id FROM supplier_warehouse_orders WHERE warehouse_order_id = ? LIMIT 1',
                [candidate],
                (err, r) => resolve(r && r.length > 0)
            );
        });
        if (!exists) {
            isUnique = true;
        } else {
            nextSeq++;
            candidate = `${prefix}${String(nextSeq).padStart(4, '0')}`;
        }
    }

    return candidate;
};

const createOrderAndWarehouse = async (req, res) => {
    try {
        const {
            supplier_id,
            warehouse_id,
            warehouse_order_id,
            courier_waybill_ref,
            dispatch_date,
            date_received,

            customer_name,
            customer_ref,
            destination_country,
            collection_from,
            box_marking,
            goods_description,
            package_type,
            hazardous,
            hazard_description,
            total_packages,
            total_cbm,
            total_weight,
            package_comment,

            damaged_goods,
            damaged_pkg_qty,
            damage_comment,

            supplier_company,
            supplier_person,
            supplier_contact,
            supplier_address,

            warehouse_collect,
            costs_to_collect,
            warehouse_storage,
            warehouse_cost,
            handling_required,
            handling_cost,
            warehouse_dispatch,
            cost_to_dispatch,

            warehouse_comment,
            added_by
        } = req.body;
        console.log(req.body);

        // Auto-generate sequential AWO-YYYYMMXXXX reference if not provided or placeholder
        let finalWarehouseOrderId = null;
        if (warehouse_order_id && String(warehouse_order_id).trim() && !String(warehouse_order_id).trim().startsWith('WH-')) {
            finalWarehouseOrderId = String(warehouse_order_id).trim();
        } else {
            finalWarehouseOrderId = await generateWarehouseOrderReference();
        }

        const productImages = req.files?.product_images || [];
        const damageImages = req.files?.damage_images || [];
        const documents = req.files?.documents || [];

        const sql = `
            INSERT INTO supplier_warehouse_orders (
                supplier_id,
                warehouse_id,
                warehouse_order_id,
                courier_waybill_ref,
                dispatch_date,
                date_received,
                customer_name,
                customer_ref,
                destination_country,
                collection_from,
                box_marking,
                goods_description,
                package_type,
                hazardous,
                hazard_description,
                total_packages,
                total_cbm,
                total_weight,
                package_comment,
                damaged_goods,
                damaged_pkg_qty,
                damage_comment,
                supplier_company,
                supplier_person,
                supplier_contact,
                supplier_address,
                warehouse_collect,
                costs_to_collect,
                warehouse_storage,
                warehouse_cost,
                handling_required,
                handling_cost,
                warehouse_dispatch,
                cost_to_dispatch,
                warehouse_comment,
                added_by
            )
            VALUES (?,?,?,?,?,?,?,
                    ?,?,?,?, ?,?,
                    ?,?,?,?,
                    ?,?,?,
                    ?,?,?,
                    ?,?,?,
                    ?,?, ?,?,
                    ?,?,?,?,
                    ?,?)
        `;
        const values = [
            supplier_id,
            warehouse_id || null,
            finalWarehouseOrderId,
            courier_waybill_ref || null,
            dispatch_date || null,
            date_received || null,
            customer_name || null,
            customer_ref || null,
            destination_country || null,
            collection_from || null,
            box_marking || null,
            goods_description || null,
            package_type || null,
            hazardous || 0,
            hazard_description || null,
            total_packages || 0,
            total_cbm || 0,
            total_weight || 0,
            package_comment || null,

            damaged_goods || 0,
            damaged_pkg_qty || 0,
            damage_comment || null,

            supplier_company || null,
            supplier_person || null,
            supplier_contact || null,
            supplier_address || null,

            warehouse_collect || 0,
            costs_to_collect || 0,
            warehouse_storage || 0,
            warehouse_cost || 0,
            handling_required || 0,
            handling_cost || 0,
            warehouse_dispatch || 0,
            cost_to_dispatch || 0,

            warehouse_comment || null,
            added_by || 1
        ];

        con.query(sql, values, (err, result) => {
            if (err) {
                console.error(err);
                return res.status(500).json({
                    success: false,
                    message: "Insert failed",
                    error: err.message
                });
            }

            const id = result.insertId;

            // Ensure warehouse_order_id is saved
            con.query(
                `UPDATE supplier_warehouse_orders SET warehouse_order_id = ? WHERE id = ?`,
                [finalWarehouseOrderId, id]
            );

            // Save Files
            const saveFiles = (files, type) => {
                if (!files.length) return;

                const fileValues = files.map(file => [
                    id,
                    type,
                    file.filename
                ]);

                con.query(
                    `INSERT INTO supplier_warehouse_files 
                    (supplier_warehouse_id, file_type, file_name) VALUES ?`,
                    [fileValues]
                );
            };

            saveFiles(productImages, "product");
            saveFiles(damageImages, "damage");
            saveFiles(documents, "document");

            const productSql = `
                INSERT INTO supplier_warehouse_products (
                    supplier_warehouse_id,
                    product_description,
                    hazardous,
                    date_received,
                    package_type,
                    packages,
                    dimension,
                    weight,
                    warehouse_ref,
                    date_dispatched,
                    supplier_address,
                    warehouse_collect,
                    costs_to_collect,
                    added_by,
                    warehouse_cost
                )
                VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
            `;

            const productValues = [
                id, // link with order
                goods_description || null,
                hazardous || 0,
                date_received || null,
                package_type || null,
                total_packages || 0,
                total_cbm || null,
                total_weight || 0,
                finalWarehouseOrderId, // warehouse_ref
                dispatch_date || null,
                supplier_address || null,
                warehouse_collect || null,
                costs_to_collect || null,
                added_by || 1,
                warehouse_cost || null
            ];

            con.query(productSql, productValues, (err) => {
                if (err) {
                    console.error("Product insert error:", err);
                }
            });

            return res.status(200).json({
                success: true,
                message: "Supplier warehouse order created",
                id,
                warehouse_order_id: finalWarehouseOrderId,
                warehouse_reference: finalWarehouseOrderId
            });
        });

    } catch (error) {
        console.error("createOrderAndWarehouse error:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to create supplier warehouse order",
            error: error.message
        });
    }
};

// const updateOrderAndWarehouse = (req, res) => {

//     const {
//         order_id,
//         goods_description,
//         ware_receipt_no,
//         total_dimension,
//         total_weight,
//         cartons,
//         express_no,
//         supplier_contact_no,
//         CBM,
//         warehousing_date,
//         collection_from,
//         delivery_to,
//         client_name,
//         supplier_id,
//         freight,

//         courier_waybill_ref,
//         date_entry_created,
//         dispatched_date,
//         days_in_warehouse,

//         customer_ref,
//         box_marking,
//         package_type,
//         hazardous,
//         total_packeges,
//         hazard_description,
//         package_comment,

//         damage_goods,
//         damaged_pkg_qty,
//         damage_packed,
//         damage_comment,

//         supplier_company,
//         supplier_person,
//         supplier_address,
//         warehouse_order_id,

//         warehouse_collect,
//         costs_to_collect,
//         warehouse_storage,
//         warehouse_cost,
//         handling_required,
//         handling_cost,
//         warehouse_dispatch,
//         cost_to_dispatch,
//         warehouse_comment,
//         added_by

//     } = req.body;

//     const productImages = req.files?.product_images || [];
//     const damageImages = req.files?.damage_images || [];
//     const documents = req.files?.documents || [];

//     if (!order_id) {
//         return res.status(400).send({
//             success: false,
//             message: "Order ID is required"
//         });
//     }

//     if (!supplier_id) {
//         return res.status(400).send({
//             success: false,
//             message: "Supplier ID is required"
//         });
//     }

//     // =========================
//     // CHECK ORDER
//     // =========================

//     con.query(
//         `SELECT id FROM tbl_orders WHERE id=?`,
//         [order_id],
//         (err, result) => {

//             if (err) {
//                 console.error(err);
//                 return res.status(500).send({ success: false, message: "DB error" });
//             }

//             if (result.length === 0) {
//                 return res.status(404).send({
//                     success: false,
//                     message: "Order not found"
//                 });
//             }

//             // =========================
//             // UPDATE ORDER
//             // =========================

//             con.query(
//                 `UPDATE tbl_orders SET
//                 goods_description=?,
//                 dimensions=?,
//                 weight=?,
//                 cartons=?,
//                 CBM=?,
//                 collection_from=?,
//                 delivery_to=?,
//                 client_name=?,
//                 supplier_id=?,
//                 freight_type=?,
//                 added_by=?
//                 WHERE id=?`,
//                 [
//                     goods_description || null,
//                     total_dimension || null,
//                     total_weight || null,
//                     cartons || 0,
//                     CBM || null,
//                     collection_from || 0,
//                     delivery_to || 0,
//                     client_name || null,
//                     supplier_id,
//                     freight || null,
//                     added_by || 1,
//                     order_id
//                 ],
//                 (err) => {

//                     if (err) {
//                         console.error(err);
//                         return res.status(500).send({
//                             success: false,
//                             message: "Order update failed"
//                         });
//                     }

//                     // =========================
//                     // GET WAREHOUSE ID
//                     // =========================

//                     con.query(
//                         `SELECT id FROM warehouse_assign_order WHERE order_id=?`,
//                         [order_id],
//                         (err, warehouse) => {

//                             if (err) {
//                                 console.error(err);
//                                 return res.status(500).send({
//                                     success: false,
//                                     message: "Warehouse lookup error"
//                                 });
//                             }

//                             let warehouseId;

//                             // =========================
//                             // UPDATE WAREHOUSE
//                             // =========================

//                             if (warehouse.length) {

//                                 warehouseId = warehouse[0].id;

//                                 con.query(
//                                     `UPDATE warehouse_assign_order SET
//                                     ware_receipt_no=?,
//                                     express_no=?,
//                                     supplier_contact_no=?,
//                                     total_dimension=?,
//                                     total_weight=?,
//                                     warehousing_date=?,
//                                     supplier_id=?,
//                                     courier_waybill_ref=?,
//                                     date_entry_created=?,
//                                     dispatched_date=?,
//                                     days_in_warehouse=?,
//                                     warehouse_comment=?,
//                                     customer_ref=?,
//                                     box_marking=?,
//                                     package_type=?,
//                                     hazardous=?,
//                                     total_packeges=?,
//                                     hazard_description=?,
//                                     package_comment=?,
//                                     damage_goods=?,
//                                     damaged_pkg_qty=?,
//                                     damage_packed=?,
//                                     damage_comment=?,
//                                     supplier_company=?,
//                                     supplier_person=?,
//                                     supplier_address=?,
//                                     warehouse_order_id=?,
//                                     warehouse_collect=?,
//                                     costs_to_collect=?,
//                                     warehouse_storage=?,
//                                     warehouse_cost=?,
//                                     handling_required=?,
//                                     handling_cost=?,
//                                     warehouse_dispatch=?,
//                                     cost_to_dispatch=?,
//                                     added_by=?
//                                     WHERE order_id=?`,
//                                     [
//                                         ware_receipt_no,
//                                         express_no,
//                                         supplier_contact_no,
//                                         total_dimension,
//                                         total_weight,
//                                         warehousing_date,
//                                         supplier_id,
//                                         courier_waybill_ref,
//                                         date_entry_created,
//                                         dispatched_date,
//                                         days_in_warehouse,
//                                         warehouse_comment,
//                                         customer_ref,
//                                         box_marking,
//                                         package_type,
//                                         hazardous,
//                                         total_packeges,
//                                         hazard_description,
//                                         package_comment,
//                                         damage_goods,
//                                         damaged_pkg_qty,
//                                         damage_packed,
//                                         damage_comment,
//                                         supplier_company,
//                                         supplier_person,
//                                         supplier_address,
//                                         warehouse_order_id,
//                                         warehouse_collect,
//                                         costs_to_collect,
//                                         warehouse_storage,
//                                         warehouse_cost,
//                                         handling_required,
//                                         handling_cost,
//                                         warehouse_dispatch,
//                                         cost_to_dispatch,
//                                         added_by,
//                                         order_id
//                                     ],
//                                     (err) => {

//                                         if (err) {
//                                             console.error(err);
//                                             return res.status(500).send({
//                                                 success: false,
//                                                 message: "Warehouse update failed"
//                                             });
//                                         }

//                                         saveWarehouseFiles(warehouseId);
//                                     }
//                                 );

//                             } else {

//                                 // CREATE warehouse if not exists

//                                 con.query(
//                                     `INSERT INTO warehouse_assign_order
//                                     (order_id,warehouse_status,supplier_id,added_by)
//                                     VALUES (?,?,?,?)`,
//                                     [order_id, 1, supplier_id, 2],
//                                     (err, result) => {

//                                         if (err) {
//                                             console.error(err);
//                                             return res.status(500).send({
//                                                 success: false,
//                                                 message: "Warehouse create failed"
//                                             });
//                                         }

//                                         warehouseId = result.insertId;

//                                         saveWarehouseFiles(warehouseId);
//                                     }
//                                 );

//                             }

//                             // =========================
//                             // SAVE FILES
//                             // =========================

//                             const saveWarehouseFiles = (warehouseId) => {

//                                 const saveFiles = (files, type) => {

//                                     if (!files.length) return;

//                                     const values = files.map(file => [
//                                         warehouseId,
//                                         type,
//                                         file.filename
//                                     ]);

//                                     con.query(
//                                         `INSERT INTO warehouse_files
//                                         (warehouse_id,file_type,file_name)
//                                         VALUES ?`,
//                                         [values],
//                                         (err) => {
//                                             if (err) {
//                                                 console.error("File save error:", err);
//                                             }
//                                         }
//                                     );

//                                 }

//                                 saveFiles(productImages, "product");
//                                 saveFiles(damageImages, "damage");
//                                 saveFiles(documents, "document");

//                                 return res.status(200).send({
//                                     success: true,
//                                     message: "Order & warehouse updated successfully"
//                                 });

//                             }

//                         }
//                     );

//                 }
//             );

//         }
//     );

// };

const updateOrderAndWarehouse = (req, res) => {
    const {
        id,

        warehouse_order_id,
        courier_waybill_ref,
        dispatch_date,
        date_received,

        customer_name,
        customer_ref,
        destination_country,
        collection_from,
        box_marking,
        goods_description,
        package_type,
        hazardous,
        hazard_description,
        total_packages,
        total_cbm,
        total_weight,
        package_comment,

        damaged_goods,
        damaged_pkg_qty,
        damage_comment,

        supplier_company,
        supplier_person,
        supplier_contact,
        supplier_address,

        warehouse_collect,
        costs_to_collect,
        warehouse_storage,
        warehouse_cost,
        handling_required,
        handling_cost,
        warehouse_dispatch,
        cost_to_dispatch,

        warehouse_comment,
        added_by

    } = req.body;

    const productImages = req.files?.product_images || [];
    const damageImages = req.files?.damage_images || [];
    const documents = req.files?.documents || [];

    // Check ID
    if (!id) {
        return res.status(400).json({
            success: false,
            message: "ID is required"
        });
    }

    if (date_received && dispatch_date) {
        const start = new Date(date_received);
        const end = new Date(dispatch_date);

        start.setHours(0, 0, 0, 0);
        end.setHours(0, 0, 0, 0);

        if (end < start) {
            return res.status(400).json({
                success: false,
                message: "Dispatch date cannot be before received date"
            });
        }

        const diff = end - start;
        days = Math.floor(diff / (1000 * 60 * 60 * 24));
    }
    // =========================
    // CHECK RECORD
    // =========================
    con.query(
        `SELECT id FROM supplier_warehouse_orders WHERE id=?`,
        [id],
        (err, result) => {

            if (err) {
                console.error(err);
                return res.status(500).json({ success: false, message: "DB error" });
            }

            if (result.length === 0) {
                return res.status(404).json({
                    success: false,
                    message: "Record not found"
                });
            }

            // =========================
            // UPDATE MAIN TABLE
            // =========================
            const sql = `
                UPDATE supplier_warehouse_orders SET
                warehouse_order_id=?,
                courier_waybill_ref=?,
                dispatch_date=?,
                date_received=?,

                customer_name=?,
                customer_ref=?,
                destination_country=?,
                collection_from=?,
                box_marking=?,
                goods_description=?,
                package_type=?,
                hazardous=?,
                hazard_description=?,
                total_packages=?,
                total_cbm=?,
                total_weight=?,
                package_comment=?,

                damaged_goods=?,
                damaged_pkg_qty=?,
                damage_comment=?,

                supplier_company=?,
                supplier_person=?,
                supplier_contact=?,
                supplier_address=?,

                warehouse_collect=?,
                costs_to_collect=?,
                warehouse_storage=?,
                warehouse_cost=?,
                handling_required=?,
                handling_cost=?,
                warehouse_dispatch=?,
                cost_to_dispatch=?,

                warehouse_comment=?,
                added_by=?
                WHERE id=?
            `;

            const values = [
                warehouse_order_id || null,
                courier_waybill_ref || null,
                dispatch_date || null,
                date_received || null,
                customer_name || null,
                customer_ref || null,
                destination_country || null,
                collection_from || null,
                box_marking || null,
                goods_description || null,
                package_type || null,
                hazardous || 0,
                hazard_description || null,
                total_packages || 0,
                total_cbm || 0,
                total_weight || 0,
                package_comment || null,

                damaged_goods || 0,
                damaged_pkg_qty || 0,
                damage_comment || null,

                supplier_company || null,
                supplier_person || null,
                supplier_contact || null,
                supplier_address || null,

                warehouse_collect || 0,
                costs_to_collect || 0,
                warehouse_storage || 0,
                warehouse_cost || 0,
                handling_required || 0,
                handling_cost || 0,
                warehouse_dispatch || 0,
                cost_to_dispatch || 0,

                warehouse_comment || null,
                added_by || 1,
                id
            ];

            con.query(sql, values, (err) => {

                if (err) {
                    console.error(err);
                    return res.status(500).json({
                        success: false,
                        message: "Update failed"
                    });
                }

                // =========================
                // SAVE FILES
                // =========================
                const saveFiles = (files, type) => {

                    if (!files.length) return;

                    const values = files.map(file => [
                        id,
                        type,
                        file.filename
                    ]);

                    con.query(
                        `INSERT INTO supplier_warehouse_files 
                        (supplier_warehouse_id, file_type, file_name) VALUES ?`,
                        [values],
                        (err) => {
                            if (err) console.error("File save error:", err);
                        }
                    );
                };

                saveFiles(productImages, "product");
                saveFiles(damageImages, "damage");
                saveFiles(documents, "document");

                return res.status(200).json({
                    success: true,
                    message: "Supplier warehouse order updated successfully"
                });
            });
        }
    );
};


// const GetSupplierCreatedWarehouseOrders = async (req, res) => {
//     try {
//         const {
//             supplier_id,
//             search = "",
//             page = 1,
//             limit = 10
//         } = req.body;

//         const pageNo = Number(page);
//         const pageSize = Number(limit);
//         const offset = (pageNo - 1) * pageSize;

//         // =========================
//         // WHERE CLAUSE
//         // =========================
//         let whereClause = `WHERE 1=1`;
//         let queryParams = [];

//         if (supplier_id) {
//             whereClause += ` AND s.supplier_id = ?`;
//             queryParams.push(supplier_id);
//         }

//         // =========================
//         // SEARCH FILTER
//         // =========================
//         if (search && search.trim() !== "") {
//             whereClause += `
//                 AND (
//                     s.customer_name LIKE ?
//                     OR s.customer_ref LIKE ?
//                     OR s.warehouse_order_id LIKE ?
//                     OR s.courier_waybill_ref LIKE ?
//                     OR s.goods_description LIKE ?
//                     OR s.box_marking LIKE ?
//                     OR su.name LIKE ?
//                     OR o.order_number LIKE ?
//                     OR b.batch_number LIKE ?
//                     OR w.warehouse_name LIKE ?
//                     OR c.name LIKE ?
//                     OR cd.name LIKE ?
//                 )
//             `;

//             const searchValue = `%${search}%`;

//             queryParams.push(
//                 searchValue,
//                 searchValue,
//                 searchValue,
//                 searchValue,
//                 searchValue,
//                 searchValue,
//                 searchValue,
//                 searchValue,
//                 searchValue,
//                 searchValue,
//                 searchValue,
//                 searchValue
//             );
//         }

//         // =========================
//         // COUNT QUERY
//         // =========================
//         const countQuery = `
//             SELECT COUNT(*) AS total
//             FROM supplier_warehouse_orders s

//             LEFT JOIN countries c ON c.id = s.destination_country
//             LEFT JOIN countries cd ON cd.id = s.collection_from
//             LEFT JOIN warehouse_tbl w ON w.id = s.warehouse_id
//             LEFT JOIN tbl_suppliers su ON su.id = s.supplier_id
//             LEFT JOIN tbl_orders o ON o.id = s.order_id
//             LEFT JOIN batches b ON b.id = NULLIF(s.batch_id, 0)

//             ${whereClause}
//         `;

//         const totalResult = await new Promise((resolve, reject) => {
//             con.query(countQuery, queryParams, (err, rows) => {
//                 if (err) return reject(err);
//                 resolve(rows);
//             });
//         });

//         const total = totalResult[0]?.total || 0;

//         // First tracking update from Freight / Batch / Shipment (via order_track)
//         const trackingStartedAtSql = `
//             (
//                 SELECT MIN(ot.created_at)
//                 FROM order_track ot
//                 WHERE
//                     (s.order_id IS NOT NULL AND s.order_id > 0 AND ot.order_id = s.order_id)
//                     OR (NULLIF(s.batch_id, 0) IS NOT NULL AND ot.batch_id = s.batch_id)
//             )
//         `;

//         const hasTrackingStartedSql = `
//             (
//                 ${trackingStartedAtSql} IS NOT NULL
//                 OR (o.track_status IS NOT NULL AND o.track_status != '')
//                 OR (b.track_status IS NOT NULL AND b.track_status != '')
//             )
//         `;

//         // =========================
//         // MAIN QUERY
//         // =========================
//         const query = `
//             SELECT
//                 s.*,

//                 ${trackingStartedAtSql} AS tracking_started_at,

//                 CASE
//                     WHEN ${hasTrackingStartedSql} THEN 'Out'
//                     ELSE 'In Store'
//                 END AS warehouse_item_status,

//                 CASE
//                     WHEN s.date_received IS NULL THEN 0

//                     WHEN ${trackingStartedAtSql} IS NOT NULL
//                         THEN GREATEST(
//                             DATEDIFF(DATE(${trackingStartedAtSql}), s.date_received),
//                             0
//                         )

//                     WHEN (o.track_status IS NOT NULL AND o.track_status != '')
//                         OR (b.track_status IS NOT NULL AND b.track_status != '')
//                         THEN GREATEST(
//                             COALESCE(
//                                 DATEDIFF(b.date_dispatch, s.date_received),
//                                 DATEDIFF(s.dispatch_date, s.date_received),
//                                 0
//                             ),
//                             0
//                         )

//                     ELSE
//                         GREATEST(DATEDIFF(CURDATE(), s.date_received), 0)
//                 END AS days_in_warehouse,

//                 c.name AS destination_country_name,
//                 cd.name AS collection_country_name,
//                 w.warehouse_name,
//                 w.warehouse_number,
//                 su.name as supplier_name,
//                 o.order_number,
//                 o.track_status AS order_track_status,
//                 b.track_status AS batch_track_status,
//                 COALESCE(b.batch_number, '') AS batch_number

//             FROM supplier_warehouse_orders s

//             LEFT JOIN countries c ON c.id = s.destination_country
//             LEFT JOIN countries cd ON cd.id = s.collection_from
//             LEFT JOIN warehouse_tbl w ON w.id = s.warehouse_id
//             LEFT JOIN tbl_suppliers su ON su.id = s.supplier_id
//             LEFT JOIN tbl_orders o ON o.id = s.order_id
//             LEFT JOIN batches b ON b.id = NULLIF(s.batch_id, 0)

//             ${whereClause}

//             ORDER BY s.created_at DESC
//             LIMIT ? OFFSET ?
//         `;

//         const dataParams = [...queryParams, pageSize, offset];

//         const rows = await new Promise((resolve, reject) => {
//             con.query(query, dataParams, (err, rows) => {
//                 if (err) return reject(err);
//                 resolve(rows);
//             });
//         });

//         // =========================
//         // FETCH FILES
//         // =========================
//         const ids = rows.map(r => r.id);

//         let fileMap = new Map();

//         if (ids.length > 0) {
//             const fileQuery = `
//                 SELECT
//                     id,
//                     supplier_warehouse_id,
//                     file_type,
//                     file_name
//                 FROM supplier_warehouse_files
//                 WHERE supplier_warehouse_id IN (?)
//             `;

//             const files = await new Promise((resolve, reject) => {
//                 con.query(fileQuery, [ids], (err, rows) => {
//                     if (err) return reject(err);
//                     resolve(rows);
//                 });
//             });

//             files.forEach(file => {
//                 if (!fileMap.has(file.supplier_warehouse_id)) {
//                     fileMap.set(file.supplier_warehouse_id, []);
//                 }

//                 fileMap.get(file.supplier_warehouse_id).push({
//                     id: file.id,
//                     type: file.file_type,
//                     file: file.file_name
//                 });
//             });
//         }

//         // =========================
//         // FINAL RESPONSE
//         // =========================
//         const result = rows.map(row => ({
//             id: row.id,
//             supplier_id: row.supplier_id,
//             warehouse_id: row.warehouse_id,
//             client_id: row.client_id,
//             order_id: row.order_id,
//             batch_id: row.batch_id,
//             batch_number: row.batch_number || "",
//             warehouse_name: row.warehouse_name,
//             warehouse_number: row.warehouse_number,
//             order_number: row.order_number,

//             destination_country: row.destination_country,
//             destination_country_name: row.destination_country_name,
//             collection_from_name: row.collection_country_name,
//             collection_from: row.collection_from,

//             warehouse_order_id: row.warehouse_order_id,
//             courier_waybill_ref: row.courier_waybill_ref,

//             dispatch_date: row.dispatch_date,
//             date_received: row.date_received,
//             days_in_warehouse: row.days_in_warehouse,
//             tracking_started_at: row.tracking_started_at || null,
//             warehouse_item_status: row.warehouse_item_status || "In Store",
//             order_track_status: row.order_track_status || null,
//             batch_track_status: row.batch_track_status || null,

//             customer_name: row.customer_name,
//             customer_ref: row.customer_ref,

//             box_marking: row.box_marking,
//             goods_description: row.goods_description,
//             package_type: row.package_type,
//             hazardous: row.hazardous,
//             hazard_description: row.hazard_description,

//             total_packages: row.total_packages,
//             total_cbm: row.total_cbm,
//             total_weight: row.total_weight,

//             package_comment: row.package_comment,
//             damaged_goods: row.damaged_goods,
//             damaged_pkg_qty: row.damaged_pkg_qty,
//             damage_comment: row.damage_comment,

//             supplier_company: row.supplier_company,
//             supplier_person: row.supplier_person,
//             supplier_contact: row.supplier_contact,
//             supplier_address: row.supplier_address,
//             supplier_name: row.supplier_name,

//             warehouse_collect: row.warehouse_collect,
//             costs_to_collect: row.costs_to_collect,
//             warehouse_storage: row.warehouse_storage,
//             warehouse_cost: row.warehouse_cost,
//             handling_required: row.handling_required,
//             handling_cost: row.handling_cost,
//             warehouse_dispatch: row.warehouse_dispatch,
//             cost_to_dispatch: row.cost_to_dispatch,

//             warehouse_comment: row.warehouse_comment,
//             created_at: row.created_at,
//             move_to_adminWarhouse: row.move_to_adminWarhouse,

//             files: fileMap.get(row.id) || []
//         }));

//         return res.status(200).json({
//             success: true,
//             total,
//             page: pageNo,
//             limit: pageSize,
//             data: result
//         });

//     } catch (err) {
//         return res.status(500).json({
//             success: false,
//             message: err.message
//         });
//     }
// };


const GetSupplierCreatedWarehouseOrders = async (req, res) => {
    try {

        const {
            supplier_id,
            search = "",
            page = 1,
            limit = 10,
            tab = "all",
            sort_order
        } = req.body;

        const pageNo = Number(page);
        const pageSize = Number(limit);
        const offset = (pageNo - 1) * pageSize;

        // =========================================================
        // TAB VALIDATION
        // =========================================================

        const normalizedTab = String(tab).toLowerCase();

        if (
            ![
                "all",
                "pending",
                "assigned",
                "out",
                "instore"
            ].includes(normalizedTab)
        ) {
            return res.status(400).json({
                success: false,
                message: "tab must be all, pending, assigned, out or instore"
            });
        }

        // =========================================================
        // SORT ORDER
        // =========================================================

        let normalizedSortOrder;

        if (sort_order) {

            normalizedSortOrder =
                String(sort_order).toLowerCase();

        } else {

            // Default sort based on tab
            if (
                normalizedTab === "pending" ||
                normalizedTab === "assigned" ||
                normalizedTab === "instore"
            ) {
                normalizedSortOrder = "oldest";
            } else {
                normalizedSortOrder = "newest";
            }

        }

        if (
            ![
                "oldest",
                "newest"
            ].includes(normalizedSortOrder)
        ) {
            return res.status(400).json({
                success: false,
                message: "sort_order must be oldest or newest"
            });
        }

        const sortDirection =
            normalizedSortOrder === "oldest"
                ? "ASC"
                : "DESC";

        // =========================================================
        // WHERE CLAUSE
        // =========================================================

        let whereClause = `WHERE 1=1`;
        let queryParams = [];

        if (supplier_id) {
            whereClause += ` AND s.supplier_id = ?`;
            queryParams.push(supplier_id);

            // Check if supplier has assigned warehouses in tbl_supplier_facilities
            const assignedWarehouses = await new Promise((resolve) => {
                con.query(
                    "SELECT facility_id FROM tbl_supplier_facilities WHERE supplier_id = ? AND facility_type = 'warehouse'",
                    [supplier_id],
                    (err, rows) => resolve(rows ? rows.map(r => r.facility_id) : [])
                );
            });

            if (assignedWarehouses.length > 0) {
                whereClause += ` AND s.warehouse_id IN (?)`;
                queryParams.push(assignedWarehouses);
            }
        }

        // =========================================================
        // SEARCH FILTER
        // =========================================================

        if (
            search &&
            search.trim() !== ""
        ) {

            whereClause += `
                AND (
                    s.customer_name LIKE ?
                    OR s.customer_ref LIKE ?
                    OR s.warehouse_order_id LIKE ?
                    OR s.courier_waybill_ref LIKE ?
                    OR s.goods_description LIKE ?
                    OR s.box_marking LIKE ?
                    OR su.name LIKE ?
                    OR o.order_number LIKE ?
                    OR b.batch_number LIKE ?
                    OR w.warehouse_name LIKE ?
                    OR c.name LIKE ?
                    OR cd.name LIKE ?
                )
            `;

            const searchValue =
                `%${search.trim()}%`;

            queryParams.push(
                searchValue,
                searchValue,
                searchValue,
                searchValue,
                searchValue,
                searchValue,
                searchValue,
                searchValue,
                searchValue,
                searchValue,
                searchValue,
                searchValue
            );
        }

        // =========================================================
        // TRACKING SQL
        // =========================================================

        const trackingStartedAtSql = `
            (
                SELECT MIN(ot.created_at)
                FROM order_track ot
                WHERE
                    (
                        s.order_id IS NOT NULL
                        AND s.order_id > 0
                        AND ot.order_id = s.order_id
                    )

                    OR

                    (
                        NULLIF(s.batch_id, 0) IS NOT NULL
                        AND ot.batch_id = s.batch_id
                    )
            )
        `;

        const hasTrackingStartedSql = `
            (
                ${trackingStartedAtSql} IS NOT NULL

                OR

                (
                    o.track_status IS NOT NULL
                    AND o.track_status != ''
                )

                OR

                (
                    b.track_status IS NOT NULL
                    AND b.track_status != ''
                )
            )
        `;

        // =========================================================
        // TAB FILTER
        // =========================================================

        /*
         * Pending
         *
         * move_to_adminWarhouse = 0 / NULL
         * warehouse status can be In Store or Out
         */

        if (normalizedTab === "pending") {

            whereClause += `
                AND COALESCE(
                    s.move_to_adminWarhouse,
                    0
                ) = 0
            `;

        }

        /*
         * Assigned
         *
         * move_to_adminWarhouse = 1
         * warehouse status can be In Store or Out
         */

        else if (normalizedTab === "assigned") {

            whereClause += `
                AND s.move_to_adminWarhouse = 1
            `;

        }

        /*
         * Out
         *
         * warehouse_item_status = Out
         * move_to_adminWarhouse can be anything
         */

        else if (normalizedTab === "out") {

            whereClause += `
                AND (
                    ${hasTrackingStartedSql}
                )
            `;

        }

        /*
         * In Store
         *
         * warehouse_item_status = In Store
         * move_to_adminWarhouse can be anything
         */

        else if (normalizedTab === "instore") {

            whereClause += `
                AND NOT (
                    ${hasTrackingStartedSql}
                )
            `;

        }

        // all => no additional filter

        // =========================================================
        // COUNT QUERY
        // =========================================================

        const countQuery = `
            SELECT COUNT(*) AS total

            FROM supplier_warehouse_orders s

            LEFT JOIN countries c
                ON c.id = s.destination_country

            LEFT JOIN countries cd
                ON cd.id = s.collection_from

            LEFT JOIN warehouse_tbl w
                ON w.id = s.warehouse_id

            LEFT JOIN tbl_suppliers su
                ON su.id = s.supplier_id

            LEFT JOIN tbl_orders o
                ON o.id = s.order_id

            LEFT JOIN batches b
                ON b.id = NULLIF(
                    s.batch_id,
                    0
                )

            ${whereClause}
        `;

        const totalResult = await new Promise(
            (resolve, reject) => {

                con.query(
                    countQuery,
                    queryParams,
                    (err, rows) => {

                        if (err) {
                            return reject(err);
                        }

                        resolve(rows);
                    }
                );

            }
        );

        const total =
            Number(
                totalResult[0]?.total || 0
            );

        // =========================================================
        // SORT FIELD
        // =========================================================

        let sortDateField;

        if (normalizedTab === "out") {

            sortDateField = `
                COALESCE(
                    s.dispatch_date,
                    s.date_received,
                    s.created_at
                )
            `;

        } else {

            sortDateField = `
                COALESCE(
                    s.date_received,
                    s.created_at
                )
            `;

        }

        // =========================================================
        // MAIN QUERY
        // =========================================================

        const query = `
            SELECT

                s.*,

                ${trackingStartedAtSql}
                    AS tracking_started_at,

                CASE

                    WHEN ${hasTrackingStartedSql}
                    THEN 'Out'

                    ELSE 'In Store'

                END AS warehouse_item_status,

                CASE

                    WHEN s.date_received IS NULL
                    THEN 0

                    WHEN ${trackingStartedAtSql} IS NOT NULL

                    THEN GREATEST(
                        DATEDIFF(
                            DATE(${trackingStartedAtSql}),
                            s.date_received
                        ),
                        0
                    )

                    WHEN
                        (
                            o.track_status IS NOT NULL
                            AND o.track_status != ''
                        )

                        OR

                        (
                            b.track_status IS NOT NULL
                            AND b.track_status != ''
                        )

                    THEN GREATEST(

                        COALESCE(

                            DATEDIFF(
                                b.date_dispatch,
                                s.date_received
                            ),

                            DATEDIFF(
                                s.dispatch_date,
                                s.date_received
                            ),

                            0

                        ),

                        0

                    )

                    ELSE

                        GREATEST(
                            DATEDIFF(
                                CURDATE(),
                                s.date_received
                            ),
                            0
                        )

                END AS days_in_warehouse,

                c.name AS destination_country_name,

                cd.name AS collection_country_name,

                w.warehouse_name,

                w.warehouse_number,

                su.name AS supplier_name,

                o.order_number,

                o.track_status AS order_track_status,

                b.track_status AS batch_track_status,

                COALESCE(
                    b.batch_number,
                    ''
                ) AS batch_number

            FROM supplier_warehouse_orders s

            LEFT JOIN countries c
                ON c.id = s.destination_country

            LEFT JOIN countries cd
                ON cd.id = s.collection_from

            LEFT JOIN warehouse_tbl w
                ON w.id = s.warehouse_id

            LEFT JOIN tbl_suppliers su
                ON su.id = s.supplier_id

            LEFT JOIN tbl_orders o
                ON o.id = s.order_id

            LEFT JOIN batches b
                ON b.id = NULLIF(
                    s.batch_id,
                    0
                )

            ${whereClause}

            ORDER BY
                ${sortDateField} ${sortDirection},
                s.id ${sortDirection}

            LIMIT ? OFFSET ?
        `;

        const dataParams = [
            ...queryParams,
            pageSize,
            offset
        ];

        const rows = await new Promise(
            (resolve, reject) => {

                con.query(
                    query,
                    dataParams,
                    (err, rows) => {

                        if (err) {
                            return reject(err);
                        }

                        resolve(rows);
                    }
                );

            }
        );

        // =========================================================
        // FETCH FILES
        // =========================================================

        const ids =
            rows.map(
                r => r.id
            );

        let fileMap = new Map();

        if (ids.length > 0) {

            const fileQuery = `
                SELECT
                    id,
                    supplier_warehouse_id,
                    file_type,
                    file_name

                FROM supplier_warehouse_files

                WHERE supplier_warehouse_id IN (?)
            `;

            const files = await new Promise(
                (resolve, reject) => {

                    con.query(
                        fileQuery,
                        [ids],
                        (err, rows) => {

                            if (err) {
                                return reject(err);
                            }

                            resolve(rows);
                        }
                    );

                }
            );

            files.forEach(file => {

                if (
                    !fileMap.has(
                        file.supplier_warehouse_id
                    )
                ) {

                    fileMap.set(
                        file.supplier_warehouse_id,
                        []
                    );

                }

                fileMap
                    .get(
                        file.supplier_warehouse_id
                    )
                    .push({

                        id:
                            file.id,

                        type:
                            file.file_type,

                        file:
                            file.file_name

                    });

            });

        }

        // =========================================================
        // FETCH BARCODE STATUS
        // =========================================================

        let generatedOrderIds = new Set();

        if (ids.length > 0) {
            const whRefs = [];
            rows.forEach(r => {
                if (r.warehouse_order_id && String(r.warehouse_order_id).trim() && String(r.warehouse_order_id).trim() !== 'null') {
                    whRefs.push(String(r.warehouse_order_id).trim());
                }
                if (r.order_number && String(r.order_number).trim() && String(r.order_number).trim() !== 'null') {
                    whRefs.push(String(r.order_number).trim());
                }
            });
            const orderIds = rows.map(r => r.order_id).filter(id => id && id > 0);
            const adminWaoIds = rows.map(r => r.admin_warehouseOrder_id).filter(id => id && id > 0);

            try {
                const boxQuery = `
                    SELECT DISTINCT supplier_warehouse_order_id, warehouse_order_number, order_id, warehouse_assign_order_id
                    FROM warehouse_package_boxes
                    WHERE (supplier_warehouse_order_id IN (?) AND ? > 0)
                       OR (warehouse_assign_order_id IN (?) AND ? > 0)
                       OR (order_id IN (?) AND ? > 0)
                       OR (warehouse_order_number IN (?) AND ? > 0)
                `;

                const boxRows = await new Promise((resolve, reject) => {
                    con.query(
                        boxQuery,
                        [
                            ids, ids.length,
                            adminWaoIds.length ? adminWaoIds : [0], adminWaoIds.length,
                            orderIds.length ? orderIds : [0], orderIds.length,
                            whRefs.length ? whRefs : ['__NONE__'], whRefs.length
                        ],
                        (err, bRows) => (err ? reject(err) : resolve(bRows || []))
                    );
                });

                boxRows.forEach(b => {
                    rows.forEach(r => {
                        const matchesId = b.supplier_warehouse_order_id && b.supplier_warehouse_order_id === r.id;
                        const matchesWao = r.admin_warehouseOrder_id && b.warehouse_assign_order_id && b.warehouse_assign_order_id === r.admin_warehouseOrder_id;
                        const matchesOrder = r.order_id && r.order_id > 0 && b.order_id && b.order_id === r.order_id;
                        const matchesRef = b.warehouse_order_number && (
                            (r.warehouse_order_id && b.warehouse_order_number === r.warehouse_order_id) ||
                            (r.order_number && b.warehouse_order_number === r.order_number)
                        );
                        if (matchesId || matchesWao || matchesOrder || matchesRef) {
                            generatedOrderIds.add(r.id);
                        }
                    });
                });
            } catch (bErr) {
                console.error("Error fetching barcode status in GetSupplierCreatedWarehouseOrders:", bErr.message);
            }
        }

        // =========================================================
        // FINAL RESPONSE
        // =========================================================

        const result = rows.map(row => ({

            id:
                row.id,

            supplier_id:
                row.supplier_id,

            warehouse_id:
                row.warehouse_id,

            client_id:
                row.client_id,

            order_id:
                row.order_id,

            batch_id:
                row.batch_id,

            batch_number:
                row.batch_number || "",

            warehouse_name:
                row.warehouse_name,

            warehouse_number:
                row.warehouse_number,

            order_number:
                row.order_number,

            destination_country:
                row.destination_country,

            destination_country_name:
                row.destination_country_name,

            collection_from_name:
                row.collection_country_name,

            collection_from:
                row.collection_from,

            warehouse_order_id:
                row.warehouse_order_id,

            courier_waybill_ref:
                row.courier_waybill_ref,

            dispatch_date:
                row.dispatch_date,

            date_received:
                row.date_received,

            days_in_warehouse:
                row.days_in_warehouse,

            tracking_started_at:
                row.tracking_started_at || null,

            warehouse_item_status:
                row.warehouse_item_status ||
                "In Store",

            order_track_status:
                row.order_track_status ||
                null,

            batch_track_status:
                row.batch_track_status ||
                null,

            customer_name:
                row.customer_name,

            customer_ref:
                row.customer_ref,

            box_marking:
                row.box_marking,

            goods_description:
                row.goods_description,

            package_type:
                row.package_type,

            hazardous:
                row.hazardous,

            hazard_description:
                row.hazard_description,

            total_packages:
                row.total_packages,

            total_cbm:
                row.total_cbm,

            total_weight:
                row.total_weight,

            package_comment:
                row.package_comment,

            damaged_goods:
                row.damaged_goods,

            damaged_pkg_qty:
                row.damaged_pkg_qty,

            damage_comment:
                row.damage_comment,

            supplier_company:
                row.supplier_company,

            supplier_person:
                row.supplier_person,

            supplier_contact:
                row.supplier_contact,

            supplier_address:
                row.supplier_address,

            supplier_name:
                row.supplier_name,

            warehouse_collect:
                row.warehouse_collect,

            costs_to_collect:
                row.costs_to_collect,

            warehouse_storage:
                row.warehouse_storage,

            warehouse_cost:
                row.warehouse_cost,

            handling_required:
                row.handling_required,

            handling_cost:
                row.handling_cost,

            warehouse_dispatch:
                row.warehouse_dispatch,

            cost_to_dispatch:
                row.cost_to_dispatch,

            warehouse_comment:
                row.warehouse_comment,

            created_at:
                row.created_at,

            move_to_adminWarhouse:
                row.move_to_adminWarhouse,

            files:
                fileMap.get(row.id) || [],

            barcode_status:
                generatedOrderIds.has(row.id)
                    ? "generated"
                    : "not_generated"

        }));

        // =========================================================
        // RESPONSE
        // =========================================================
        // IMPORTANT:
        // Response structure is unchanged.
        // =========================================================

        return res.status(200).json({

            success: true,

            total,

            page: pageNo,

            limit: pageSize,

            data: result

        });

    } catch (err) {

        console.error(
            "GetSupplierCreatedWarehouseOrders Error:",
            err
        );

        return res.status(500).json({

            success: false,

            message:
                err.message

        });
    }
};

const addSupplierWarehouseProduct = async (req, res) => {
    try {
        const {
            supplier_warehouse_id,
            product_description,
            hazardous,
            date_received,
            package_type,
            packages,
            dimension,
            weight,

            warehouse_ref,
            freight,
            groupage_batch_ref,

            supplier,
            warehouse_receipt_number,
            tracking_number,
            date_dispatched,

            supplier_address,

            warehouse_collect,
            costs_to_collect,
            port_of_loading,

            warehouse_dispatch,
            warehouse_cost,
            cost_to_dispatch,

            waybill_ref,

            supplier_email,
            supplier_contact,

            added_by
        } = req.body;

        // Validation
        if (!supplier_warehouse_id) {
            return res.status(400).json({
                success: false,
                message: "supplier_warehouse_id required"
            });
        }

        // Pictures handling (req.files array from multer)
        let picturesArray = [];
        if (req.files && req.files.length > 0) {
            if (req.files.length > 4) {
                return res.status(400).json({
                    success: false,
                    message: "Maximum 4 pictures allowed"
                });
            }
            // Filename ya relative path store karein
            picturesArray = req.files.map(file => file.filename);
        }

        const picturesData = picturesArray.length > 0 ? JSON.stringify(picturesArray) : null;

        const sql = `
            INSERT INTO supplier_warehouse_products (
                supplier_warehouse_id,
                product_description, hazardous, date_received,
                package_type, packages, dimension, weight,

                warehouse_ref, freight, groupage_batch_ref,

                supplier, warehouse_receipt_number,
                tracking_number, date_dispatched,

                supplier_address,

                warehouse_collect, costs_to_collect,
                port_of_loading,

                warehouse_dispatch, warehouse_cost, cost_to_dispatch,

                waybill_ref,
                supplier_email, supplier_contact,

                added_by,
                pictures
            )
            VALUES (?,?,?,?,?,?,?,?,
                    ?,?,?,
                    ?,?,?,?,
                    ?,
                    ?,?,?,
                    ?,?,?,
                    ?,?,?,
                    ?,
                    ?)
        `;

        const values = [
            supplier_warehouse_id,

            product_description || null,
            hazardous || 0,
            date_received || null,

            package_type || null,
            packages || 0,
            dimension || null,
            weight || 0,

            warehouse_ref || null,
            freight || null,
            groupage_batch_ref || null,

            supplier || null,
            warehouse_receipt_number || null,
            tracking_number || null,
            date_dispatched || null,

            supplier_address || null,

            warehouse_collect || 0,
            costs_to_collect || 0,
            port_of_loading || null,

            warehouse_dispatch || 0,
            warehouse_cost || 0,
            cost_to_dispatch || 0,

            waybill_ref || null,
            supplier_email || null,
            supplier_contact || null,

            added_by || 1,
            picturesData
        ];

        con.query(sql, values, (err, result) => {
            if (err) {
                console.error(err);
                return res.status(500).json({
                    success: false,
                    message: "Insert failed"
                });
            }

            return res.status(200).json({
                success: true,
                message: "Supplier warehouse product added",
                id: result.insertId,
                pictures: picturesArray
            });
        });

    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};

const updateSupplierWarehouseProduct = async (req, res) => {
    try {
        const {
            id, // product id (IMPORTANT)
            product_description,
            hazardous,
            date_received,
            package_type,
            packages,
            dimension,
            weight,

            warehouse_ref,
            freight,
            groupage_batch_ref,

            supplier,
            warehouse_receipt_number,
            tracking_number,
            date_dispatched,

            supplier_address,

            warehouse_collect,
            costs_to_collect,
            port_of_loading,

            warehouse_dispatch,
            warehouse_cost,
            cost_to_dispatch,

            waybill_ref,

            supplier_email,
            supplier_contact,

            added_by
        } = req.body;

        // Validation
        if (!id) {
            return res.status(400).json({
                success: false,
                message: "Product id required"
            });
        }

        // Check karein new pictures upload hui hain ya nahi
        const hasNewPictures = req.files && req.files.length > 0;

        if (hasNewPictures && req.files.length > 4) {
            // Agar 4 se zyada images aayi hain to uploaded files ko server se delete karein
            req.files.forEach(file => {
                const filePath = path.join('uploads/warehouse_products', file.filename);
                if (fs.existsSync(filePath)) {
                    fs.unlinkSync(filePath);
                }
            });

            return res.status(400).json({
                success: false,
                message: "Maximum 4 pictures allowed"
            });
        }

        // Database se current product ki purani pictures fetch karein
        const getOldSql = `SELECT pictures FROM supplier_warehouse_products WHERE id = ?`;
        con.query(getOldSql, [id], (fetchErr, rows) => {
            if (fetchErr) {
                console.error(fetchErr);
                return res.status(500).json({
                    success: false,
                    message: "Database fetch error"
                });
            }

            if (rows.length === 0) {
                return res.status(404).json({
                    success: false,
                    message: "Product not found"
                });
            }

            let newPicturesData = rows[0].pictures; // By default purani pictures hi rahengi

            // Agar user ne nayi pictures upload ki hain
            if (hasNewPictures) {
                // 1. Purani pictures ko server folder se delete karein
                if (rows[0].pictures) {
                    try {
                        const oldImagesList = JSON.parse(rows[0].pictures);
                        if (Array.isArray(oldImagesList)) {
                            oldImagesList.forEach(fileName => {
                                const oldFilePath = path.join('uploads/warehouse_products', fileName);
                                if (fs.existsSync(oldFilePath)) {
                                    fs.unlinkSync(oldFilePath);
                                }
                            });
                        }
                    } catch (parseError) {
                        console.error("Error in Deleting Previous Images:", parseError);
                    }
                }

                // 2. Nayi images ka array prepare karein
                const newFilesArray = req.files.map(file => file.filename);
                newPicturesData = JSON.stringify(newFilesArray);
            }

            // Update Query
            const sql = `
                UPDATE supplier_warehouse_products SET
                    product_description=?,
                    hazardous=?,
                    date_received=?,

                    package_type=?,
                    packages=?,
                    dimension=?,
                    weight=?,

                    warehouse_ref=?,
                    freight=?,
                    groupage_batch_ref=?,

                    supplier=?,
                    warehouse_receipt_number=?,
                    tracking_number=?,
                    date_dispatched=?,

                    supplier_address=?,

                    warehouse_collect=?,
                    costs_to_collect=?,
                    port_of_loading=?,

                    warehouse_dispatch=?,
                    warehouse_cost=?,
                    cost_to_dispatch=?,

                    waybill_ref=?,
                    supplier_email=?,
                    supplier_contact=?,

                    added_by=?,
                    pictures=?

                WHERE id=?
            `;

            const values = [
                product_description || null,
                hazardous || 0,
                date_received || null,

                package_type || null,
                packages || 0,
                dimension || null,
                weight || 0,

                warehouse_ref || null,
                freight || null,
                groupage_batch_ref || null,

                supplier || null,
                warehouse_receipt_number || null,
                tracking_number || null,
                date_dispatched || null,

                supplier_address || null,

                warehouse_collect || 0,
                costs_to_collect || 0,
                port_of_loading || null,

                warehouse_dispatch || 0,
                warehouse_cost || 0,
                cost_to_dispatch || 0,

                waybill_ref || null,
                supplier_email || null,
                supplier_contact || null,

                added_by || 1,
                newPicturesData,

                id // WHERE condition
            ];

            con.query(sql, values, (err, result) => {
                if (err) {
                    console.error(err);
                    return res.status(500).json({
                        success: false,
                        message: "Update failed"
                    });
                }

                return res.status(200).json({
                    success: true,
                    message: "Supplier warehouse product updated successfully",
                    pictures: hasNewPictures ? JSON.parse(newPicturesData) : undefined
                });
            });
        });

    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};

const getSupplierWarehouseProducts = async (req, res) => {
    try {
        const { supplier_warehouse_id } = req.query;

        if (!supplier_warehouse_id) {
            return res.status(400).json({
                success: false,
                message: "supplier_warehouse_id required"
            });
        }

        const sql = `
            SELECT 
                id,
                supplier_warehouse_id,

                product_description,
                hazardous,
                date_received,
                package_type,
                packages,
                dimension,
                weight,

                warehouse_ref,
                freight,
                groupage_batch_ref,

                supplier,
                warehouse_receipt_number,
                tracking_number,
                date_dispatched,

                supplier_address,

                warehouse_collect,
                costs_to_collect,
                port_of_loading,

                warehouse_dispatch,
                warehouse_cost,
                cost_to_dispatch,

                waybill_ref,
                supplier_email,
                supplier_contact,

                added_by,
                pictures,
                created_at

            FROM supplier_warehouse_products
            WHERE supplier_warehouse_id = ?
            ORDER BY id DESC
        `;

        con.query(sql, [supplier_warehouse_id], (err, rows) => {
            if (err) {
                console.error(err);
                return res.status(500).json({
                    success: false,
                    message: "Fetch failed"
                });
            }

            const formattedData = rows.map(item => {
                let parsedPictures = [];
                if (item.pictures) {
                    try {
                        const parsed = JSON.parse(item.pictures);
                        // Har image filename ke aage product_pictures/ lagayein
                        parsedPictures = (Array.isArray(parsed) ? parsed : []).map(img => `product_pictures/${img}`);
                    } catch (e) {
                        parsedPictures = [];
                    }
                }
                return {
                    ...item,
                    pictures: parsedPictures
                };
            });

            return res.status(200).json({
                success: true,
                total: formattedData.length,
                data: formattedData
            });
        });

    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};

const getSupplierWarehouses = async (req, res) => {
    try {

        const suppId = req.query.supplier_id || req.body.supplier_id || (req.user && req.user.id);

        let whereClause = `WHERE 1=1`;
        let queryParams = [];

        // Supplier filter: Check if supplier has assigned warehouses in tbl_supplier_facilities
        if (suppId) {
            const assignedWh = await new Promise((resolve) => {
                con.query(
                    "SELECT facility_id FROM tbl_supplier_facilities WHERE supplier_id = ? AND facility_type = 'warehouse'",
                    [suppId],
                    (err, rows) => resolve(rows ? rows.map(r => r.facility_id) : [])
                );
            });

            if (assignedWh.length > 0) {
                whereClause += ` AND w.id IN (?)`;
                queryParams.push(assignedWh);
            } else {
                whereClause += ` AND (w.supplier_id = ? OR w.supplier_id IS NULL)`;
                queryParams.push(suppId);
            }
        }

        // MAIN QUERY (NO PAGINATION)
        const query = `
            SELECT 
                w.id,
                w.warehouse_name,
                w.warehouse_number,
                w.country,
                c.name AS country_name

            FROM warehouse_tbl w

            LEFT JOIN countries c 
                ON c.id = w.country

            ${whereClause}

            ORDER BY w.warehouse_name ASC
        `;

        const rows = await new Promise((resolve, reject) => {
            con.query(query, queryParams, (err, rows) => {
                if (err) return reject(err);
                resolve(rows);
            });
        });

        return res.status(200).json({
            success: true,
            data: rows
        });

    } catch (err) {
        return res.status(500).json({
            success: false,
            message: err.message
        });
    }
};

const GetNotificationSupplier = async (req, res) => {
    try {
        const { supplier_id } = req.body;

        if (!supplier_id) {
            return res.status(400).send({
                success: false,
                message: "Please provide supplier id"
            });
        }

        /* ===== HELPER: STRIP HTML TAGS (CKEditor FIX) ===== */
        const stripHtml = (html) => {
            if (!html) return "";
            return html.replace(/<[^>]*>/g, '').trim();
        };

        const getNotificationsSql = `
            SELECT 
                notification_details.*, 
                notification_details.user_id AS supplier_id, 
                tbl_notifications.title, 
                tbl_notifications.description,
                tbl_notifications.document
            FROM notification_details
            INNER JOIN tbl_notifications 
                ON notification_details.notification_id = tbl_notifications.id
            WHERE notification_details.user_id = ?
              AND notification_details.user_type = 2
              AND tbl_notifications.is_deleted = ?
              AND notification_details.is_deleted = ?
            ORDER BY notification_details.created_at DESC
        `;

        con.query(getNotificationsSql, [supplier_id, 0, 0], (err, results) => {
            if (err) {
                return res.status(500).send({
                    success: false,
                    message: err.message
                });
            }

            if (!results.length) {
                return res.status(200).json({
                    success: true,
                    message: "No notification found",
                    data: [],
                    unseenCount: 0
                });
            }

            /* ===== UNSEEN COUNT LOGIC ===== */
            let unseenCount = 0;
            let foundLastSeen = false;

            for (let i = results.length - 1; i >= 0; i--) {
                const notification = results[i];

                if (notification.is_seen === 1) {
                    foundLastSeen = true;
                    unseenCount = 0;
                } else if (foundLastSeen) {
                    unseenCount++;
                }
            }

            if (!foundLastSeen) {
                unseenCount = results.length;
            }

            /* ===== FORMAT RESPONSE ===== */
            const modifiedResults = results.map(notification => ({
                ...notification,
                description: stripHtml(notification.description), // 🔥 HTML REMOVED
                document: notification.document
                    ? notification.document.split(',').map(doc => doc.trim())
                    : []
            }));

            return res.status(200).json({
                success: true,
                message: "",
                data: modifiedResults,
                unseenCount
            });
        });

    } catch (error) {
        return res.status(500).send({
            success: false,
            message: error.message
        });
    }
};

const addCustomsClearingAgent = (req, res) => {
    try {
        const { name, email, phone, address, contact, country_id } = req.body;

        if (!name || !email) {
            return res.status(400).json({
                success: false,
                message: "name and email are required"
            });
        }

        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!emailRegex.test(email)) {
            return res.status(400).json({
                success: false,
                message: "Invalid email format"
            });
        }

        const checkEmailQuery = `
            SELECT id 
            FROM tbl_customs_clearing_agents 
            WHERE email = ? AND is_deleted = 0
            LIMIT 1
        `;

        con.query(checkEmailQuery, [email], (checkErr, checkResult) => {
            if (checkErr) {
                return res.status(500).json({
                    success: false,
                    message: "Internal server error",
                    error: checkErr.message
                });
            }

            if (checkResult.length > 0) {
                return res.status(409).json({
                    success: false,
                    message: "Email already exists"
                });
            }

            const insertQuery = `
                INSERT INTO tbl_customs_clearing_agents
                (name, email, phone, address, contact_person, country_id)
                VALUES (?, ?, ?, ?, ?, ?)
            `;

            con.query(
                insertQuery,
                [name, email, phone, address, contact, country_id],
                (err, result) => {
                    if (err) {
                        return res.status(500).json({
                            success: false,
                            message: "Internal server error",
                            error: err.message
                        });
                    }

                    res.status(200).json({
                        success: true,
                        message: "Customs Clearing Agent added successfully",
                        id: result.insertId
                    });
                }
            );
        });

    } catch (error) {
        res.status(500).json({
            success: false,
            message: error.message
        });
    }
};

const getCustomsClearingAgents = async (req, res) => {
    try {
        let { search, page, limit, supplier_id } = { ...req.query, ...req.body };
        const suppId = supplier_id || (req.user && req.user.id);

        page = page ? parseInt(page) : 1;
        limit = limit ? parseInt(limit) : 10;
        const offset = (page - 1) * limit;

        let whereCondition = `WHERE cca.is_deleted = 0`;
        let searchParams = [];

        if (suppId) {
            const assignedIds = await new Promise((resolve) => {
                con.query(
                    "SELECT facility_id FROM tbl_supplier_facilities WHERE supplier_id = ? AND facility_type = 'customs_agent'",
                    [suppId],
                    (err, rows) => resolve(rows ? rows.map(r => r.facility_id) : [])
                );
            });
            if (assignedIds.length > 0) {
                whereCondition += ` AND cca.id IN (?)`;
                searchParams.push(assignedIds);
            }
        }

        if (search) {
            whereCondition += `
                AND (
                    cca.name LIKE ?
                    OR cca.email LIKE ?
                    OR cca.phone LIKE ?
                    OR cca.contact_person LIKE ?
                    OR cca.address LIKE ?
                    OR c.name LIKE ?
                )
            `;
            const searchValue = `%${search}%`;
            searchParams.push(
                searchValue,
                searchValue,
                searchValue,
                searchValue,
                searchValue,
                searchValue
            );
        }

        /* ================= COUNT QUERY ================= */
        const countQuery = `
            SELECT COUNT(*) AS total
            FROM tbl_customs_clearing_agents cca
            LEFT JOIN countries c ON cca.country_id = c.id
            ${whereCondition}
        `;

        con.query(countQuery, searchParams, (countErr, countResult) => {
            if (countErr) {
                return res.status(500).json({
                    success: false,
                    message: "Internal server error",
                    error: countErr.message
                });
            }

            const totalRecords = countResult[0].total;
            const totalPages = Math.ceil(totalRecords / limit);

            /* ================= DATA QUERY ================= */
            const dataQuery = `
                SELECT
                    cca.id,
                    cca.name,
                    cca.email,
                    cca.phone,
                    cca.address,
                    cca.contact_person AS contact,
                    cca.country_id,
                    c.name AS country_name,
                    cca.created_at
                FROM tbl_customs_clearing_agents cca
                LEFT JOIN countries c ON cca.country_id = c.id
                ${whereCondition}
                ORDER BY cca.id DESC
                LIMIT ? OFFSET ?
            `;

            con.query(
                dataQuery,
                [...searchParams, limit, offset],
                (dataErr, results) => {
                    if (dataErr) {
                        return res.status(500).json({
                            success: false,
                            message: "Internal server error",
                            error: dataErr.message
                        });
                    }

                    return res.status(200).json({
                        success: true,
                        message: "Customs Clearing Agents fetched successfully",
                        data: results,
                        total_records: totalRecords,
                        total: totalPages,
                        page: page,
                        limit: limit
                    });
                }
            );
        });

    } catch (error) {
        res.status(500).json({
            success: false,
            message: error.message
        });
    }
};

const getCustomsClearingAgentById = (req, res) => {
    try {
        const { id } = req.body;

        if (!id) {
            return res.status(400).json({
                success: false,
                message: "id is required"
            });
        }

        const query = `
            SELECT
            cca.*,
            c.name AS country_name
            FROM tbl_customs_clearing_agents cca
            LEFT JOIN countries c ON cca.country_id = c.id
            WHERE cca.id = ? AND cca.is_deleted = 0
        `;

        con.query(query, [id], (err, results) => {
            if (err) {
                return res.status(500).json({
                    success: false,
                    message: "Internal server error",
                    error: err.message
                });
            }

            res.status(200).json({
                success: true,
                data: results
            });
        });

    } catch (error) {
        res.status(500).json({
            success: false,
            message: error.message
        });
    }
};

const updateCustomsClearingAgent = (req, res) => {
    try {
        const { id, name, email, phone, address, contact, country_id } = req.body;
        console.log(req.body);
        if (!id || !name) {
            return res.status(400).json({
                success: false,
                message: "id and name are required"
            });
        }

        const query = `
            UPDATE tbl_customs_clearing_agents
            SET 
                name = ?,
                email = ?,
                phone = ?,
                address = ?,
                contact_person = ?,
                country_id = ?
            WHERE id = ? AND is_deleted = 0
        `;

        con.query(
            query,
            [name, email, phone, address, contact, country_id, id],
            (err, result) => {
                if (err) {
                    return res.status(500).json({
                        success: false,
                        message: "Internal server error",
                        error: err.message
                    });
                }

                res.status(200).json({
                    success: true,
                    message: "Customs Clearing Agent updated successfully"
                });
            }
        );

    } catch (error) {
        res.status(500).json({
            success: false,
            message: error.message
        });
    }
};

const deleteCustomsClearingAgent = (req, res) => {
    try {
        const { id } = req.body;

        if (!id) {
            return res.status(400).json({
                success: false,
                message: "id is required"
            });
        }

        const query = `
            UPDATE tbl_customs_clearing_agents
            SET is_deleted = 1
            WHERE id = ?
        `;

        con.query(query, [id], (err) => {
            if (err) {
                return res.status(500).json({
                    success: false,
                    message: "Internal server error",
                    error: err.message
                });
            }

            res.status(200).json({
                success: true,
                message: "Customs Clearing Agent deleted successfully"
            });
        });

    } catch (error) {
        res.status(500).json({
            success: false,
            message: error.message
        });
    }
};

// ================= Freight Forwarder ================= //

const addFreightForwarder = (req, res) => {
    try {
        const { name, email, phone, address, contact, country_id } = req.body;

        if (!name || !email) {
            return res.status(400).json({
                success: false,
                message: "name and email are required"
            });
        }

        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!emailRegex.test(email)) {
            return res.status(400).json({
                success: false,
                message: "Invalid email format"
            });
        }

        const checkEmail = `
            SELECT id FROM tbl_freight_forwarders
            WHERE email = ? AND is_deleted = 0 LIMIT 1
        `;

        con.query(checkEmail, [email], (e1, r1) => {
            if (e1) {
                return res.status(500).json({
                    success: false,
                    message: "Internal server error",
                    error: e1.message
                });
            }

            if (r1.length) {
                return res.status(409).json({
                    success: false,
                    message: "Email already exists"
                });
            }

            const insertQ = `
                INSERT INTO tbl_freight_forwarders
                (name, email, phone, address, contact_person, country_id)
                VALUES (?, ?, ?, ?, ?, ?)
            `;

            con.query(
                insertQ,
                [name, email, phone, address, contact, country_id],
                (e2, r2) => {
                    if (e2) {
                        return res.status(500).json({
                            success: false,
                            message: "Internal server error",
                            error: e2.message
                        });
                    }

                    res.status(200).json({
                        success: true,
                        message: "Freight Forwarder added successfully",
                        id: r2.insertId
                    });
                }
            );
        });

    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
};

const getFreightForwarders = async (req, res) => {
    try {
        let { search, page, limit, supplier_id } = { ...req.query, ...req.body };
        const suppId = supplier_id || (req.user && req.user.id);

        page = page ? parseInt(page) : 1;
        limit = limit ? parseInt(limit) : 10;
        const offset = (page - 1) * limit;

        let whereCond = `WHERE ff.is_deleted = 0`;
        let params = [];

        if (suppId) {
            const assignedIds = await new Promise((resolve) => {
                con.query(
                    "SELECT facility_id FROM tbl_supplier_facilities WHERE supplier_id = ? AND facility_type = 'freight_forwarder'",
                    [suppId],
                    (err, rows) => resolve(rows ? rows.map(r => r.facility_id) : [])
                );
            });
            if (assignedIds.length > 0) {
                whereCond += ` AND ff.id IN (?)`;
                params.push(assignedIds);
            }
        }

        if (search) {
            whereCond += `
                AND (
                    ff.name LIKE ?
                    OR ff.email LIKE ?
                    OR ff.phone LIKE ?
                    OR ff.contact_person LIKE ?
                    OR ff.address LIKE ?
                    OR c.name LIKE ?
                )
            `;
            const s = `%${search}%`;
            params.push(s, s, s, s, s, s);
        }

        const countQ = `
            SELECT COUNT(*) AS total
            FROM tbl_freight_forwarders ff
            LEFT JOIN countries c ON ff.country_id = c.id
            ${whereCond}
        `;

        con.query(countQ, params, (e1, r1) => {
            if (e1) {
                return res.status(500).json({
                    success: false,
                    message: "Internal server error",
                    error: e1.message
                });
            }

            const totalRecords = r1[0].total;
            const totalPages = Math.ceil(totalRecords / limit);

            const dataQ = `
                SELECT
                    ff.id,
                    ff.name,
                    ff.email,
                    ff.phone,
                    ff.address,
                    ff.contact_person AS contact,
                    ff.country_id,
                    c.name AS country_name,
                    ff.created_at
                FROM tbl_freight_forwarders ff
                LEFT JOIN countries c ON ff.country_id = c.id
                ${whereCond}
                ORDER BY ff.id DESC
                LIMIT ? OFFSET ?
            `;

            con.query(dataQ, [...params, limit, offset], (e2, rows) => {
                if (e2) {
                    return res.status(500).json({
                        success: false,
                        message: "Internal server error",
                        error: e2.message
                    });
                }

                res.status(200).json({
                    success: true,
                    message: "Freight Forwarders fetched successfully",
                    data: rows,
                    total_records: totalRecords,
                    total: totalPages,
                    page,
                    limit
                });
            });
        });

    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
};

const getFreightForwarderById = (req, res) => {
    try {
        const { id } = req.body;

        if (!id) {
            return res.status(400).json({ success: false, message: "id is required" });
        }

        const q = `
            SELECT
                ff.*,
                c.name AS country_name
            FROM tbl_freight_forwarders ff
            LEFT JOIN countries c ON ff.country_id = c.id
            WHERE ff.id = ? AND ff.is_deleted = 0
        `;

        con.query(q, [id], (e, r) => {
            if (e) {
                return res.status(500).json({
                    success: false,
                    message: "Internal server error",
                    error: e.message
                });
            }

            res.status(200).json({
                success: true,
                data: r.length ? r[0] : null
            });
        });

    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
};

const updateFreightForwarder = (req, res) => {
    try {
        const { id, name, email, phone, address, contact, country_id } = req.body;

        if (!id || !name || !email) {
            return res.status(400).json({
                success: false,
                message: "id, name and email are required"
            });
        }

        const q = `
            UPDATE tbl_freight_forwarders
            SET
                name = ?,
                email = ?,
                phone = ?,
                address = ?,
                contact_person = ?,
                country_id = ?
            WHERE id = ? AND is_deleted = 0
        `;

        con.query(
            q,
            [name, email, phone, address, contact, country_id, id],
            (e) => {
                if (e) {
                    return res.status(500).json({
                        success: false,
                        message: "Internal server error",
                        error: e.message
                    });
                }

                res.status(200).json({
                    success: true,
                    message: "Freight Forwarder updated successfully"
                });
            }
        );

    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
};

const deleteFreightForwarder = (req, res) => {
    try {
        const { id } = req.body;

        if (!id) {
            return res.status(400).json({ success: false, message: "id is required" });
        }

        const q = `
            UPDATE tbl_freight_forwarders
            SET is_deleted = 1
            WHERE id = ?
        `;

        con.query(q, [id], (e) => {
            if (e) {
                return res.status(500).json({
                    success: false,
                    message: "Internal server error",
                    error: e.message
                });
            }

            res.status(200).json({
                success: true,
                message: "Freight Forwarder deleted successfully"
            });
        });

    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
};


// ============================= Shipping Line ======================= //

const addGroupageHandler = (req, res) => {
    try {
        const { name, email, phone, address, contact, country_id } = req.body;

        if (!name || !email) {
            return res.status(400).json({
                success: false,
                message: "name and email are required"
            });
        }

        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!emailRegex.test(email)) {
            return res.status(400).json({
                success: false,
                message: "Invalid email format"
            });
        }

        const checkEmail = `
            SELECT id FROM tbl_groupage_handlers
            WHERE email = ? AND is_deleted = 0
            LIMIT 1
        `;

        con.query(checkEmail, [email], (e1, r1) => {
            if (e1) {
                return res.status(500).json({
                    success: false,
                    message: "Internal server error",
                    error: e1.message
                });
            }

            if (r1.length > 0) {
                return res.status(409).json({
                    success: false,
                    message: "Email already exists"
                });
            }

            const insertQ = `
                INSERT INTO tbl_groupage_handlers
                (name, email, phone, address, contact_person, country_id)
                VALUES (?, ?, ?, ?, ?, ?)
            `;

            con.query(
                insertQ,
                [name, email, phone, address, contact, country_id],
                (e2, r2) => {
                    if (e2) {
                        return res.status(500).json({
                            success: false,
                            message: "Internal server error",
                            error: e2.message
                        });
                    }

                    res.status(200).json({
                        success: true,
                        message: "Groupage Handler added successfully",
                        id: r2.insertId
                    });
                }
            );
        });

    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
};

const getGroupageHandlers = async (req, res) => {
    try {
        let { search, page, limit, supplier_id } = { ...req.query, ...req.body };
        const suppId = supplier_id || (req.user && req.user.id);

        page = page ? parseInt(page) : 1;
        limit = limit ? parseInt(limit) : 10;
        const offset = (page - 1) * limit;

        let whereCond = `WHERE gh.is_deleted = 0`;
        let params = [];

        if (suppId) {
            const assignedIds = await new Promise((resolve) => {
                con.query(
                    "SELECT facility_id FROM tbl_supplier_facilities WHERE supplier_id = ? AND facility_type = 'groupage_handler'",
                    [suppId],
                    (err, rows) => resolve(rows ? rows.map(r => r.facility_id) : [])
                );
            });
            if (assignedIds.length > 0) {
                whereCond += ` AND gh.id IN (?)`;
                params.push(assignedIds);
            }
        }

        if (search) {
            whereCond += `
                AND (
                    gh.name LIKE ?
                    OR gh.email LIKE ?
                    OR gh.phone LIKE ?
                    OR gh.contact_person LIKE ?
                    OR gh.address LIKE ?
                    OR c.name LIKE ?
                )
            `;
            const s = `%${search}%`;
            params.push(s, s, s, s, s, s);
        }

        const countQ = `
            SELECT COUNT(*) AS total
            FROM tbl_groupage_handlers gh
            LEFT JOIN countries c ON gh.country_id = c.id
            ${whereCond}
        `;

        con.query(countQ, params, (e1, r1) => {
            if (e1) {
                return res.status(500).json({
                    success: false,
                    message: "Internal server error",
                    error: e1.message
                });
            }

            const totalRecords = r1[0].total;
            const totalPages = Math.ceil(totalRecords / limit);

            const dataQ = `
                SELECT
                    gh.id,
                    gh.name,
                    gh.email,
                    gh.phone,
                    gh.address,
                    gh.contact_person AS contact,
                    gh.country_id,
                    c.name AS country_name,
                    gh.created_at
                FROM tbl_groupage_handlers gh
                LEFT JOIN countries c ON gh.country_id = c.id
                ${whereCond}
                ORDER BY gh.id DESC
                LIMIT ? OFFSET ?
            `;

            con.query(dataQ, [...params, limit, offset], (e2, rows) => {
                if (e2) {
                    return res.status(500).json({
                        success: false,
                        message: "Internal server error",
                        error: e2.message
                    });
                }

                res.status(200).json({
                    success: true,
                    message: "Groupage Handler fetched successfully",
                    data: rows,
                    total_records: totalRecords,
                    total: totalPages,
                    page,
                    limit
                });
            });
        });

    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
};

const getGroupageHandlerById = (req, res) => {
    try {
        const { id } = req.body;

        if (!id) {
            return res.status(400).json({
                success: false,
                message: "id is required"
            });
        }

        const q = `
            SELECT
                sl.*,
                c.name AS country_name
            FROM tbl_groupage_handlers sl
            LEFT JOIN countries c ON sl.country_id = c.id
            WHERE sl.id = ? AND sl.is_deleted = 0
        `;

        con.query(q, [id], (e, r) => {
            if (e) {
                return res.status(500).json({
                    success: false,
                    message: "Internal server error",
                    error: e.message
                });
            }

            res.status(200).json({
                success: true,
                data: r
            });
        });

    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
};

const updateGroupageHandler = (req, res) => {
    try {
        const { id, name, email, phone, address, contact, country_id } = req.body;

        if (!id || !name || !email) {
            return res.status(400).json({
                success: false,
                message: "id, name and email are required"
            });
        }

        const q = `
            UPDATE tbl_groupage_handlers
            SET
                name = ?,
                email = ?,
                phone = ?,
                address = ?,
                contact_person = ?,
                country_id = ?
            WHERE id = ? AND is_deleted = 0
        `;

        con.query(
            q,
            [name, email, phone, address, contact, country_id, id],
            (e) => {
                if (e) {
                    return res.status(500).json({
                        success: false,
                        message: "Internal server error",
                        error: e.message
                    });
                }

                res.status(200).json({
                    success: true,
                    message: "Groupage Handler updated successfully"
                });
            }
        );

    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
};

const deleteGroupageHandler = (req, res) => {
    try {
        const { id } = req.body;

        if (!id) {
            return res.status(400).json({
                success: false,
                message: "id is required"
            });
        }

        const q = `
            UPDATE tbl_groupage_handlers
            SET is_deleted = 1
            WHERE id = ?
        `;

        con.query(q, [id], (e) => {
            if (e) {
                return res.status(500).json({
                    success: false,
                    message: "Internal server error",
                    error: e.message
                });
            }

            res.status(200).json({
                success: true,
                message: "Groupage Handler deleted successfully"
            });
        });

    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
};

// =================== Transporter ================== //

const addTransporter = (req, res) => {
    try {
        const { name, email, phone, address, contact, country_id } = req.body;

        if (!name || !email) {
            return res.status(400).json({
                success: false,
                message: "name and email are required"
            });
        }

        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!emailRegex.test(email)) {
            return res.status(400).json({
                success: false,
                message: "Invalid email format"
            });
        }

        const checkEmail = `
            SELECT id FROM tbl_transporters
            WHERE email = ? AND is_deleted = 0
            LIMIT 1
        `;

        con.query(checkEmail, [email], (e1, r1) => {
            if (e1) {
                return res.status(500).json({
                    success: false,
                    message: "Internal server error",
                    error: e1.message
                });
            }

            if (r1.length > 0) {
                return res.status(409).json({
                    success: false,
                    message: "Email already exists"
                });
            }

            const insertQ = `
                INSERT INTO tbl_transporters
                (name, email, phone, address, contact_person, country_id)
                VALUES (?, ?, ?, ?, ?, ?)
            `;

            con.query(
                insertQ,
                [name, email, phone, address, contact, country_id],
                (e2, r2) => {
                    if (e2) {
                        return res.status(500).json({
                            success: false,
                            message: "Internal server error",
                            error: e2.message
                        });
                    }

                    res.status(200).json({
                        success: true,
                        message: "Transporter added successfully",
                        id: r2.insertId
                    });
                }
            );
        });

    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
};

const getTransporters = async (req, res) => {
    try {
        let { search, page, limit, supplier_id } = { ...req.query, ...req.body };
        const suppId = supplier_id || (req.user && req.user.id);

        page = page ? parseInt(page) : 1;
        limit = limit ? parseInt(limit) : 10;
        const offset = (page - 1) * limit;

        let whereCond = `WHERE t.is_deleted = 0`;
        let params = [];

        if (suppId) {
            const assignedIds = await new Promise((resolve) => {
                con.query(
                    "SELECT facility_id FROM tbl_supplier_facilities WHERE supplier_id = ? AND facility_type = 'transporter'",
                    [suppId],
                    (err, rows) => resolve(rows ? rows.map(r => r.facility_id) : [])
                );
            });
            if (assignedIds.length > 0) {
                whereCond += ` AND t.id IN (?)`;
                params.push(assignedIds);
            }
        }

        if (search) {
            whereCond += `
                AND (
                    t.name LIKE ?
                    OR t.email LIKE ?
                    OR t.phone LIKE ?
                    OR t.contact_person LIKE ?
                    OR t.address LIKE ?
                    OR c.name LIKE ?
                )
            `;
            const s = `%${search}%`;
            params.push(s, s, s, s, s, s);
        }

        const countQ = `
            SELECT COUNT(*) AS total
            FROM tbl_transporters t
            LEFT JOIN countries c ON t.country_id = c.id
            ${whereCond}
        `;

        con.query(countQ, params, (e1, r1) => {
            if (e1) {
                return res.status(500).json({
                    success: false,
                    message: "Internal server error",
                    error: e1.message
                });
            }

            const totalRecords = r1[0].total;
            const totalPages = Math.ceil(totalRecords / limit);

            const dataQ = `
                SELECT
                    t.id,
                    t.name,
                    t.email,
                    t.phone,
                    t.address,
                    t.contact_person AS contact,
                    t.country_id,
                    c.name AS country_name,
                    t.created_at
                FROM tbl_transporters t
                LEFT JOIN countries c ON t.country_id = c.id
                ${whereCond}
                ORDER BY t.id DESC
                LIMIT ? OFFSET ?
            `;

            con.query(dataQ, [...params, limit, offset], (e2, rows) => {
                if (e2) {
                    return res.status(500).json({
                        success: false,
                        message: "Internal server error",
                        error: e2.message
                    });
                }

                res.status(200).json({
                    success: true,
                    message: "Transporters fetched successfully",
                    data: rows,
                    total_records: totalRecords,
                    total: totalPages,
                    page,
                    limit
                });
            });
        });

    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
};

const getTransporterById = (req, res) => {
    try {
        const { id } = req.body;

        if (!id) {
            return res.status(400).json({
                success: false,
                message: "id is required"
            });
        }

        const q = `
            SELECT
                t.*,
                c.name AS country_name
            FROM tbl_transporters t
            LEFT JOIN countries c ON t.country_id = c.id
            WHERE t.id = ? AND t.is_deleted = 0
        `;

        con.query(q, [id], (e, r) => {
            if (e) {
                return res.status(500).json({
                    success: false,
                    message: "Internal server error",
                    error: e.message
                });
            }

            res.status(200).json({
                success: true,
                data: r.length ? r[0] : null
            });
        });

    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
};

const updateTransporter = (req, res) => {
    try {
        const { id, name, email, phone, address, contact, country_id } = req.body;

        if (!id || !name || !email) {
            return res.status(400).json({
                success: false,
                message: "id, name and email are required"
            });
        }

        const q = `
            UPDATE tbl_transporters
            SET
                name = ?,
                email = ?,
                phone = ?,
                address = ?,
                contact_person = ?,
                country_id = ?
            WHERE id = ? AND is_deleted = 0
        `;

        con.query(
            q,
            [name, email, phone, address, contact, country_id, id],
            (e) => {
                if (e) {
                    return res.status(500).json({
                        success: false,
                        message: "Internal server error",
                        error: e.message
                    });
                }

                if (q.affectedRows === 0) {
                    return res.status(404).json({
                        success: false,
                        message: "Transporter not found"
                    });
                }

                res.status(200).json({
                    success: true,
                    message: "Transporter updated successfully"
                });
            }
        );

    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
};

const deleteTransporter = (req, res) => {
    try {
        const { id } = req.body;

        if (!id) {
            return res.status(400).json({
                success: false,
                message: "id is required"
            });
        }

        const q = `
            UPDATE tbl_transporters
            SET is_deleted = 1
            WHERE id = ?
        `;

        con.query(q, [id], (e) => {
            if (e) {
                return res.status(500).json({
                    success: false,
                    message: "Internal server error",
                    error: e.message
                });
            }

            res.status(200).json({
                success: true,
                message: "Transporter deleted successfully"
            });
        });

    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
};

// ==================================== Supplier Facility Access Management ====================================== //

/**
 * Get all available facilities grouped by category (for Admin to populate selection options)
 * GET /getAllFacilitiesForAssignment OR POST /getAllFacilitiesForAssignment
 */
const getAllFacilitiesForAssignment = async (req, res) => {
    try {
        const [warehouses, customsAgents, freightForwarders, groupageHandlers, transporters] = await Promise.all([
            new Promise((resolve) => {
                con.query(
                    `SELECT w.id, w.warehouse_name as name, w.warehouse_number, w.town, w.country, c.name as country_name 
                     FROM warehouse_tbl w 
                     LEFT JOIN countries c ON c.id = w.country 
                     WHERE w.warehouse_name IS NOT NULL AND w.warehouse_name != '' 
                     ORDER BY w.warehouse_name ASC`,
                    (err, rows) => resolve(rows || [])
                );
            }),
            new Promise((resolve) => {
                con.query(
                    `SELECT cca.id, cca.name, cca.contact_person, cca.email, cca.phone, cca.country_id, c.name as country_name 
                     FROM tbl_customs_clearing_agents cca 
                     LEFT JOIN countries c ON c.id = cca.country_id 
                     WHERE cca.is_deleted = 0 
                     ORDER BY cca.name ASC`,
                    (err, rows) => resolve(rows || [])
                );
            }),
            new Promise((resolve) => {
                con.query(
                    `SELECT ff.id, ff.name, ff.contact_person, ff.email, ff.phone, ff.country_id, c.name as country_name 
                     FROM tbl_freight_forwarders ff 
                     LEFT JOIN countries c ON c.id = ff.country_id 
                     WHERE ff.is_deleted = 0 
                     ORDER BY ff.name ASC`,
                    (err, rows) => resolve(rows || [])
                );
            }),
            new Promise((resolve) => {
                con.query(
                    `SELECT gh.id, gh.name, gh.contact_person, gh.email, gh.phone, gh.country_id, c.name as country_name 
                     FROM tbl_groupage_handlers gh 
                     LEFT JOIN countries c ON c.id = gh.country_id 
                     WHERE gh.is_deleted = 0 
                     ORDER BY gh.name ASC`,
                    (err, rows) => resolve(rows || [])
                );
            }),
            new Promise((resolve) => {
                con.query(
                    `SELECT t.id, t.name, t.contact_person, t.email, t.phone, t.country_id, c.name as country_name 
                     FROM tbl_transporters t 
                     LEFT JOIN countries c ON c.id = t.country_id 
                     WHERE t.is_deleted = 0 
                     ORDER BY t.name ASC`,
                    (err, rows) => resolve(rows || [])
                );
            })
        ]);

        return res.status(200).json({
            success: true,
            facilities: {
                warehouses,
                customs_agents: customsAgents,
                freight_forwarders: freightForwarders,
                groupage_handlers: groupageHandlers,
                transporters
            }
        });
    } catch (err) {
        return res.status(500).json({
            success: false,
            message: "Failed to fetch facilities for assignment",
            error: err.message
        });
    }
};

/**
 * Get facilities assigned to a specific supplier
 * POST /getSupplierAssignedFacilities OR GET /getSupplierAssignedFacilities
 */
const getSupplierAssignedFacilities = async (req, res) => {
    try {
        const reqData = { ...req.query, ...req.body, ...req.params };
        const supplierId = parseInt(reqData.supplier_id || reqData.id, 10);

        if (!supplierId || isNaN(supplierId)) {
            return res.status(400).json({
                success: false,
                message: "Valid supplier_id is required"
            });
        }

        const assignedRows = await new Promise((resolve, reject) => {
            con.query(
                `SELECT id, supplier_id, facility_type, facility_id, created_at 
                 FROM tbl_supplier_facilities 
                 WHERE supplier_id = ? 
                 ORDER BY facility_type ASC, facility_id ASC`,
                [supplierId],
                (err, rows) => (err ? reject(err) : resolve(rows || []))
            );
        });

        const assignedIds = {
            warehouses: [],
            customs_agents: [],
            freight_forwarders: [],
            groupage_handlers: [],
            transporters: []
        };

        assignedRows.forEach(r => {
            if (r.facility_type === 'warehouse') assignedIds.warehouses.push(r.facility_id);
            else if (r.facility_type === 'customs_agent') assignedIds.customs_agents.push(r.facility_id);
            else if (r.facility_type === 'freight_forwarder') assignedIds.freight_forwarders.push(r.facility_id);
            else if (r.facility_type === 'groupage_handler') assignedIds.groupage_handlers.push(r.facility_id);
            else if (r.facility_type === 'transporter') assignedIds.transporters.push(r.facility_id);
        });

        // Fetch detailed objects for assigned facilities
        const [warehouses, customsAgents, freightForwarders, groupageHandlers, transporters] = await Promise.all([
            assignedIds.warehouses.length > 0 ? new Promise(res => {
                con.query(
                    `SELECT w.id, w.warehouse_name as name, w.warehouse_number, w.town, w.country, c.name as country_name 
                     FROM warehouse_tbl w 
                     LEFT JOIN countries c ON c.id = w.country 
                     WHERE w.id IN (?) 
                     ORDER BY w.warehouse_name ASC`,
                    [assignedIds.warehouses],
                    (e, r) => res(r || [])
                );
            }) : Promise.resolve([]),

            assignedIds.customs_agents.length > 0 ? new Promise(res => {
                con.query(
                    `SELECT cca.id, cca.name, cca.contact_person, cca.email, cca.phone, c.name as country_name 
                     FROM tbl_customs_clearing_agents cca 
                     LEFT JOIN countries c ON c.id = cca.country_id 
                     WHERE cca.id IN (?) AND cca.is_deleted = 0 
                     ORDER BY cca.name ASC`,
                    [assignedIds.customs_agents],
                    (e, r) => res(r || [])
                );
            }) : Promise.resolve([]),

            assignedIds.freight_forwarders.length > 0 ? new Promise(res => {
                con.query(
                    `SELECT ff.id, ff.name, ff.contact_person, ff.email, ff.phone, c.name as country_name 
                     FROM tbl_freight_forwarders ff 
                     LEFT JOIN countries c ON c.id = ff.country_id 
                     WHERE ff.id IN (?) AND ff.is_deleted = 0 
                     ORDER BY ff.name ASC`,
                    [assignedIds.freight_forwarders],
                    (e, r) => res(r || [])
                );
            }) : Promise.resolve([]),

            assignedIds.groupage_handlers.length > 0 ? new Promise(res => {
                con.query(
                    `SELECT gh.id, gh.name, gh.contact_person, gh.email, gh.phone, c.name as country_name 
                     FROM tbl_groupage_handlers gh 
                     LEFT JOIN countries c ON c.id = gh.country_id 
                     WHERE gh.id IN (?) AND gh.is_deleted = 0 
                     ORDER BY gh.name ASC`,
                    [assignedIds.groupage_handlers],
                    (e, r) => res(r || [])
                );
            }) : Promise.resolve([]),

            assignedIds.transporters.length > 0 ? new Promise(res => {
                con.query(
                    `SELECT t.id, t.name, t.contact_person, t.email, t.phone, c.name as country_name 
                     FROM tbl_transporters t 
                     LEFT JOIN countries c ON c.id = t.country_id 
                     WHERE t.id IN (?) AND t.is_deleted = 0 
                     ORDER BY t.name ASC`,
                    [assignedIds.transporters],
                    (e, r) => res(r || [])
                );
            }) : Promise.resolve([])
        ]);

        return res.status(200).json({
            success: true,
            supplier_id: supplierId,
            assigned_ids: assignedIds,
            facilities: {
                warehouses,
                customs_agents: customsAgents,
                freight_forwarders: freightForwarders,
                groupage_handlers: groupageHandlers,
                transporters
            }
        });
    } catch (err) {
        return res.status(500).json({
            success: false,
            message: "Failed to fetch assigned facilities",
            error: err.message
        });
    }
};

/**
 * Assign / Update facilities for a supplier
 * POST /assignSupplierFacilities
 */
const assignSupplierFacilities = async (req, res) => {
    try {
        const {
            supplier_id,
            warehouses,
            warehouse_ids,
            customs_agents,
            customs_agent_ids,
            freight_forwarders,
            freight_forwarder_ids,
            groupage_handlers,
            groupage_handler_ids,
            transporters,
            transporter_ids,
            facility_type,
            facility_ids
        } = req.body;

        const supplierId = parseInt(supplier_id, 10);
        if (!supplierId || isNaN(supplierId)) {
            return res.status(400).json({
                success: false,
                message: "Valid supplier_id is required"
            });
        }

        // Verify supplier exists
        const supplierExists = await new Promise((resolve) => {
            con.query("SELECT id FROM tbl_suppliers WHERE id = ? AND is_deleted = 0 LIMIT 1", [supplierId], (err, rows) => resolve(rows && rows.length > 0));
        });

        if (!supplierExists) {
            return res.status(404).json({
                success: false,
                message: "Supplier not found"
            });
        }

        const parseIdList = (input) => {
            if (!input) return [];
            if (Array.isArray(input)) return input.map(x => parseInt(x, 10)).filter(x => !isNaN(x) && x > 0);
            if (typeof input === 'string') return input.split(',').map(x => parseInt(x.trim(), 10)).filter(x => !isNaN(x) && x > 0);
            const num = parseInt(input, 10);
            return (!isNaN(num) && num > 0) ? [num] : [];
        };

        // If updating a single facility_type specifically:
        if (facility_type) {
            const validTypes = ['warehouse', 'customs_agent', 'freight_forwarder', 'groupage_handler', 'transporter'];
            if (!validTypes.includes(facility_type)) {
                return res.status(400).json({
                    success: false,
                    message: "facility_type must be warehouse, customs_agent, freight_forwarder, groupage_handler, or transporter"
                });
            }

            const idsToAssign = parseIdList(facility_ids);

            await new Promise((resolve, reject) => {
                con.query(
                    "DELETE FROM tbl_supplier_facilities WHERE supplier_id = ? AND facility_type = ?",
                    [supplierId, facility_type],
                    (err) => (err ? reject(err) : resolve())
                );
            });

            if (idsToAssign.length > 0) {
                const insertValues = idsToAssign.map(fid => [supplierId, facility_type, fid]);
                await new Promise((resolve, reject) => {
                    con.query(
                        "INSERT INTO tbl_supplier_facilities (supplier_id, facility_type, facility_id) VALUES ?",
                        [insertValues],
                        (err) => (err ? reject(err) : resolve())
                    );
                });
            }

            return res.status(200).json({
                success: true,
                message: `Facilities for ${facility_type} updated successfully`,
                supplier_id: supplierId,
                facility_type: facility_type,
                assigned_count: idsToAssign.length
            });
        }

        // Full update across all 5 facility types:
        const whList = parseIdList(warehouses || warehouse_ids);
        const ccaList = parseIdList(customs_agents || customs_agent_ids);
        const ffList = parseIdList(freight_forwarders || freight_forwarder_ids);
        const ghList = parseIdList(groupage_handlers || groupage_handler_ids);
        const tList = parseIdList(transporters || transporter_ids);

        // Delete existing mappings
        await new Promise((resolve, reject) => {
            con.query("DELETE FROM tbl_supplier_facilities WHERE supplier_id = ?", [supplierId], (err) => (err ? reject(err) : resolve()));
        });

        const insertValues = [];
        whList.forEach(id => insertValues.push([supplierId, 'warehouse', id]));
        ccaList.forEach(id => insertValues.push([supplierId, 'customs_agent', id]));
        ffList.forEach(id => insertValues.push([supplierId, 'freight_forwarder', id]));
        ghList.forEach(id => insertValues.push([supplierId, 'groupage_handler', id]));
        tList.forEach(id => insertValues.push([supplierId, 'transporter', id]));

        if (insertValues.length > 0) {
            await new Promise((resolve, reject) => {
                con.query(
                    "INSERT INTO tbl_supplier_facilities (supplier_id, facility_type, facility_id) VALUES ?",
                    [insertValues],
                    (err) => (err ? reject(err) : resolve())
                );
            });
        }

        return res.status(200).json({
            success: true,
            message: "Supplier facility rights updated successfully",
            supplier_id: supplierId,
            assigned_counts: {
                warehouses: whList.length,
                customs_agents: ccaList.length,
                freight_forwarders: ffList.length,
                groupage_handlers: ghList.length,
                transporters: tList.length,
                total: insertValues.length
            }
        });
    } catch (err) {
        return res.status(500).json({
            success: false,
            message: "Failed to assign supplier facilities",
            error: err.message
        });
    }
};

const AddTask = (req, res) => {

    const { title, description, priority, task_for_type, task_for_id, created_by } = req.body;

    if (!title || !priority || !task_for_type || !created_by) {
        return res.status(400).send({
            success: false,
            message: "title, priority, task_for_type, created_by required"
        });
    }

    const validPriority = ['Low', 'Medium', 'High'];
    if (!validPriority.includes(priority)) {
        return res.status(400).send({
            success: false,
            message: "Invalid priority"
        });
    }

    const validTaskTypes = ['self', 'supplier', 'staff'];
    if (!validTaskTypes.includes(task_for_type)) {
        return res.status(400).send({
            success: false,
            message: "Invalid task_for_type"
        });
    }

    if (task_for_type !== 'self' && !task_for_id) {
        return res.status(400).send({
            success: false,
            message: "task_for_id required"
        });
    }

    const insertData = {
        title,
        description,
        priority,
        task_for_type,
        task_for_id: task_for_type === 'self' ? null : task_for_id,
        created_by
    };

    con.query(
        "INSERT INTO tbl_tasks SET ?",
        insertData,
        (err, result) => {

            if (err) {
                return res.status(500).send({
                    success: false,
                    message: err.message
                });
            }

            res.status(200).send({
                success: true,
                message: "Task added successfully",
                task_id: result.insertId
            });
        }
    );
};

const staffTaskList = (req, res) => {

    const { staff_id, search, page = 1, limit = 10 } = req.body;

    const offset = (page - 1) * limit;

    let condition = `
        WHERE t.task_for_type = 'staff'
        AND t.task_for_id = ?
    `;

    let params = [staff_id];

    if (search) {
        condition += `
            AND (
                t.title LIKE ?
                OR t.description LIKE ?
                OR t.priority LIKE ?
            )
        `;
        const s = `%${search}%`;
        params.push(s, s, s);
    }

    const countQuery = `
        SELECT COUNT(*) as total
        FROM tbl_tasks t
        ${condition}
    `;

    con.query(countQuery, params, (err, countRows) => {

        if (err) return res.status(500).send({ success: false, message: err.message });

        const total = countRows[0].total;

        const dataQuery = `
            SELECT 
                t.id,
                t.title,
                t.description,
                t.priority,
                t.created_at,
                u.full_name as created_by_name
            FROM tbl_tasks t
            LEFT JOIN tbl_users u ON u.id = t.created_by
            ${condition}
            ORDER BY t.created_at DESC
            LIMIT ? OFFSET ?
        `;

        con.query(
            dataQuery,
            [...params, Number(limit), Number(offset)],
            (err, rows) => {

                if (err) {
                    return res.status(500).send({
                        success: false,
                        message: err.message
                    });
                }

                res.send({
                    success: true,
                    total,
                    page: Number(page),
                    limit: Number(limit),
                    data: rows
                });

            }
        );

    });

};

const supplierTaskList = (req, res) => {

    const { supplier_id, search, page = 1, limit = 10 } = req.body;

    const offset = (page - 1) * limit;

    let condition = `
        WHERE t.task_for_type = 'supplier'
        AND t.task_for_id = ?
    `;

    let params = [supplier_id];

    if (search) {
        condition += `
            AND (
                t.title LIKE ?
                OR t.description LIKE ?
                OR t.priority LIKE ?
            )
        `;
        const s = `%${search}%`;
        params.push(s, s, s);
    }

    const countQuery = `
        SELECT COUNT(*) as total
        FROM tbl_tasks t
        ${condition}
    `;

    con.query(countQuery, params, (err, countRows) => {

        if (err) return res.status(500).send({ success: false, message: err.message });

        const total = countRows[0].total;

        const dataQuery = `
            SELECT 
                t.id,
                t.title,
                t.description,
                t.priority,
                t.created_at,
                u.full_name as created_by_name
            FROM tbl_tasks t
            LEFT JOIN tbl_users u ON u.id = t.created_by
            ${condition}
            ORDER BY t.created_at DESC
            LIMIT ? OFFSET ?
        `;

        con.query(
            dataQuery,
            [...params, Number(limit), Number(offset)],
            (err, rows) => {

                if (err) {
                    return res.status(500).send({
                        success: false,
                        message: err.message
                    });
                }

                res.send({
                    success: true,
                    total,
                    page: Number(page),
                    limit: Number(limit),
                    data: rows
                });

            }
        );

    });

};

const adminTaskList = (req, res) => {

    const { search, page = 1, limit = 10 } = req.body;

    const offset = (page - 1) * limit;

    let condition = `WHERE 1=1`;
    let params = [];

    if (search) {
        condition += `
            AND (
                t.title LIKE ?
                OR t.description LIKE ?
                OR t.priority LIKE ?
                OR s.name LIKE ?
                OR staff.full_name LIKE ?
            )
        `;
        const s = `%${search}%`;
        params.push(s, s, s, s, s);
    }

    const countQuery = `
        SELECT COUNT(*) as total
        FROM tbl_tasks t
        LEFT JOIN tbl_suppliers s 
            ON s.id = t.task_for_id AND t.task_for_type='supplier'
        LEFT JOIN tbl_users staff 
            ON staff.id = t.task_for_id AND t.task_for_type='staff'
        ${condition}
    `;

    con.query(countQuery, params, (err, countRows) => {

        if (err) return res.status(500).send({ success: false, message: err.message });

        const total = countRows[0].total;

        const dataQuery = `
            SELECT 
                t.id,
                t.title,
                t.description,
                t.priority,
                t.task_for_type,
                s.name as supplier_name,
                staff.full_name as staff_name,
                t.created_at
            FROM tbl_tasks t
            LEFT JOIN tbl_suppliers s 
                ON s.id = t.task_for_id AND t.task_for_type='supplier'
            LEFT JOIN tbl_users staff 
                ON staff.id = t.task_for_id AND t.task_for_type='staff'
            ${condition}
            ORDER BY t.created_at DESC
            LIMIT ? OFFSET ?
        `;

        con.query(
            dataQuery,
            [...params, Number(limit), Number(offset)],
            (err, rows) => {

                if (err) {
                    return res.status(500).send({
                        success: false,
                        message: err.message
                    });
                }

                res.send({
                    success: true,
                    total,
                    page: Number(page),
                    limit: Number(limit),
                    data: rows
                });

            }
        );

    });

};


// later
/* const adminProcessSupplierWarehouse = (req, res) => {
    try {

        const {
            supplier_warehouse_id,
            client_id,
            create_new_order,   // 1 = yes, 0 = no
            order_id,           // required if no
            batch_id,
            added_by
        } = req.body;

        if (!supplier_warehouse_id) {
            return res.status(400).json({
                success: false,
                message: "supplier_warehouse_id required"
            });
        }

        // =========================
        // GET SUPPLIER WAREHOUSE DATA
        // =========================

        con.query(
            `SELECT * FROM supplier_warehouse_orders WHERE id=?`,
            [supplier_warehouse_id],
            (err, rows) => {

                if (err) {
                    console.error(err);
                    return res.status(500).json({ success: false, message: "DB error" });
                }

                if (!rows.length) {
                    return res.status(404).json({
                        success: false,
                        message: "Record not found"
                    });
                }

                const data = rows[0];

                // =========================
                // CASE 1: CREATE NEW ORDER
                // =========================

                if (Number(create_new_order) === 1) {

                    con.query(
                        `INSERT INTO tbl_orders
                        (goods_description, dimensions, weight, warehouse_status, cartons, CBM,
                        collection_from, delivery_to, client_name, supplier_id, freight_type, added_by)
                        VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
                        [
                            data.goods_description || null,
                            data.total_cbm || null,
                            data.total_weight || null,
                            1,
                            data.total_packages || 0,
                            data.total_cbm || null,
                            data.collection_from || 0,
                            data.destination_country || 0,
                            data.customer_name || null,
                            data.supplier_id || 0,
                            null,
                            added_by || 1
                        ],
                        (err, orderResult) => {

                            if (err) {
                                console.error(err);
                                return res.status(500).json({
                                    success: false,
                                    message: "Order create failed"
                                });
                            }

                            const newOrderId = orderResult.insertId;

                            // =========================
                            // CREATE WAREHOUSE ASSIGN
                            // =========================

                            con.query(
                                `INSERT INTO warehouse_assign_order
                                (order_id, warehouse_status, supplier_id,
                                courier_waybill_ref, date_entry_created, dispatched_date, days_in_warehouse,
                                warehouse_comment, customer_ref, box_marking, package_type, hazardous,
                                total_packeges, hazard_description, package_comment,
                                damage_goods, damaged_pkg_qty, damage_comment,
                                supplier_company, supplier_person, supplier_address,
                                warehouse_order_id, warehouse_collect, costs_to_collect,
                                warehouse_storage, warehouse_cost, handling_required, handling_cost,
                                warehouse_dispatch, cost_to_dispatch, added_by)
                                VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
                                [
                                    newOrderId,
                                    1,
                                    data.supplier_id,

                                    data.courier_waybill_ref,
                                    data.date_entry_created,
                                    data.dispatch_date,
                                    data.days_in_warehouse,

                                    data.warehouse_comment,
                                    data.customer_ref,
                                    data.box_marking,
                                    data.package_type,
                                    data.hazardous,

                                    data.total_packages,
                                    data.hazard_description,
                                    data.package_comment,

                                    data.damaged_goods,
                                    data.damaged_pkg_qty,
                                    data.damage_comment,

                                    data.supplier_company,
                                    data.supplier_person,
                                    data.supplier_address,

                                    data.warehouse_order_id,
                                    data.warehouse_collect,
                                    data.costs_to_collect,

                                    data.warehouse_storage,
                                    data.warehouse_cost,
                                    data.handling_required,
                                    data.handling_cost,

                                    data.warehouse_dispatch,
                                    data.cost_to_dispatch,
                                    added_by || 1
                                ],
                                (err, warehouseResult) => {

                                    if (err) {
                                        console.error(err);
                                        return res.status(500).json({
                                            success: false,
                                            message: "Warehouse assign failed"
                                        });
                                    }

                                    const warehouseId = warehouseResult.insertId;

                                    // =========================
                                    // UPDATE SUPPLIER TABLE
                                    // =========================

                                    con.query(
                                        `UPDATE supplier_warehouse_orders 
                                        SET client_id=?, order_id=?, warehouse_id=?, batch_id=?
                                        WHERE id=?`,
                                        [
                                            client_id || null,
                                            newOrderId,
                                            warehouseId,
                                            batch_id || 0,
                                            supplier_warehouse_id
                                        ]
                                    );

                                    return res.status(200).json({
                                        success: true,
                                        message: "Order created & linked",
                                        order_id: newOrderId,
                                        warehouse_id: warehouseId
                                    });

                                }
                            );

                        }
                    );

                } else {

                    // =========================
                    // CASE 2: USE EXISTING ORDER
                    // =========================

                    if (!order_id) {
                        return res.status(400).json({
                            success: false,
                            message: "order_id required when not creating new"
                        });
                    }

                    con.query(
                        `UPDATE supplier_warehouse_orders 
                        SET client_id=?, order_id=?, batch_id=?
                        WHERE id=?`,
                        [
                            client_id || null,
                            order_id,
                            batch_id || 0,
                            supplier_warehouse_id
                        ],
                        (err) => {

                            if (err) {
                                console.error(err);
                                return res.status(500).json({
                                    success: false,
                                    message: "Update failed"
                                });
                            }

                            return res.status(200).json({
                                success: true,
                                message: "Linked to existing order"
                            });

                        }
                    );

                }

            }
        );

    } catch (error) {

        return res.status(500).json({
            success: false,
            message: error.message
        });

    }
}; */

const adminUpdateSupplierWarehouse = (req, res) => {
    try {

        const {
            supplier_warehouse_id,
            client_id,
            order_id,
            batch_id,
            customer_ref,
            order_action   // 1 = create new, 2 = existing
        } = req.body;

        if (!supplier_warehouse_id) {
            return res.status(400).json({
                success: false,
                message: "supplier_warehouse_id required"
            });
        }

        //  Validation based on admin decision
        if (order_action?.toLowerCase() === "no" && !order_id) {
            return res.status(400).json({
                success: false,
                message: "order_id is required when selecting an existing order"
            });
        }

        const sql = `
            UPDATE supplier_warehouse_orders SET
                client_id = ?,
                order_id = ?,
                batch_id = ?,
                customer_ref = ?,
                order_action = ?
            WHERE id = ?
        `;

        const values = [
            client_id || null,
            order_id || null,
            batch_id || null,
            customer_ref || null,   // fixed (was 1, now null)
            order_action || null,
            supplier_warehouse_id
        ];

        con.query(sql, values, (err) => {

            if (err) {
                console.error(err);
                return res.status(500).json({
                    success: false,
                    message: "Update failed"
                });
            }

            return res.status(200).json({
                success: true,
                message: "Supplier warehouse order updated successfully"
            });

        });

    } catch (error) {

        return res.status(500).json({
            success: false,
            message: error.message
        });

    }
};

// const MoveSupplierWarehouseOrder = (req, res) => {
//     try {
//         const { supplier_warehouse_id, user_id } = req.body;

//         if (!supplier_warehouse_id) {
//             return res.status(400).json({
//                 success: false,
//                 message: "supplier_warehouse_id required"
//             });
//         }

//         // =========================
//         // GET SUPPLIER ORDER
//         // =========================

//         con.query(
//             `SELECT * FROM supplier_warehouse_orders WHERE id=?`,
//             [supplier_warehouse_id],
//             (err, rows) => {

//                 if (err) return res.status(500).json({ success: false, message: "DB error" });

//                 if (!rows.length) {
//                     return res.status(404).json({
//                         success: false,
//                         message: "Record not found"
//                     });
//                 }

//                 const data = rows[0];

//                 // =========================
//                 // IF EXISTING ORDER → SKIP
//                 // =========================

//                 if (data.order_action?.toLowerCase() === "no") {
//                     // return res.status(200).json({
//                     //     success: true,
//                     //     message: "Already linked with existing order"
//                     // });

//                      con.query(
//                                     `SELECT * FROM supplier_warehouse_products WHERE supplier_warehouse_id=?`,
//                                     [supplier_warehouse_id],
//                                     (err, products) => {

//                                         if (products && products.length) {

//                                             const values = products.map(p => [
//                                                 data.client_id || null,
//                                                 data.order_id,
//                                                 supplier_warehouse_id,
//                                                 p.product_description,
//                                                 p.hazardous,
//                                                 p.date_received,
//                                                 p.package_type,
//                                                 p.packages,
//                                                 p.dimension,
//                                                 p.weight,
//                                                 p.warehouse_ref,
//                                                 p.freight,
//                                                 p.groupage_batch_ref,
//                                                 p.supplier,
//                                                 p.warehouse_receipt_number,
//                                                 p.tracking_number,
//                                                 p.date_dispatched,
//                                                 p.supplier_address,
//                                                 p.supplier_email,
//                                                 p.supplier_contact,
//                                                 p.warehouse_collect,
//                                                 p.costs_to_collect,
//                                                 p.port_of_loading,
//                                                 p.warehouse_dispatch,
//                                                 p.warehouse_cost,
//                                                 p.cost_to_dispatch,
//                                                 p.waybill_ref,
//                                                 user_id
//                                             ]);

//                                             con.query(
//                                                 `INSERT INTO warehouse_products
//                                                 (user_id, order_id, warehouse_order_id, product_description, Hazardous,
//                                                 date_received, package_type, packages, dimension, weight,
//                                                 warehouse_ref, freight, groupage_batch_ref, supplier,
//                                                 warehouse_receipt_number, tracking_number, date_dspatched,
//                                                 supplier_address, supplier_Email, Supplier_Contact,
//                                                 warehouse_collect, costs_to_collect, port_of_loading,
//                                                 warehouse_dispatch, warehouse_cost, cost_to_dispatch,
//                                                 waybill_ref, added_by)
//                                                 VALUES ?`,
//                                                 [values]
//                                             );
//                                         }
//                                     })
//                 }

//                 // =========================
//                 // CREATE ORDER
//                 // =========================

//                 con.query(
//                     `INSERT INTO tbl_orders
//                     (goods_description, dimensions, weight, warehouse_status, cartons, CBM,
//                     collection_from, delivery_to, client_name, supplier_id, freight_type, added_by)
//                     VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
//                     [
//                         data.goods_description,
//                         data.total_cbm,
//                         data.total_weight,
//                         1,
//                         data.total_packages,
//                         data.total_cbm,
//                         data.collection_from,
//                         data.destination_country,
//                         data.customer_name,
//                         data.supplier_id,
//                         null,
//                         user_id
//                     ],
//                     (err, orderResult) => {

//                         if (err) return res.status(500).json({ success: false, message: "Order failed" });

//                         const order_id = orderResult.insertId;

//                         // =========================
//                         // CREATE WAREHOUSE
//                         // =========================

//                         con.query(
//                             `INSERT INTO warehouse_assign_order
//                             (order_id, warehouse_status, supplier_id,
//                             courier_waybill_ref, date_entry_created, dispatched_date, days_in_warehouse,
//                             warehouse_comment, customer_ref, box_marking, package_type, hazardous,
//                             total_packeges, hazard_description, package_comment,
//                             damage_goods, damaged_pkg_qty, damage_comment,
//                             supplier_company, supplier_person, supplier_address,
//                             warehouse_order_id, warehouse_collect, costs_to_collect,
//                             warehouse_storage, warehouse_cost, handling_required, handling_cost,
//                             warehouse_dispatch, cost_to_dispatch, added_by)
//                             VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
//                             [
//                                 order_id,
//                                 1,
//                                 data.supplier_id,
//                                 data.courier_waybill_ref,
//                                 data.date_entry_created,
//                                 data.dispatch_date,
//                                 data.days_in_warehouse,

//                                 data.warehouse_comment,
//                                 data.customer_ref,
//                                 data.box_marking,
//                                 data.package_type,
//                                 data.hazardous,

//                                 data.total_packages,
//                                 data.hazard_description,
//                                 data.package_comment,

//                                 data.damaged_goods,
//                                 data.damaged_pkg_qty,
//                                 data.damage_comment,

//                                 data.supplier_company,
//                                 data.supplier_person,
//                                 data.supplier_address,

//                                 data.warehouse_order_id,
//                                 data.warehouse_collect,
//                                 data.costs_to_collect,

//                                 data.warehouse_storage,
//                                 data.warehouse_cost,
//                                 data.handling_required,
//                                 data.handling_cost,

//                                 data.warehouse_dispatch,
//                                 data.cost_to_dispatch,
//                                user_id
//                             ],
//                             (err, warehouseResult) => {

//                                 if (err) return res.status(500).json({ success: false, message: "Warehouse failed" });

//                                 const warehouseId = warehouseResult.insertId;

//                                 // =========================
//                                 // GENERATE WAREHOUSE NUMBER
//                                 // =========================

//                                 const year = new Date().getFullYear();
//                                 const warehouseNumber = `WH-${year}-${String(warehouseId).padStart(5, "0")}`;

//                                 con.query(
//                                     `UPDATE warehouse_assign_order SET warehouse_number=? WHERE id=?`,
//                                     [warehouseNumber, warehouseId]
//                                 );

//                                 // =========================
//                                 // 🔥 MOVE PRODUCTS
//                                 // =========================

//                                 con.query(
//                                     `SELECT * FROM supplier_warehouse_products WHERE supplier_warehouse_id=?`,
//                                     [supplier_warehouse_id],
//                                     (err, products) => {

//                                         if (products && products.length) {

//                                             const values = products.map(p => [
//                                                 0,
//                                                 order_id,
//                                                 supplier_warehouse_id,
//                                                 p.product_description,
//                                                 p.hazardous,
//                                                 p.date_received,
//                                                 p.package_type,
//                                                 p.packages,
//                                                 p.dimension,
//                                                 p.weight,
//                                                 p.warehouse_ref,
//                                                 p.freight,
//                                                 p.groupage_batch_ref,
//                                                 p.supplier,
//                                                 p.warehouse_receipt_number,
//                                                 p.tracking_number,
//                                                 p.date_dispatched,
//                                                 p.supplier_address,
//                                                 p.supplier_email,
//                                                 p.supplier_contact,
//                                                 p.warehouse_collect,
//                                                 p.costs_to_collect,
//                                                 p.port_of_loading,
//                                                 p.warehouse_dispatch,
//                                                 p.warehouse_cost,
//                                                 p.cost_to_dispatch,
//                                                 p.waybill_ref,
//                                                user_id
//                                             ]);

//                                             con.query(
//                                                 `INSERT INTO warehouse_products
//                                                 (user_id, order_id, warehouse_order_id, product_description, Hazardous,
//                                                 date_received, package_type, packages, dimension, weight,
//                                                 warehouse_ref, freight, groupage_batch_ref, supplier,
//                                                 warehouse_receipt_number, tracking_number, date_dspatched,
//                                                 supplier_address, supplier_Email, Supplier_Contact,
//                                                 warehouse_collect, costs_to_collect, port_of_loading,
//                                                 warehouse_dispatch, warehouse_cost, cost_to_dispatch,
//                                                 waybill_ref, added_by)
//                                                 VALUES ?`,
//                                                 [values]
//                                             );
//                                         }

//                                         // =========================
//                                         // UPDATE SUPPLIER TABLE
//                                         // =========================

//                                         con.query(
//                                             `UPDATE supplier_warehouse_orders 
//                                             SET order_id=?, warehouse_id=? 
//                                             WHERE id=?`,
//                                             [order_id, warehouseId, supplier_warehouse_id]
//                                         );

//                                         return res.status(200).json({
//                                             success: true,
//                                             message: "Order + Warehouse + Products created",
//                                             order_id,
//                                             warehouse_id: warehouseId,
//                                             warehouse_number: warehouseNumber
//                                         });

//                                     }
//                                 );

//                             }
//                         );

//                     }
//                 );

//             }
//         );

//     } catch (error) {

//         return res.status(500).json({
//             success: false,
//             message: error.message
//         });

//     }
// };


// const MoveSupplierWarehouseOrder = (req, res) => {
//     try {
//         const { supplier_warehouse_id, user_id } = req.body;

//         if (!supplier_warehouse_id) {
//             return res.status(400).json({
//                 success: false,
//                 message: "supplier_warehouse_id required"
//             });
//         }


//         // =========================
//         // GET SUPPLIER ORDER
//         // =========================
//         con.query(
//             `SELECT * FROM supplier_warehouse_orders WHERE id=?`,
//             [supplier_warehouse_id],
//             (err, rows) => {

//                 if (err) {
//                     console.error(err);
//                     return res.status(500).json({ success: false, message: "DB error" });
//                 }

//                 if (!rows.length) {
//                     return res.status(404).json({
//                         success: false,
//                         message: "Record not found"
//                     });
//                 }

//                 if (rows[0].move_to_adminWarhouse === 1) {
//                     return res.status(404).json({
//                         success: false,
//                         message: "Already move to Admin Warehouse Order"
//                     });
//                 }

//                 con.query(
//                     `UPDATE supplier_warehouse_orders SET move_to_adminWarhouse=? WHERE id=?`,
//                     [1, supplier_warehouse_id]
//                 );

//                 const data = rows[0];

//                 //  normalize value
//                 const action = (data.order_action || "").trim().toLowerCase();

//                 // ====================================================
//                 //  CASE 1: EXISTING ORDER (order_action = NO)
//                 // ====================================================
//                 if (action === "no") {

//                     if (!data.order_id) {
//                         return res.status(400).json({
//                             success: false,
//                             message: "order_id required for existing order"
//                         });
//                     }

//                     //  STEP 1: GET WAREHOUSE ORDER ID FROM ACTUAL TABLE
//                     con.query(
//                         `SELECT id FROM warehouse_assign_order WHERE order_id=? ORDER BY id DESC LIMIT 1`,
//                         [data.order_id],
//                         (err, warehouseRows) => {

//                             if (err) {
//                                 console.error(err);
//                                 return res.status(500).json({
//                                     success: false,
//                                     message: "Warehouse fetch failed"
//                                 });
//                             }

//                             if (!warehouseRows.length) {
//                                 return res.status(400).json({
//                                     success: false,
//                                     message: "No warehouse found for this order_id"
//                                 });
//                             }

//                             const warehouseId = warehouseRows[0].id; // warehouse_order_id

//                             // =========================
//                             // MOVE FILES
//                             // =========================
//                             con.query(
//                                 `SELECT * FROM supplier_warehouse_files WHERE supplier_warehouse_id=?`,
//                                 [supplier_warehouse_id],
//                                 (err, files) => {

//                                     if (err) {
//                                         console.error("File fetch error:", err);
//                                     }

//                                     if (files && files.length) {

//                                         const fileValues = files.map(f => [
//                                             warehouseId,   // 👈 IMPORTANT (new warehouse id)
//                                             f.file_type,
//                                             f.file_name
//                                         ]);

//                                         con.query(
//                                             `INSERT INTO warehouse_files (warehouse_id, file_type, file_name)
//                  VALUES ?`,
//                                             [fileValues],
//                                             (err) => {
//                                                 if (err) {
//                                                     console.error("File insert error:", err);
//                                                 }
//                                             }
//                                         );
//                                     }
//                                 }
//                             );

//                             // =========================
//                             // GET PRODUCTS
//                             // =========================
//                             con.query(
//                                 `SELECT * FROM supplier_warehouse_products WHERE supplier_warehouse_id=?`,
//                                 [supplier_warehouse_id],
//                                 (err, products) => {

//                                     if (err) {
//                                         console.error(err);
//                                         return res.status(500).json({
//                                             success: false,
//                                             message: "Product fetch failed"
//                                         });
//                                     }

//                                     if (products.length) {

//                                         const values = products.map(p => [
//                                             data.client_id || null,
//                                             data.order_id,
//                                             warehouseId,   //  FIXED (IMPORTANT)
//                                             p.product_description,
//                                             p.hazardous,
//                                             p.date_received,
//                                             p.package_type,
//                                             p.packages,
//                                             p.dimension,
//                                             p.weight,
//                                             p.warehouse_ref,
//                                             p.freight,
//                                             p.groupage_batch_ref,
//                                             p.supplier,
//                                             p.warehouse_receipt_number,
//                                             p.tracking_number,
//                                             p.date_dispatched,
//                                             p.supplier_address,
//                                             p.supplier_email,
//                                             p.supplier_contact,
//                                             p.warehouse_collect,
//                                             p.costs_to_collect,
//                                             p.port_of_loading,
//                                             p.warehouse_dispatch,
//                                             p.warehouse_cost,
//                                             p.cost_to_dispatch,
//                                             p.waybill_ref,
//                                             user_id || 1
//                                         ]);

//                                         con.query(
//                                             `INSERT INTO warehouse_products
//                             (user_id, order_id, warehouse_order_id, product_description, Hazardous,
//                             date_received, package_type, packages, dimension, weight,
//                             warehouse_ref, freight, groupage_batch_ref, supplier,
//                             warehouse_receipt_number, tracking_number, date_dspatched,
//                             supplier_address, supplier_Email, Supplier_Contact,
//                             warehouse_collect, costs_to_collect, port_of_loading,
//                             warehouse_dispatch, warehouse_cost, cost_to_dispatch,
//                             waybill_ref, added_by)
//                             VALUES ?`,
//                                             [values],
//                                             (err) => {
//                                                 if (err) console.error("Insert product error:", err);
//                                             }
//                                         );


//                                         con.query(
//                                             `UPDATE supplier_warehouse_orders SET move_to_adminWarhouse=? WHERE id=?`,
//                                             [1, supplier_warehouse_id]
//                                         );
//                                     }

//                                     return res.status(200).json({
//                                         success: true,
//                                         message: "Products added to existing warehouse order"
//                                     });
//                                 }
//                             );
//                         }
//                     );

//                     return;
//                 }

//                 // ====================================================
//                 //  INVALID CASE
//                 // ====================================================
//                 if (action !== "yes") {
//                     return res.status(400).json({
//                         success: false,
//                         message: "Invalid order_action (must be yes or no)"
//                     });
//                 }

//                 // ====================================================
//                 //  CASE 2: CREATE NEW ORDER (order_action = YES)
//                 // ====================================================
//                 con.query(
//                     `INSERT INTO tbl_orders
//                     (client_id, goods_description, dimensions, weight, warehouse_status, cartons, CBM,
//                     collection_from, delivery_to, client_name, supplier_id, freight_type, added_by)
//                     VALUES (?, ?,?,?,?,?,?,?,?,?,?,?,?)`,
//                     [
//                         data.client_id,
//                         data.goods_description,
//                         data.total_cbm,
//                         data.total_weight,
//                         1,
//                         data.total_packages,
//                         data.total_cbm,
//                         data.collection_from,
//                         data.destination_country,
//                         data.customer_name,
//                         data.supplier_id,
//                         null,
//                         user_id || 1
//                     ],
//                     (err, orderResult) => {

//                         if (err) {
//                             console.error(err);
//                             return res.status(500).json({ success: false, message: "Order creation failed" });
//                         }

//                         const order_id = orderResult.insertId;

//                         // =========================
//                         // CREATE WAREHOUSE
//                         // =========================
//                         con.query(
//                             `INSERT INTO warehouse_assign_order
//     (order_id, warehouse_status, supplier_id,
//     courier_waybill_ref, date_entry_created, dispatched_date,
//     warehouse_comment, customer_ref, box_marking, package_type, hazardous,
//     total_packeges, hazard_description, package_comment,
//     damage_goods, damaged_pkg_qty, damage_comment,
//     supplier_company, supplier_person, supplier_address,

//     batch_id, assign_to_batch, 

//     warehouse_order_id, warehouse_collect, costs_to_collect,
//     warehouse_storage, warehouse_cost, handling_required, handling_cost,
//     warehouse_dispatch, cost_to_dispatch, added_by)

//     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,
//             ?,?,
//             ?,?,?,?,?,?,?,?,?,?)`,
//                             [
//                                 order_id,
//                                 1,
//                                 data.supplier_id,
//                                 data.courier_waybill_ref,
//                                 data.date_entry_created,
//                                 data.dispatch_date,

//                                 data.warehouse_comment,
//                                 data.customer_ref,
//                                 data.box_marking,
//                                 data.package_type,
//                                 data.hazardous,

//                                 data.total_packages,
//                                 data.hazard_description,
//                                 data.package_comment,

//                                 data.damaged_goods,
//                                 data.damaged_pkg_qty,
//                                 data.damage_comment,

//                                 data.supplier_company,
//                                 data.supplier_person,
//                                 data.supplier_address,

//                                 //  LOGIC HERE
//                                 data.batch_id || null,
//                                 data.batch_id ? 1 : 0,

//                                 data.warehouse_order_id,
//                                 data.warehouse_collect,
//                                 data.costs_to_collect,

//                                 data.warehouse_storage,
//                                 data.warehouse_cost,
//                                 data.handling_required,
//                                 data.handling_cost,

//                                 data.warehouse_dispatch,
//                                 data.cost_to_dispatch,
//                                 user_id || 1
//                             ],
//                             (err, warehouseResult) => {

//                                 if (err) {
//                                     console.error(err);
//                                     return res.status(500).json({ success: false, message: "Warehouse creation failed", error: err.message });
//                                 }

//                                 const warehouseId = warehouseResult.insertId;

//                                 // =========================
//                                 // MOVE FILES
//                                 // =========================
//                                 con.query(
//                                     `SELECT * FROM supplier_warehouse_files WHERE supplier_warehouse_id=?`,
//                                     [supplier_warehouse_id],
//                                     (err, files) => {

//                                         if (err) {
//                                             console.error("File fetch error:", err);
//                                         }

//                                         if (files && files.length) {

//                                             const fileValues = files.map(f => [
//                                                 warehouseId,   //  IMPORTANT (new warehouse id)
//                                                 f.file_type,
//                                                 f.file_name
//                                             ]);

//                                             con.query(
//                                                 `INSERT INTO warehouse_files (warehouse_id, file_type, file_name)
//                  VALUES ?`,
//                                                 [fileValues],
//                                                 (err) => {
//                                                     if (err) {
//                                                         console.error("File insert error:", err);
//                                                     }
//                                                 }
//                                             );
//                                         }
//                                     }
//                                 );

//                                 // Generate warehouse number
//                                 // const year = new Date().getFullYear();
//                                 // const warehouseNumber = `WH-${year}-${String(warehouseId).padStart(5, "0")}`;

//                                 // con.query(
//                                 //     `UPDATE warehouse_assign_order SET warehouse_number=? WHERE id=?`,
//                                 //     [warehouseNumber, warehouseId]
//                                 // );

//                                 // =========================
//                                 // MOVE PRODUCTS
//                                 // =========================
//                                 con.query(
//                                     `SELECT * FROM supplier_warehouse_products WHERE supplier_warehouse_id=?`,
//                                     [supplier_warehouse_id],
//                                     (err, products) => {

//                                         if (products && products.length) {

//                                             const values = products.map(p => [
//                                                 data.client_id || null,
//                                                 order_id,
//                                                 warehouseId,
//                                                 p.product_description,
//                                                 p.hazardous,
//                                                 p.date_received,
//                                                 p.package_type,
//                                                 p.packages,
//                                                 p.dimension,
//                                                 p.weight,
//                                                 p.warehouse_ref,
//                                                 p.freight,
//                                                 p.groupage_batch_ref,
//                                                 p.supplier,
//                                                 p.warehouse_receipt_number,
//                                                 p.tracking_number,
//                                                 p.date_dispatched,
//                                                 p.supplier_address,
//                                                 p.supplier_email,
//                                                 p.supplier_contact,
//                                                 p.warehouse_collect,
//                                                 p.costs_to_collect,
//                                                 p.port_of_loading,
//                                                 p.warehouse_dispatch,
//                                                 p.warehouse_cost,
//                                                 p.cost_to_dispatch,
//                                                 p.waybill_ref,
//                                                 user_id || 1
//                                             ]);

//                                             con.query(
//                                                 `INSERT INTO warehouse_products
//                                                 (user_id, order_id, warehouse_order_id, product_description, Hazardous,
//                                                 date_received, package_type, packages, dimension, weight,
//                                                 warehouse_ref, freight, groupage_batch_ref, supplier,
//                                                 warehouse_receipt_number, tracking_number, date_dspatched,
//                                                 supplier_address, supplier_Email, Supplier_Contact,
//                                                 warehouse_collect, costs_to_collect, port_of_loading,
//                                                 warehouse_dispatch, warehouse_cost, cost_to_dispatch,
//                                                 waybill_ref, added_by)
//                                                 VALUES ?`,
//                                                 [values]
//                                             );

//                                             con.query(
//                                                 `UPDATE supplier_warehouse_orders SET move_to_adminWarhouse=? WHERE id=?`,
//                                                 [1, supplier_warehouse_id]
//                                             );
//                                         }

//                                         // UPDATE SUPPLIER TABLE
//                                         con.query(
//                                             `UPDATE supplier_warehouse_orders 
//                                             SET order_id=?, warehouse_id=? 
//                                             WHERE id=?`,
//                                             [order_id, warehouseId, supplier_warehouse_id]
//                                         );

//                                         return res.status(200).json({
//                                             success: true,
//                                             message: "Order + Warehouse + Products created",
//                                             order_id,
//                                             warehouse_id: warehouseId
//                                         });

//                                     }
//                                 );

//                             }
//                         );

//                     }
//                 );

//             }
//         );

//     } catch (error) {
//         return res.status(500).json({
//             success: false,
//             message: error.message
//         });
//     }
// };

// const MoveSupplierWarehouseOrder = (req, res) => {
//     try {
//         const { supplier_warehouse_id, user_id } = req.body;

//         if (!supplier_warehouse_id) {
//             return res.status(400).json({
//                 success: false,
//                 message: "supplier_warehouse_id required"
//             });
//         }

//         con.beginTransaction(err => {
//             if (err) {
//                 return res.status(500).json({ success: false, message: err.message });
//             }

//             // =========================
//             // GET ORDER
//             // =========================
//             con.query(
//                 `SELECT * FROM supplier_warehouse_orders WHERE id=?`,
//                 [supplier_warehouse_id],
//                 (err, rows) => {

//                     if (err) return rollback(err);
//                     if (!rows.length) return rollbackMsg("Record not found");

//                     const data = rows[0];

//                     if (data.move_to_adminWarhouse === 1) {
//                         return rollbackMsg("Already moved");
//                     }

//                     const action = (data.order_action || "").trim().toLowerCase();

//                     // ====================================================
//                     // CASE 1: EXISTING ORDER
//                     // ====================================================
//                     if (action === "no") {

//                         if (!data.order_id) {
//                             return rollbackMsg("order_id required");
//                         }

//                         con.query(
//                             `SELECT id FROM warehouse_assign_order WHERE order_id=? ORDER BY id DESC LIMIT 1`,
//                             [data.order_id],
//                             (err, warehouseRows) => {

//                                 if (err) return rollback(err);
//                                 if (!warehouseRows.length) return rollbackMsg("No warehouse found");

//                                 const warehouseId = warehouseRows[0].id;

//                                 moveFilesAndProducts(data, warehouseId, data.order_id, () => {
//                                     success("Products added to existing warehouse");
//                                 });
//                             }
//                         );

//                         return;
//                     }

//                     // ====================================================
//                     // INVALID
//                     // ====================================================
//                     if (action !== "yes") {
//                         return rollbackMsg("Invalid order_action");
//                     }

//                     // ====================================================
//                     // CASE 2: CREATE NEW ORDER
//                     // ====================================================
//                     con.query(
//                         `INSERT INTO tbl_orders
//                     (client_id, goods_description, dimensions, weight, warehouse_status, cartons, CBM,
//                     collection_from, delivery_to, client_name, supplier_id, freight_type, added_by)
//                     VALUES (?, ?,?,?,?,?,?,?,?,?,?,?,?)`,
//                         [
//                             data.client_id,
//                             data.goods_description,
//                             data.total_cbm,
//                             data.total_weight,
//                             1,
//                             data.total_packages,
//                             data.total_cbm,
//                             data.collection_from,
//                             data.destination_country,
//                             data.customer_name,
//                             data.supplier_id,
//                             null,
//                             user_id || 1
//                         ],
//                         (err, orderResult) => {

//                             if (err) return rollback(err);

//                             const order_id = orderResult.insertId;

//                             con.query(
//                                 `INSERT INTO warehouse_assign_order
//                             (order_id, warehouse_status, supplier_id,
//                             courier_waybill_ref, date_entry_created, dispatched_date,
//                             warehouse_comment, customer_ref, box_marking, package_type, hazardous,
//                             total_packeges, hazard_description, package_comment,
//                             damage_goods, damaged_pkg_qty, damage_comment,
//                             supplier_company, supplier_person, supplier_address, supplier_contact_no,
//                             batch_id, assign_to_batch,
//                             warehouse_order_id, warehouse_collect, costs_to_collect,
//                             warehouse_storage, warehouse_cost, handling_required, handling_cost,
//                             warehouse_dispatch, cost_to_dispatch, added_by)
//                             VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,
//                                     ?,?,
//                                     ?,?,?,?,?,?,?,?,?,?,?)`,
//                                 [
//                                     order_id,
//                                     1,
//                                     data.supplier_id,
//                                     data.courier_waybill_ref,
//                                     data.date_entry_created,
//                                     data.dispatch_date,
//                                     data.warehouse_comment,
//                                     data.customer_ref,
//                                     data.box_marking,
//                                     data.package_type,
//                                     data.hazardous,
//                                     data.total_packages,
//                                     data.hazard_description,
//                                     data.package_comment,
//                                     data.damaged_goods,
//                                     data.damaged_pkg_qty,
//                                     data.damage_comment,
//                                     data.supplier_company,
//                                     data.supplier_person,
//                                     data.supplier_address,
//                                     data.supplier_contact,
//                                     data.batch_id || null,
//                                     data.batch_id ? 1 : 0,
//                                     data.warehouse_order_id,
//                                     data.warehouse_collect,
//                                     data.costs_to_collect,
//                                     data.warehouse_storage,
//                                     data.warehouse_cost,
//                                     data.handling_required,
//                                     data.handling_cost,
//                                     data.warehouse_dispatch,
//                                     data.cost_to_dispatch,
//                                     user_id || 1
//                                 ],
//                                 (err, warehouseResult) => {

//                                     if (err) return rollback(err);

//                                     const warehouseId = warehouseResult.insertId;

//                                     moveFilesAndProducts(data, warehouseId, order_id, () => {

//                                         // update supplier table
//                                         con.query(
//                                             `UPDATE supplier_warehouse_orders 
//                                          SET order_id=?, warehouse_id=? 
//                                          WHERE id=?`,
//                                             [order_id, warehouseId, supplier_warehouse_id],
//                                             (err) => {
//                                                 if (err) return rollback(err);

//                                                 success("Order + Warehouse + Products created", {
//                                                     order_id,
//                                                     warehouse_id: warehouseId
//                                                 });
//                                             }
//                                         );

//                                     });
//                                 }
//                             );
//                         }
//                     );

//                     // ====================================================
//                     // COMMON FUNCTION
//                     // ====================================================
//                     function moveFilesAndProducts(data, warehouseId, order_id, done) {

//                         // FILES
//                         con.query(
//                             `SELECT * FROM supplier_warehouse_files WHERE supplier_warehouse_id=?`,
//                             [supplier_warehouse_id],
//                             (err, files) => {

//                                 if (err) return rollback(err);

//                                 if (files.length) {
//                                     const fileValues = files.map(f => [
//                                         warehouseId,
//                                         f.file_type,
//                                         f.file_name
//                                     ]);

//                                     con.query(
//                                         `INSERT INTO warehouse_files (warehouse_id, file_type, file_name) VALUES ?`,
//                                         [fileValues],
//                                         (err) => {
//                                             if (err) return rollback(err);
//                                             moveProducts();
//                                         }
//                                     );
//                                 } else {
//                                     moveProducts();
//                                 }
//                             }
//                         );

//                         function moveProducts() {
//                             con.query(
//                                 `SELECT * FROM supplier_warehouse_products WHERE supplier_warehouse_id=?`,
//                                 [supplier_warehouse_id],
//                                 (err, products) => {

//                                     if (err) return rollback(err);

//                                     if (!products.length) {
//                                         return rollbackMsg("No products found");
//                                     }

//                                     const values = products.map(p => [
//                                         data.client_id || null,
//                                         order_id,
//                                         warehouseId,
//                                         p.product_description,
//                                         p.hazardous,
//                                         p.date_received,
//                                         p.package_type,
//                                         p.packages,
//                                         p.dimension,
//                                         p.weight,
//                                         p.warehouse_ref,
//                                         p.freight,
//                                         p.groupage_batch_ref,
//                                         p.supplier,
//                                         p.warehouse_receipt_number,
//                                         p.tracking_number,
//                                         p.date_dispatched,
//                                         p.supplier_address,
//                                         p.supplier_email,
//                                         p.supplier_contact,
//                                         p.warehouse_collect,
//                                         p.costs_to_collect,
//                                         p.port_of_loading,
//                                         p.warehouse_dispatch,
//                                         p.warehouse_cost,
//                                         p.cost_to_dispatch,
//                                         p.waybill_ref,
//                                         user_id || 1
//                                     ]);

//                                     con.query(
//                                         `INSERT INTO warehouse_products VALUES ?`,
//                                         [values],
//                                         (err) => {
//                                             if (err) return rollback(err);

//                                             done();
//                                         }
//                                     );
//                                 }
//                             );
//                         }
//                     }

//                     // ====================================================
//                     // SUCCESS
//                     // ====================================================
//                     function success(message, extra = {}) {
//                         con.query(
//                             `UPDATE supplier_warehouse_orders SET move_to_adminWarhouse=1 WHERE id=?`,
//                             [supplier_warehouse_id],
//                             (err) => {
//                                 if (err) return rollback(err);

//                                 con.commit(err => {
//                                     if (err) return rollback(err);

//                                     res.status(200).json({
//                                         success: true,
//                                         message,
//                                         ...extra
//                                     });
//                                 });
//                             }
//                         );
//                     }

//                     // ====================================================
//                     // ROLLBACK HELPERS
//                     // ====================================================
//                     function rollback(err) {
//                         console.error(err);
//                         return con.rollback(() => {
//                             res.status(500).json({
//                                 success: false,
//                                 message: err.message
//                             });
//                         });
//                     }

//                     function rollbackMsg(msg) {
//                         return con.rollback(() => {
//                             res.status(400).json({
//                                 success: false,
//                                 message: msg
//                             });
//                         });
//                     }

//                 }
//             );
//         });
//     }
//     catch (error) {
//         return res.status(500).json({
//             success: false,
//             message: error.message
//         });
//     }
// };

// const AllOrderNumbers = async (req, res) => {
//     try {
//         con.query(
//             `SELECT 
//                 o.id AS order_id, 
//                 f.freight_number AS freight_number, 
//                 CONCAT('OR000', o.id) AS order_number
//              FROM tbl_orders AS o
//              LEFT JOIN tbl_freight AS f ON o.freight_id = f.id
//              ORDER BY o.id DESC`,
//             (err, data) => {
//                 if (err) {
//                     return res.status(500).send({
//                         success: false,
//                         message: err.message
//                     });
//                 }

//                 res.status(200).send({
//                     success: true,
//                     data: data
//                 });
//             }
//         );
//     } catch (error) {
//         res.status(500).send({
//             success: false,
//             message: error.message
//         });
//     }
// };

// const AllOrderNumbers = async (req, res) => {
//     try {
//         con.query(
//             `SELECT 
//                 o.id AS order_id, 
//                 f.freight_number AS freight_number, 
//                 CONCAT('OR000', o.id) AS order_number
//              FROM tbl_orders AS o

//              INNER JOIN warehouse_assign_order AS wao 
//                 ON o.id = wao.order_id

//              LEFT JOIN tbl_freight AS f 
//                 ON o.freight_id = f.id

//              ORDER BY o.id DESC`,

//             (err, data) => {
//                 if (err) {
//                     return res.status(500).send({
//                         success: false,
//                         message: err.message
//                     });
//                 }

//                 res.status(200).send({
//                     success: true,
//                     data: data
//                 });
//             }
//         );
//     } catch (error) {
//         res.status(500).send({
//             success: false,
//             message: error.message
//         });
//     }
// };

// const AllOrderNumbers = async (req, res) => {
//     try {
//         const { client_id } = req.query; // or req.params / req.body

//         if (!client_id) {
//             return res.status(400).send({
//                 success: false,
//                 message: "Provide Client ID"
//             })
//         }

//         let query = `
//             SELECT 
//                 o.id AS order_id, 
//                 f.freight_number AS freight_number, 
//                 CONCAT('OR000', o.id) AS order_number
//             FROM tbl_orders AS o

//             INNER JOIN warehouse_assign_order AS wao 
//                 ON o.id = wao.order_id

//             LEFT JOIN tbl_freight AS f 
//                 ON o.freight_id = f.id
//         `;

//         // Apply filter only if client_id is provided
//         if (client_id) {
//             query += ` WHERE o.client_id = ?`;
//         }

//         query += ` ORDER BY o.id DESC`;

//         con.query(query, client_id ? [client_id] : [], (err, data) => {
//             if (err) {
//                 return res.status(500).send({
//                     success: false,
//                     message: err.message
//                 });
//             }

//             res.status(200).send({
//                 success: true,
//                 data: data
//             });
//         });

//     } catch (error) {
//         res.status(500).send({
//             success: false,
//             message: error.message
//         });
//     }
// };

// const AllWarehouseBatchNumbers = async (req, res) => {
//     try {
//         con.query(
//             `SELECT 
//                 b.id AS batch_id, 
//                 b.batch_number AS batch_number
//              FROM batches AS b
//              ORDER BY b.id DESC`,
//             (err, data) => {
//                 if (err) {
//                     return res.status(500).send({
//                         success: false,
//                         message: err.message
//                     });
//                 }

//                 res.status(200).send({
//                     success: true,
//                     data: data
//                 });
//             }
//         );
//     } catch (error) {
//         res.status(500).send({
//             success: false,
//             message: error.message
//         });
//     }
// };

// const MoveSupplierWarehouseOrder = (req, res) => {
//     const { supplier_warehouse_id, user_id } = req.body;

//     if (!supplier_warehouse_id) {
//         return res.status(400).json({
//             success: false,
//             message: "supplier_warehouse_id required"
//         });
//     }

//     con.query(
//         `SELECT * FROM supplier_warehouse_orders WHERE id=?`,
//         [supplier_warehouse_id],
//         (err, dataRows) => {

//             if (err) {
//                 return res.status(500).json({ success: false, message: err.message });
//             }

//             if (!dataRows.length) {
//                 return res.status(400).json({ success: false, message: "Record not found" });
//             }

//             const data = dataRows[0];

//             if (data.move_to_adminWarhouse === 1) {
//                 return res.status(400).json({ success: false, message: "Already moved" });
//             }

//             // =========================
//             // STEP 1: ORDER CHECK / CREATE
//             // =========================
//             con.query(
//                 `SELECT * FROM tbl_orders WHERE id=?`,
//                 [data.order_id],
//                 (err, orderRows) => {

//                     if (err) {
//                         return res.status(500).json({ success: false, message: err.message });
//                     }

//                     if (!orderRows.length) {

//                         con.query(
//                             `INSERT INTO tbl_orders
//                             (client_id, goods_description, dimensions, weight, warehouse_status, cartons, CBM,
//                             collection_from, delivery_to, client_name, supplier_id, freight_type, added_by)
//                             VALUES (?, ?,?,?,?,?,?,?,?,?,?,?,?)`,
//                             [
//                                 data.client_id,
//                                 data.goods_description,
//                                 data.total_cbm,
//                                 data.total_weight,
//                                 1,
//                                 data.total_packages,
//                                 data.total_cbm,
//                                 data.collection_from,
//                                 data.destination_country,
//                                 data.customer_name,
//                                 data.supplier_id,
//                                 null,
//                                 user_id || 1
//                             ],
//                             (err, orderResult) => {

//                                 if (err) {
//                                     return res.status(500).json({ success: false, message: err.message });
//                                 }

//                                 const order_id = orderResult.insertId;
//                                 handleWarehouse(order_id);
//                             }
//                         );

//                     } else {
//                         handleWarehouse(data.order_id, data);
//                     }
//                 }
//             );

//             // =========================
//             // STEP 2: WAREHOUSE CHECK / CREATE
//             // =========================
//             function handleWarehouse(order_id, data) {

//                 con.query(
//                     `SELECT id FROM warehouse_assign_order WHERE order_id=? ORDER BY id DESC LIMIT 1`,
//                     [order_id],
//                     (err, warehouseRows) => {

//                         if (err) {
//                             return res.status(500).json({ success: false, message: err.message });
//                         }

//                         if (!warehouseRows.length) {

//                             con.query(
//                                 `INSERT INTO warehouse_assign_order
//                                 (order_id, warehouse_status, supplier_id,
//                                 courier_waybill_ref, date_entry_created, dispatched_date,
//                                 warehouse_comment, customer_ref, box_marking, package_type, hazardous,
//                                 total_packeges, hazard_description, package_comment,
//                                 damage_goods, damaged_pkg_qty, damage_comment,
//                                 supplier_company, supplier_person, supplier_address, supplier_contact_no,
//                                 batch_id, assign_to_batch,
//                                 warehouse_order_id, warehouse_collect, costs_to_collect,
//                                 warehouse_storage, warehouse_cost, handling_required, handling_cost,
//                                 warehouse_dispatch, cost_to_dispatch, added_by)
//                                 VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,
//                                         ?,?,
//                                         ?,?,?,?,?,?,?,?,?,?,?)`,
//                                 [
//                                     order_id,
//                                     1,
//                                     data.supplier_id,
//                                     data.courier_waybill_ref,
//                                     data.date_entry_created,
//                                     data.dispatch_date,
//                                     data.warehouse_comment,
//                                     data.customer_ref,
//                                     data.box_marking,
//                                     data.package_type,
//                                     data.hazardous,
//                                     data.total_packages,
//                                     data.hazard_description,
//                                     data.package_comment,
//                                     data.damaged_goods,
//                                     data.damaged_pkg_qty,
//                                     data.damage_comment,
//                                     data.supplier_company,
//                                     data.supplier_person,
//                                     data.supplier_address,
//                                     data.supplier_contact,
//                                     data.batch_id || null,
//                                     data.batch_id ? 1 : 0,
//                                     data.warehouse_order_id,
//                                     data.warehouse_collect,
//                                     data.costs_to_collect,
//                                     data.warehouse_storage,
//                                     data.warehouse_cost,
//                                     data.handling_required,
//                                     data.handling_cost,
//                                     data.warehouse_dispatch,
//                                     data.cost_to_dispatch,
//                                     user_id || 1
//                                 ],
//                                 (err, warehouseResult) => {

//                                     if (err) {
//                                         return res.status(500).json({ success: false, message: err.message });
//                                     }

//                                     const warehouseId = warehouseResult.insertId;
//                                     moveFilesAndProducts(data, warehouseId, order_id);
//                                 }
//                             );

//                             con.query(`UPDATE tbl_orders SET warehouse_status=?, client_name=? WHERE id=?`,
//                                 [1, data.customer_name, order_id]
//                             );

//                         } else {

//                             const warehouseId = warehouseRows[0].id;
//                             moveFilesAndProducts(data, warehouseId, order_id);
//                         }
//                     }
//                 );
//             }

//             // =========================
//             // STEP 3: MOVE FILES + PRODUCTS
//             // =========================
//             function moveFilesAndProducts(data, warehouseId, order_id) {

//                 con.query(
//                     `SELECT * FROM supplier_warehouse_files WHERE supplier_warehouse_id=?`,
//                     [supplier_warehouse_id],
//                     (err, files) => {

//                         if (err) {
//                             return res.status(500).json({ success: false, message: err.message });
//                         }

//                         const fileValues = files.map(f => [
//                             warehouseId,
//                             f.file_type,
//                             f.file_name
//                         ]);

//                         if (fileValues.length) {
//                             con.query(
//                                 `INSERT INTO warehouse_files (warehouse_id, file_type, file_name) VALUES ?`,
//                                 [fileValues],
//                                 (err) => {
//                                     if (err) {
//                                         return res.status(500).json({ success: false, message: err.message });
//                                     }
//                                     moveProducts();
//                                 }
//                             );
//                         } else {
//                             moveProducts();
//                         }
//                     }
//                 );

//                 function moveProducts() {

//                     con.query(
//                         `SELECT * FROM supplier_warehouse_products WHERE supplier_warehouse_id=?`,
//                         [supplier_warehouse_id],
//                         (err, products) => {

//                             if (err) {
//                                 return res.status(500).json({ success: false, message: err.message });
//                             }

//                             if (!products.length) {
//                                 return res.status(400).json({
//                                     success: false,
//                                     message: "No products found"
//                                 });
//                             }

//                             // ❗ FIXED: REMOVED client_id (NOT IN YOUR TABLE)
//                             const values = products.map(p => [
//                                 data.order_id,          // user_id column (as per your OLD schema)
//                                 order_id,
//                                 warehouseId,
//                                 p.product_description,
//                                 p.hazardous,
//                                 p.date_received,
//                                 p.package_type,
//                                 p.packages,
//                                 p.dimension,
//                                 p.weight,
//                                 p.warehouse_ref,
//                                 p.freight,
//                                 p.groupage_batch_ref,
//                                 p.supplier,
//                                 p.warehouse_receipt_number,
//                                 p.tracking_number,
//                                 p.date_dispatched,
//                                 p.supplier_address,
//                                 p.supplier_email,
//                                 p.supplier_contact,
//                                 p.warehouse_collect,
//                                 p.costs_to_collect,
//                                 p.port_of_loading,
//                                 p.warehouse_dispatch,
//                                 p.warehouse_cost,
//                                 p.cost_to_dispatch,
//                                 p.waybill_ref,
//                                 user_id || 1
//                             ]);

//                             con.query(
//                                 `INSERT INTO warehouse_products
//                                 (user_id, order_id, warehouse_order_id, product_description, Hazardous,
//                                 date_received, package_type, packages, dimension, weight,
//                                 warehouse_ref, freight, groupage_batch_ref, supplier,
//                                 warehouse_receipt_number, tracking_number, date_dspatched,
//                                 supplier_address, supplier_Email, Supplier_Contact,
//                                 warehouse_collect, costs_to_collect, port_of_loading,
//                                 warehouse_dispatch, warehouse_cost, cost_to_dispatch,
//                                 waybill_ref, added_by)
//                                 VALUES ?`,
//                                 [values],
//                                 (err) => {

//                                     if (err) {
//                                         return res.status(500).json({ success: false, message: err.message });
//                                     }

//                                     con.query(
//                                         `UPDATE supplier_warehouse_orders 
//                                          SET order_id=?, admin_warehouseOrder_id=?, move_to_adminWarhouse=1 
//                                          WHERE id=?`,
//                                         [order_id, warehouseId, supplier_warehouse_id],
//                                         (err) => {

//                                             if (err) {
//                                                 return res.status(500).json({ success: false, message: err.message });
//                                             }

//                                             return res.status(200).json({
//                                                 success: true,
//                                                 message: "Order + Warehouse + Products processed successfully",
//                                                 order_id,
//                                                 warehouse_id: warehouseId
//                                             });
//                                         }
//                                     );
//                                 }
//                             );
//                         }
//                     );
//                 }
//             }
//         }
//     );
// };

// const MoveSupplierWarehouseOrder = (req, res) => {
//     try {

//         const { supplier_warehouse_id, user_id } = req.body;

//         if (!supplier_warehouse_id) {
//             return res.status(400).json({
//                 success: false,
//                 message: "supplier_warehouse_id required"
//             });
//         }

//         // =====================================================
//         // STEP 1: GET SUPPLIER WAREHOUSE ORDER
//         // =====================================================

//         con.query(
//             `SELECT * FROM supplier_warehouse_orders WHERE id=?`,
//             [supplier_warehouse_id],
//             (err, dataRows) => {

//                 if (err) {
//                     console.log("STEP 1 ERROR:", err);
//                     return res.status(500).json({
//                         success: false,
//                         message: err.message
//                     });
//                 }

//                 if (!dataRows.length) {
//                     return res.status(404).json({
//                         success: false,
//                         message: "Record not found"
//                     });
//                 }

//                 const data = dataRows[0];

//                 if (data.move_to_adminWarhouse === 1) {
//                     return res.status(400).json({
//                         success: false,
//                         message: "Already moved"
//                     });
//                 }

//                 // =====================================================
//                 // STEP 2: CHECK ORDER EXISTS
//                 // =====================================================

//                 con.query(
//                     `SELECT * FROM tbl_orders WHERE id=?`,
//                     [data.order_id],
//                     (err, orderRows) => {

//                         if (err) {
//                             console.log("ORDER CHECK ERROR:", err);
//                             return res.status(500).json({
//                                 success: false,
//                                 message: err.message
//                             });
//                         }

//                         // =====================================================
//                         // CREATE NEW ORDER
//                         // =====================================================

//                         if (!orderRows.length) {

//                             const orderSql = `
//                                 INSERT INTO tbl_orders
//                                 (
//                                     client_id,
//                                     goods_description,
//                                     dimensions,
//                                     weight,
//                                     warehouse_status,
//                                     cartons,
//                                     CBM,
//                                     collection_from,
//                                     delivery_to,
//                                     client_name,
//                                     supplier_id,
//                                     freight_type,
//                                     added_by
//                                 )
//                                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
//                             `;

//                             const orderValues = [
//                                 data.client_id,
//                                 data.goods_description,
//                                 data.total_cbm,
//                                 data.total_weight,
//                                 1,
//                                 data.total_packages,
//                                 data.total_cbm,
//                                 data.collection_from,
//                                 data.destination_country,
//                                 data.customer_name,
//                                 data.supplier_id,
//                                 null,
//                                 user_id || 1
//                             ];

//                             con.query(
//                                 orderSql,
//                                 orderValues,
//                                 (err, orderResult) => {

//                                     if (err) {
//                                         console.log("ORDER INSERT ERROR:", err);
//                                         return res.status(500).json({
//                                             success: false,
//                                             message: err.message
//                                         });
//                                     }

//                                     const order_id = orderResult.insertId;

//                                     // ✅ FIXED
//                                     handleWarehouse(order_id, data);
//                                 }
//                             );

//                         } else {

//                             handleWarehouse(data.order_id, data);
//                         }
//                     }
//                 );
//             }
//         );

//         // =====================================================
//         // STEP 3: HANDLE WAREHOUSE
//         // =====================================================

//         function handleWarehouse(order_id, data) {

//             con.query(
//                 `SELECT id FROM warehouse_assign_order WHERE order_id=? ORDER BY id DESC LIMIT 1`,
//                 [order_id],
//                 (err, warehouseRows) => {

//                     if (err) {
//                         console.log("WAREHOUSE CHECK ERROR:", err);
//                         return res.status(500).json({
//                             success: false,
//                             message: err.message
//                         });
//                     }

//                     // =====================================================
//                     // CREATE WAREHOUSE
//                     // =====================================================

//                     if (!warehouseRows.length) {

//                         const warehouseSql = `
//                             INSERT INTO warehouse_assign_order
//                             (
//                                 order_id,
//                                 warehouse_status,
//                                 supplier_id,
//                                 courier_waybill_ref,
//                                 date_entry_created,
//                                 dispatched_date,
//                                 warehouse_comment,
//                                 customer_ref,
//                                 box_marking,
//                                 package_type,
//                                 hazardous,
//                                 total_packeges,
//                                 hazard_description,
//                                 package_comment,
//                                 damage_goods,
//                                 damaged_pkg_qty,
//                                 damage_comment,
//                                 supplier_company,
//                                 supplier_person,
//                                 supplier_address,
//                                 supplier_contact_no,
//                                 batch_id,
//                                 assign_to_batch,
//                                 warehouse_order_id,
//                                 warehouse_collect,
//                                 costs_to_collect,
//                                 warehouse_storage,
//                                 warehouse_cost,
//                                 handling_required,
//                                 handling_cost,
//                                 warehouse_dispatch,
//                                 cost_to_dispatch,
//                                 added_by
//                             )
//                             VALUES (
//                                 ?,?,?,?,?,?,?,?,?,?,
//                                 ?,?,?,?,?,?,?,?,?,?,
//                                 ?,?,?,?,?,?,?,?,?,?,
//                                 ?,?,?
//                             )
//                         `;

//                         const warehouseValues = [
//                             order_id,
//                             1,
//                             data.supplier_id,
//                             data.courier_waybill_ref,
//                             data.date_entry_created,
//                             data.dispatch_date,
//                             data.warehouse_comment,
//                             data.customer_ref,
//                             data.box_marking,
//                             data.package_type,
//                             data.hazardous,
//                             data.total_packages,
//                             data.hazard_description,
//                             data.package_comment,
//                             data.damaged_goods,
//                             data.damaged_pkg_qty,
//                             data.damage_comment,
//                             data.supplier_company,
//                             data.supplier_person,
//                             data.supplier_address,
//                             data.supplier_contact,
//                             data.batch_id || null,
//                             data.batch_id ? 1 : 0,
//                             data.warehouse_order_id,
//                             data.warehouse_collect,
//                             data.costs_to_collect,
//                             data.warehouse_storage,
//                             data.warehouse_cost,
//                             data.handling_required,
//                             data.handling_cost,
//                             data.warehouse_dispatch,
//                             data.cost_to_dispatch,
//                             user_id || 1
//                         ];

//                         console.log("WAREHOUSE VALUES:", warehouseValues.length);

//                         con.query(
//                             warehouseSql,
//                             warehouseValues,
//                             (err, warehouseResult) => {

//                                 if (err) {
//                                     console.log("WAREHOUSE INSERT ERROR:", err);
//                                     return res.status(500).json({
//                                         success: false,
//                                         message: err.message
//                                     });
//                                 }

//                                 const warehouseId = warehouseResult.insertId;

//                                 // UPDATE ORDER STATUS
//                                 con.query(
//                                     `UPDATE tbl_orders SET warehouse_status=?, client_name=? WHERE id=?`,
//                                     [1, data.customer_name, order_id],
//                                     (err) => {

//                                         if (err) {
//                                             console.log("ORDER UPDATE ERROR:", err);
//                                         }

//                                         moveFilesAndProducts(
//                                             data,
//                                             warehouseId,
//                                             order_id
//                                         );
//                                     }
//                                 );
//                             }
//                         );

//                     } else {

//                         const warehouseId = warehouseRows[0].id;

//                         moveFilesAndProducts(
//                             data,
//                             warehouseId,
//                             order_id
//                         );
//                     }
//                 }
//             );
//         }

//         // =====================================================
//         // STEP 4: MOVE FILES + PRODUCTS
//         // =====================================================

//         function moveFilesAndProducts(data, warehouseId, order_id) {

//             con.query(
//                 `SELECT * FROM supplier_warehouse_files WHERE supplier_warehouse_id=?`,
//                 [supplier_warehouse_id],
//                 (err, files) => {

//                     if (err) {
//                         console.log("FILES ERROR:", err);

//                         return res.status(500).json({
//                             success: false,
//                             message: err.message
//                         });
//                     }

//                     const fileValues = files.map(f => [
//                         warehouseId,
//                         f.file_type,
//                         f.file_name
//                     ]);

//                     // =====================================================
//                     // INSERT FILES
//                     // =====================================================

//                     if (fileValues.length > 0) {

//                         con.query(
//                             `INSERT INTO warehouse_files 
//                             (warehouse_id, file_type, file_name) 
//                             VALUES ?`,
//                             [fileValues],
//                             (err) => {

//                                 if (err) {
//                                     console.log("FILES INSERT ERROR:", err);

//                                     return res.status(500).json({
//                                         success: false,
//                                         message: err.message
//                                     });
//                                 }

//                                 moveProducts();
//                             }
//                         );

//                     } else {

//                         moveProducts();
//                     }
//                 }
//             );

//             // =====================================================
//             // MOVE PRODUCTS
//             // =====================================================

//             function moveProducts() {

//                 con.query(
//                     `SELECT * FROM supplier_warehouse_products WHERE supplier_warehouse_id=?`,
//                     [supplier_warehouse_id],
//                     (err, products) => {

//                         if (err) {
//                             console.log("PRODUCT FETCH ERROR:", err);

//                             return res.status(500).json({
//                                 success: false,
//                                 message: err.message
//                             });
//                         }

//                         if (!products.length) {
//                             return res.status(400).json({
//                                 success: false,
//                                 message: "No products found"
//                             });
//                         }

//                         const values = products.map(p => [
//                             order_id, // ✅ FIXED
//                             order_id,
//                             warehouseId,
//                             p.product_description,
//                             p.hazardous,
//                             p.date_received,
//                             p.package_type,
//                             p.packages,
//                             p.dimension,
//                             p.weight,
//                             p.warehouse_ref,
//                             p.freight,
//                             p.groupage_batch_ref,
//                             p.supplier,
//                             p.warehouse_receipt_number,
//                             p.tracking_number,
//                             p.date_dispatched,
//                             p.supplier_address,
//                             p.supplier_email,
//                             p.supplier_contact,
//                             p.warehouse_collect,
//                             p.costs_to_collect,
//                             p.port_of_loading,
//                             p.warehouse_dispatch,
//                             p.warehouse_cost,
//                             p.cost_to_dispatch,
//                             p.waybill_ref,
//                             user_id || 1
//                         ]);

//                         console.log("PRODUCT VALUES:", values.length);

//                         const productSql = `
//                             INSERT INTO warehouse_products
//                             (
//                                 user_id,
//                                 order_id,
//                                 warehouse_order_id,
//                                 product_description,
//                                 Hazardous,
//                                 date_received,
//                                 package_type,
//                                 packages,
//                                 dimension,
//                                 weight,
//                                 warehouse_ref,
//                                 freight,
//                                 groupage_batch_ref,
//                                 supplier,
//                                 warehouse_receipt_number,
//                                 tracking_number,
//                                 date_dspatched,
//                                 supplier_address,
//                                 supplier_Email,
//                                 Supplier_Contact,
//                                 warehouse_collect,
//                                 costs_to_collect,
//                                 port_of_loading,
//                                 warehouse_dispatch,
//                                 warehouse_cost,
//                                 cost_to_dispatch,
//                                 waybill_ref,
//                                 added_by
//                             )
//                             VALUES ?
//                         `;

//                         con.query(
//                             productSql,
//                             [values],
//                             (err) => {

//                                 if (err) {
//                                     console.log("PRODUCT INSERT ERROR:", err);

//                                     return res.status(500).json({
//                                         success: false,
//                                         message: err.message
//                                     });
//                                 }

//                                 // =====================================================
//                                 // FINAL UPDATE
//                                 // =====================================================

//                                 con.query(
//                                     `UPDATE supplier_warehouse_orders 
//                                      SET 
//                                         order_id=?, 
//                                         admin_warehouseOrder_id=?, 
//                                         move_to_adminWarhouse=1 
//                                      WHERE id=?`,
//                                     [
//                                         order_id,
//                                         warehouseId,
//                                         supplier_warehouse_id
//                                     ],
//                                     (err) => {

//                                         if (err) {
//                                             console.log("FINAL UPDATE ERROR:", err);

//                                             return res.status(500).json({
//                                                 success: false,
//                                                 message: err.message
//                                             });
//                                         }

//                                         return res.status(200).json({
//                                             success: true,
//                                             message: "Order moved successfully",
//                                             order_id,
//                                             warehouse_id: warehouseId
//                                         });
//                                     }
//                                 );
//                             }
//                         );
//                     }
//                 );
//             }
//         }

//     } catch (error) {

//         console.log("MAIN ERROR:", error);

//         return res.status(500).json({
//             success: false,
//             message: error.message
//         });
//     }
// };

const MoveSupplierWarehouseOrder = (req, res) => {

    try {

        const { supplier_warehouse_id, user_id } = req.body;

        if (!supplier_warehouse_id) {
            return res.status(400).json({
                success: false,
                message: "supplier_warehouse_id required"
            });
        }

        // =====================================================
        // STEP 1: GET SUPPLIER WAREHOUSE ORDER
        // =====================================================

        con.query(
            `SELECT * FROM supplier_warehouse_orders WHERE id=?`,
            [supplier_warehouse_id],
            (err, dataRows) => {

                if (err) {
                    console.log("STEP 1 ERROR:", err);

                    return res.status(500).json({
                        success: false,
                        message: err.message
                    });
                }

                if (!dataRows.length) {
                    return res.status(404).json({
                        success: false,
                        message: "Record not found"
                    });
                }

                const data = dataRows[0];

                if (data.move_to_adminWarhouse === 1) {
                    return res.status(400).json({
                        success: false,
                        message: "Already moved"
                    });
                }

                // =====================================================
                // STEP 2: CHECK ORDER EXISTS
                // =====================================================

                con.query(
                    `SELECT * FROM tbl_orders WHERE id=?`,
                    [data.order_id],
                    (err, orderRows) => {

                        if (err) {

                            console.log("ORDER CHECK ERROR:", err);

                            return res.status(500).json({
                                success: false,
                                message: err.message
                            });
                        }

                        // =====================================================
                        // CREATE ORDER
                        // =====================================================

                        if (!orderRows.length) {

                            const orderSql = `
                                INSERT INTO tbl_orders
                                (
                                    client_id,
                                    goods_description,
                                    dimensions,
                                    weight,
                                    warehouse_status,
                                    cartons,
                                    CBM,
                                    collection_from,
                                    delivery_to,
                                    client_name,
                                    supplier_id,
                                    freight_type,
                                    added_by
                                )
                                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                            `;

                            const orderValues = [
                                data.client_id,
                                data.goods_description,
                                data.total_cbm,
                                data.total_weight,
                                1,
                                data.total_packages,
                                data.total_cbm,
                                data.collection_from,
                                data.destination_country,
                                data.customer_name,
                                data.supplier_id,
                                null,
                                user_id || 1
                            ];

                            con.query(
                                orderSql,
                                orderValues,
                                (err, orderResult) => {

                                    if (err) {

                                        console.log("ORDER INSERT ERROR:", err);

                                        return res.status(500).json({
                                            success: false,
                                            message: err.message
                                        });
                                    }

                                    const order_id = orderResult.insertId;

                                    handleWarehouse(order_id, data);
                                }
                            );

                        } else {

                            handleWarehouse(data.order_id, data);
                        }
                    }
                );
            }
        );

        // =====================================================
        // STEP 3: HANDLE WAREHOUSE
        // =====================================================

        function handleWarehouse(order_id, data) {

            con.query(
                `SELECT id, freight_id FROM tbl_orders WHERE id=? LIMIT 1`,
                [order_id],
                (err, orderInfoRows) => {

                    if (err) {
                        console.log("ORDER FREIGHT LOOKUP ERROR:", err);
                        return res.status(500).json({
                            success: false,
                            message: err.message
                        });
                    }

                    const orderFreightId =
                        (orderInfoRows[0] && orderInfoRows[0].freight_id) ||
                        data.freight_id ||
                        0;

                    con.query(
                        `SELECT id, freight_id FROM warehouse_assign_order WHERE order_id=? ORDER BY id DESC LIMIT 1`,
                        [order_id],
                        (err, warehouseRows) => {

                            if (err) {

                                console.log("WAREHOUSE CHECK ERROR:", err);

                                return res.status(500).json({
                                    success: false,
                                    message: err.message
                                });
                            }

                            // =====================================================
                            // CREATE WAREHOUSE
                            // =====================================================

                            if (!warehouseRows.length) {

                                const warehouseSql = `
                            INSERT INTO warehouse_assign_order
                            (
                                order_id,
                                freight_id,
                                warehouse_status,
                                supplier_id,
                                courier_waybill_ref,
                                date_entry_created,
                                dispatched_date,
                                warehouse_comment,
                                customer_ref,
                                box_marking,
                                package_type,
                                hazardous,
                                total_packeges,
                                hazard_description,
                                package_comment,
                                damage_goods,
                                damaged_pkg_qty,
                                damage_comment,
                                supplier_company,
                                supplier_person,
                                supplier_address,
                                supplier_contact_no,
                                batch_id,
                                assign_to_batch,
                                warehouse_order_id,
                                warehouse_collect,
                                costs_to_collect,
                                warehouse_storage,
                                warehouse_cost,
                                handling_required,
                                handling_cost,
                                warehouse_dispatch,
                                cost_to_dispatch,
                                added_by
                            )
                            VALUES (
                                ?,?,?,?,?,?,?,?,?,?,
                                ?,?,?,?,?,?,?,?,?,?,
                                ?,?,?,?,?,?,?,?,?,?,
                                ?,?,?,?
                            )
                        `;

                                const warehouseValues = [
                                    order_id,
                                    orderFreightId || 0,
                                    1,
                                    data.supplier_id,
                                    data.courier_waybill_ref,
                                    data.date_entry_created,
                                    data.dispatch_date,
                                    data.warehouse_comment,
                                    data.customer_ref,
                                    data.box_marking,
                                    data.package_type,
                                    data.hazardous,
                                    data.total_packages,
                                    data.hazard_description,
                                    data.package_comment,
                                    data.damaged_goods,
                                    data.damaged_pkg_qty,
                                    data.damage_comment,
                                    data.supplier_company,
                                    data.supplier_person,
                                    data.supplier_address,
                                    data.supplier_contact,
                                    data.batch_id || null,
                                    data.batch_id ? 1 : 0,
                                    data.warehouse_order_id,
                                    data.warehouse_collect,
                                    data.costs_to_collect,
                                    data.warehouse_storage,
                                    data.warehouse_cost,
                                    data.handling_required,
                                    data.handling_cost,
                                    data.warehouse_dispatch,
                                    data.cost_to_dispatch,
                                    user_id || 1
                                ];

                                con.query(
                                    warehouseSql,
                                    warehouseValues,
                                    (err, warehouseResult) => {

                                        if (err) {

                                            console.log("WAREHOUSE INSERT ERROR:", err);

                                            return res.status(500).json({
                                                success: false,
                                                message: err.message
                                            });
                                        }

                                        const warehouseId = warehouseResult.insertId;

                                        // UPDATE ORDER

                                        con.query(
                                            `UPDATE tbl_orders 
                                     SET warehouse_status=?, client_name=? 
                                     WHERE id=?`,
                                            [1, data.customer_name, order_id],
                                            (err) => {

                                                if (err) {
                                                    console.log("ORDER UPDATE ERROR:", err);
                                                }

                                                moveFilesAndProducts(
                                                    data,
                                                    warehouseId,
                                                    order_id
                                                );
                                            }
                                        );
                                    }
                                );

                            } else {

                                const warehouseId = warehouseRows[0].id;
                                const existingFreightId = warehouseRows[0].freight_id;

                                // Backfill freight_id when older moves left it empty
                                if (
                                    orderFreightId &&
                                    (!existingFreightId || Number(existingFreightId) === 0)
                                ) {
                                    con.query(
                                        `UPDATE warehouse_assign_order SET freight_id=? WHERE id=?`,
                                        [orderFreightId, warehouseId],
                                        (err) => {
                                            if (err) {
                                                console.log("FREIGHT_ID BACKFILL ERROR:", err);
                                            }
                                            moveFilesAndProducts(
                                                data,
                                                warehouseId,
                                                order_id
                                            );
                                        }
                                    );
                                } else {
                                    moveFilesAndProducts(
                                        data,
                                        warehouseId,
                                        order_id
                                    );
                                }
                            }
                        }
                    );
                }
            );
        }

        // =====================================================
        // STEP 4: MOVE FILES + PRODUCTS
        // =====================================================

        function moveFilesAndProducts(data, warehouseId, order_id) {

            con.query(
                `SELECT * FROM supplier_warehouse_files WHERE supplier_warehouse_id=?`,
                [supplier_warehouse_id],
                (err, files) => {

                    if (err) {

                        console.log("FILES ERROR:", err);

                        return res.status(500).json({
                            success: false,
                            message: err.message
                        });
                    }

                    const fileValues = files.map(f => [
                        warehouseId,
                        f.file_type,
                        f.file_name
                    ]);

                    // =====================================================
                    // INSERT FILES
                    // =====================================================

                    if (fileValues.length > 0) {

                        con.query(
                            `INSERT INTO warehouse_files
                            (warehouse_id, file_type, file_name)
                            VALUES ?`,
                            [fileValues],
                            (err) => {

                                if (err) {

                                    console.log("FILES INSERT ERROR:", err);

                                    return res.status(500).json({
                                        success: false,
                                        message: err.message
                                    });
                                }

                                moveProducts();
                            }
                        );

                    } else {

                        moveProducts();
                    }
                }
            );

            // =====================================================
            // MOVE PRODUCTS
            // =====================================================

            function moveProducts() {

                con.query(
                    `SELECT * FROM supplier_warehouse_products WHERE supplier_warehouse_id=?`,
                    [supplier_warehouse_id],
                    (err, products) => {

                        if (err) {

                            console.log("PRODUCT FETCH ERROR:", err);

                            return res.status(500).json({
                                success: false,
                                message: err.message
                            });
                        }

                        if (!products.length) {

                            return res.status(400).json({
                                success: false,
                                message: "No products found"
                            });
                        }

                        const values = products.map(p => [

                            order_id,
                            order_id,
                            warehouseId,
                            p.product_description,
                            p.hazardous,
                            p.date_received,
                            p.package_type,
                            p.packages,
                            p.dimension,
                            p.weight,
                            p.warehouse_ref,
                            p.freight,
                            p.groupage_batch_ref,
                            p.supplier,
                            p.warehouse_receipt_number,
                            p.tracking_number,
                            p.date_dispatched,
                            p.supplier_address,
                            p.supplier_email,
                            p.supplier_contact,
                            p.warehouse_collect,
                            p.costs_to_collect,
                            p.port_of_loading,
                            p.warehouse_dispatch,
                            p.warehouse_cost,
                            p.cost_to_dispatch,
                            p.waybill_ref,
                            user_id || 1
                        ]);

                        const productSql = `
                            INSERT INTO warehouse_products
                            (
                                user_id,
                                order_id,
                                warehouse_order_id,
                                product_description,
                                Hazardous,
                                date_received,
                                package_type,
                                packages,
                                dimension,
                                weight,
                                warehouse_ref,
                                freight,
                                groupage_batch_ref,
                                supplier,
                                warehouse_receipt_number,
                                tracking_number,
                                date_dspatched,
                                supplier_address,
                                supplier_Email,
                                Supplier_Contact,
                                warehouse_collect,
                                costs_to_collect,
                                port_of_loading,
                                warehouse_dispatch,
                                warehouse_cost,
                                cost_to_dispatch,
                                waybill_ref,
                                added_by
                            )
                            VALUES ?
                        `;

                        con.query(
                            productSql,
                            [values],
                            (err) => {

                                if (err) {

                                    console.log("PRODUCT INSERT ERROR:", err);

                                    return res.status(500).json({
                                        success: false,
                                        message: err.message
                                    });
                                }

                                assignOrderToBatch();
                            }
                        );
                    }
                );
            }

            // =====================================================
            // ASSIGN TO BATCH
            // =====================================================

            function assignOrderToBatch() {

                // NO BATCH
                if (!data.batch_id) {
                    return finalUpdate();
                }

                // CHECK EXISTING ASSIGNMENT

                con.query(
                    `SELECT id FROM freight_assig_to_batch WHERE order_id=?`,
                    [order_id],
                    (err, batchRows) => {

                        if (err) {

                            console.log("BATCH CHECK ERROR:", err);

                            return res.status(500).json({
                                success: false,
                                message: err.message
                            });
                        }

                        // ALREADY EXISTS

                        if (batchRows.length > 0) {
                            return finalUpdate();
                        }

                        // INSERT INTO freight_assig_to_batch

                        const batchAssignSql = `
                            INSERT INTO freight_assig_to_batch
                            (
                                freight_id,
                                batch_id,
                                order_id
                            )
                            VALUES (?, ?, ?)
                        `;

                        con.query(
                            batchAssignSql,
                            [
                                null,
                                data.batch_id,
                                order_id
                            ],
                            (err) => {

                                if (err) {

                                    console.log("BATCH INSERT ERROR:", err);

                                    return res.status(500).json({
                                        success: false,
                                        message: err.message
                                    });
                                }

                                // UPDATE WAREHOUSE

                                con.query(
                                    `UPDATE warehouse_assign_order
                                     SET
                                        batch_id=?,
                                        assign_to_batch=1
                                     WHERE order_id=?`,
                                    [
                                        data.batch_id,
                                        order_id
                                    ],
                                    (err) => {

                                        if (err) {

                                            console.log("WAREHOUSE BATCH UPDATE ERROR:", err);

                                            return res.status(500).json({
                                                success: false,
                                                message: err.message
                                            });
                                        }

                                        finalUpdate();
                                    }
                                );
                            }
                        );
                    }
                );
            }

            // =====================================================
            // FINAL UPDATE
            // =====================================================

            function finalUpdate() {

                con.query(
                    `UPDATE supplier_warehouse_orders
                     SET
                        order_id=?,
                        admin_warehouseOrder_id=?,
                        move_to_adminWarhouse=1
                     WHERE id=?`,
                    [
                        order_id,
                        warehouseId,
                        supplier_warehouse_id
                    ],
                    (err) => {

                        if (err) {

                            console.log("FINAL UPDATE ERROR:", err);

                            return res.status(500).json({
                                success: false,
                                message: err.message
                            });
                        }

                        return res.status(200).json({
                            success: true,
                            message: "Order moved successfully",
                            order_id,
                            warehouse_id: warehouseId
                        });
                    }
                );
            }
        }

    } catch (error) {

        console.log("MAIN ERROR:", error);

        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};

const AllOrderNumbers = async (req, res) => {
    try {
        const { client_id } = req.query;

        // Validate client_id
        if (!client_id) {
            return res.status(400).send({
                success: false,
                message: "Provide Client ID"
            });
        }

        const query = `
            SELECT 
                o.id AS order_id, 
                f.freight_number AS freight_number, 
                CONCAT('OR000', o.id) AS order_number
            FROM tbl_orders AS o
            
            LEFT JOIN tbl_freight AS f 
                ON o.freight_id = f.id
            
            WHERE o.client_id = ?
            AND (
                o.track_status IS NULL 
                OR o.track_status = ''
            )
            
            ORDER BY o.id DESC
        `;

        con.query(query, [client_id], (err, data) => {
            if (err) {
                return res.status(500).send({
                    success: false,
                    message: err.message
                });
            }

            return res.status(200).send({
                success: true,
                data: data
            });
        });

    } catch (error) {
        return res.status(500).send({
            success: false,
            message: error.message
        });
    }
};

const AllWarehouseBatchNumbers = async (req, res) => {
    try {
        const query = `
      SELECT 
        b.id AS batch_id,
        b.batch_number,
        b.batch_name   --  groupage number
      FROM batches AS b
      WHERE 
        b.is_deleted = 0
        AND (b.track_status IS NULL OR b.track_status = '')
      ORDER BY b.id DESC
    `;

        con.query(query, (err, data) => {
            if (err) {
                return res.status(500).send({
                    success: false,
                    message: err.message
                });
            }

            res.status(200).send({
                success: true,
                count: data.length,
                data: data
            });
        });

    } catch (error) {
        res.status(500).send({
            success: false,
            message: error.message
        });
    }
};

// =========================================================================
// Supplier Companies Management (Entities linked to tbl_suppliers)
// =========================================================================

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const parsePositiveInt = (val) => {
    const num = Number(val);
    return Number.isInteger(num) && num > 0 ? num : null;
};

/**
 * Get active Supplier Companies for dropdowns (id & company_name)
 * GET /api/getSupplierCompanyList
 */
const getSupplierCompanyList = async (req, res) => {
    try {
        const data = await queryAsync(
            `SELECT
                sc.id,
                sc.company_name,
                sc.email,
                sc.country,
                c.name AS country_name,
                sc.country_code,
                sc.phone_no,
                sc.address,
                sc.country_based,
                sc.service_type
             FROM tbl_supplier_company sc
             LEFT JOIN countries c ON c.id = sc.country
             WHERE sc.is_deleted = 0 AND sc.status = 1
             ORDER BY sc.company_name ASC`
        );

        return res.status(200).json({
            success: true,
            data
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};

/**
 * Add a new Supplier Company
 * POST /api/addSupplierCompany
 */
const addSupplierCompany = async (req, res) => {
    try {
        const {
            company_name,
            email,
            country,
            country_code,
            phone_no,
            address,
            country_based,
            service_type,
            registration_no,
            tax_vat_no,
            status = 1
        } = req.body;

        if (!company_name || !String(company_name).trim()) {
            return res.status(400).json({
                success: false,
                message: "company_name is required"
            });
        }

        const trimmedName = String(company_name).trim();
        const trimmedEmail = email ? String(email).trim() : null;

        if (trimmedEmail && !EMAIL_REGEX.test(trimmedEmail)) {
            return res.status(400).json({
                success: false,
                message: "Invalid email format"
            });
        }

        const existingCompany = await queryAsync(
            `SELECT id FROM tbl_supplier_company WHERE LOWER(company_name) = LOWER(?) AND is_deleted = 0 LIMIT 1`,
            [trimmedName]
        );
        if (existingCompany.length > 0) {
            return res.status(409).json({
                success: false,
                message: "Supplier company already exists!"
            });
        }

        const result = await queryAsync(
            `INSERT INTO tbl_supplier_company
                (company_name, email, country, country_code, phone_no, address, country_based, service_type, registration_no, tax_vat_no, status)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                trimmedName,
                trimmedEmail,
                parsePositiveInt(country),
                country_code || null,
                phone_no || null,
                address || null,
                country_based || null,
                service_type || null,
                registration_no || null,
                tax_vat_no || null,
                status !== undefined ? Number(status) : 1
            ]
        );

        return res.status(200).json({
            success: true,
            message: "Supplier company added successfully",
            supplier_company_id: result.insertId
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};

/**
 * Get paginated Supplier Companies list with search & linked supplier users count
 * POST /api/getSupplierCompanies
 */
const getSupplierCompanies = async (req, res) => {
    try {
        const {
            search: rawSearch,
            status,
            page: rawPage = 1,
            limit: rawLimit = 10
        } = req.body;

        const search = rawSearch ? String(rawSearch).trim() : "";
        const page = parsePositiveInt(rawPage) || 1;
        const limit = parsePositiveInt(rawLimit) || 10;
        const offset = (page - 1) * limit;

        let whereClause = `WHERE sc.is_deleted = 0`;
        const params = [];

        if (status !== undefined && status !== "") {
            whereClause += ` AND sc.status = ?`;
            params.push(Number(status));
        }

        if (search) {
            whereClause += ` AND (
                sc.company_name LIKE ?
                OR sc.email LIKE ?
                OR sc.phone_no LIKE ?
                OR sc.service_type LIKE ?
                OR sc.country_based LIKE ?
                OR c.name LIKE ?
            )`;
            const likeVal = `%${search}%`;
            params.push(likeVal, likeVal, likeVal, likeVal, likeVal, likeVal);
        }

        const baseFrom = `
            FROM tbl_supplier_company sc
            LEFT JOIN countries c ON c.id = sc.country
            ${whereClause}
        `;

        const countRows = await queryAsync(`SELECT COUNT(*) AS total ${baseFrom}`, params);
        const total = countRows[0] ? countRows[0].total : 0;

        const data = await queryAsync(
            `SELECT
                sc.id,
                sc.company_name,
                sc.email,
                sc.country,
                c.name AS country_name,
                sc.country_code,
                sc.phone_no,
                sc.address,
                sc.country_based,
                sc.service_type,
                sc.registration_no,
                sc.tax_vat_no,
                sc.status,
                sc.created_at,
                sc.updated_at,
                (SELECT COUNT(*) FROM tbl_suppliers s WHERE s.supplier_company_id = sc.id AND s.is_deleted = 0) AS total_users
            ${baseFrom}
            ORDER BY sc.created_at DESC
            LIMIT ? OFFSET ?`,
            [...params, limit, offset]
        );

        return res.status(200).json({
            success: true,
            data,
            total,
            page,
            limit
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};

/**
 * Get a single Supplier Company by ID with its linked supplier users (tbl_suppliers)
 * POST /api/getSupplierCompanyById
 */
const getSupplierCompanyById = async (req, res) => {
    try {
        const companyId = parsePositiveInt(req.body.supplier_company_id);
        if (!companyId) {
            return res.status(400).json({
                success: false,
                message: "Valid supplier_company_id is required"
            });
        }

        const rows = await queryAsync(
            `SELECT sc.*, c.name AS country_name
             FROM tbl_supplier_company sc
             LEFT JOIN countries c ON c.id = sc.country
             WHERE sc.id = ? AND sc.is_deleted = 0
             LIMIT 1`,
            [companyId]
        );

        if (!rows.length) {
            return res.status(404).json({
                success: false,
                message: "Supplier company not found"
            });
        }

        const users = await queryAsync(
            `SELECT
                s.id,
                s.supplier_company_id,
                s.name,
                s.email,
                s.country,
                c.name AS country_name,
                s.country_code,
                s.phone_no,
                s.user_type,
                s.profile,
                s.created_at
             FROM tbl_suppliers s
             LEFT JOIN countries c ON c.id = s.country
             WHERE s.supplier_company_id = ? AND s.is_deleted = 0
             ORDER BY s.created_at DESC`,
            [companyId]
        );

        return res.status(200).json({
            success: true,
            data: {
                ...rows[0],
                users
            }
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};

/**
 * Update a Supplier Company and sync company_name to linked tbl_suppliers rows
 * POST /api/updateSupplierCompany
 */
const updateSupplierCompany = async (req, res) => {
    try {
        const {
            supplier_company_id,
            company_name,
            email,
            country,
            country_code,
            phone_no,
            address,
            country_based,
            service_type,
            registration_no,
            tax_vat_no,
            status
        } = req.body;

        const targetId = parsePositiveInt(supplier_company_id);
        if (!targetId) {
            return res.status(400).json({
                success: false,
                message: "Valid supplier_company_id is required"
            });
        }

        if (!company_name || !String(company_name).trim()) {
            return res.status(400).json({
                success: false,
                message: "company_name is required"
            });
        }

        const trimmedName = String(company_name).trim();
        const trimmedEmail = email ? String(email).trim() : null;

        if (trimmedEmail && !EMAIL_REGEX.test(trimmedEmail)) {
            return res.status(400).json({
                success: false,
                message: "Invalid email format"
            });
        }

        const existing = await queryAsync(
            `SELECT id FROM tbl_supplier_company WHERE id = ? AND is_deleted = 0 LIMIT 1`,
            [targetId]
        );
        if (!existing.length) {
            return res.status(404).json({
                success: false,
                message: "Supplier company not found"
            });
        }

        const duplicate = await queryAsync(
            `SELECT id FROM tbl_supplier_company WHERE LOWER(company_name) = LOWER(?) AND id <> ? AND is_deleted = 0 LIMIT 1`,
            [trimmedName, targetId]
        );
        if (duplicate.length > 0) {
            return res.status(409).json({
                success: false,
                message: "Another supplier company with this name already exists!"
            });
        }

        let updateSql = `
            UPDATE tbl_supplier_company SET
                company_name = ?,
                email = ?,
                country = ?,
                country_code = ?,
                phone_no = ?,
                address = ?,
                country_based = ?,
                service_type = ?,
                registration_no = ?,
                tax_vat_no = ?
        `;
        const params = [
            trimmedName,
            trimmedEmail,
            parsePositiveInt(country),
            country_code ?? null,
            phone_no ?? null,
            address ?? null,
            country_based ?? null,
            service_type ?? null,
            registration_no ?? null,
            tax_vat_no ?? null
        ];

        if (status !== undefined) {
            updateSql += `, status = ?`;
            params.push(Number(status));
        }

        updateSql += ` WHERE id = ? AND is_deleted = 0`;
        params.push(targetId);

        await queryAsync(updateSql, params);

        // Keep linked tbl_suppliers.company_name in sync
        await queryAsync(
            `UPDATE tbl_suppliers SET company_name = ? WHERE supplier_company_id = ? AND is_deleted = 0`,
            [trimmedName, targetId]
        );

        return res.status(200).json({
            success: true,
            message: "Supplier company updated successfully",
            supplier_company_id: targetId
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};

/**
 * Soft-delete a Supplier Company
 * POST /api/deleteSupplierCompany
 */
const deleteSupplierCompany = async (req, res) => {
    try {
        const targetId = parsePositiveInt(req.body.supplier_company_id);
        if (!targetId) {
            return res.status(400).json({
                success: false,
                message: "Valid supplier_company_id is required"
            });
        }

        const rows = await queryAsync(
            `SELECT id, is_deleted FROM tbl_supplier_company WHERE id = ? LIMIT 1`,
            [targetId]
        );
        if (!rows.length) {
            return res.status(404).json({
                success: false,
                message: "Supplier company not found"
            });
        }

        if (rows[0].is_deleted === 1) {
            return res.status(400).json({
                success: false,
                message: "Supplier company is already deleted"
            });
        }

        await queryAsync(`UPDATE tbl_supplier_company SET is_deleted = 1 WHERE id = ?`, [targetId]);

        return res.status(200).json({
            success: true,
            message: "Supplier company deleted successfully"
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};

/**
 * Toggle active/inactive status of a Supplier Company
 * POST /api/toggleSupplierCompanyStatus
 */
const toggleSupplierCompanyStatus = async (req, res) => {
    try {
        const targetId = parsePositiveInt(req.body.supplier_company_id);
        if (!targetId) {
            return res.status(400).json({
                success: false,
                message: "Valid supplier_company_id is required"
            });
        }

        const rows = await queryAsync(
            `SELECT id, status FROM tbl_supplier_company WHERE id = ? AND is_deleted = 0 LIMIT 1`,
            [targetId]
        );
        if (!rows.length) {
            return res.status(404).json({
                success: false,
                message: "Supplier company not found"
            });
        }

        const newStatus = rows[0].status === 1 ? 0 : 1;

        await queryAsync(
            `UPDATE tbl_supplier_company SET status = ? WHERE id = ? AND is_deleted = 0`,
            [newStatus, targetId]
        );

        return res.status(200).json({
            success: true,
            message: newStatus === 1
                ? "Supplier company activated successfully"
                : "Supplier company deactivated successfully",
            supplier_company_id: targetId,
            status: newStatus
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};

module.exports = {
    AddSupplier, SupplierList, getSupplierList, getWarehouseSupplierList, UpdateSupplier, GetSupplierByid, DeleteSupplier, GetSupplierFreights, LoginSupplier, AssignSuppliersToFreight,
    assignFreightToSupplier, getFreightsBySupplier, getAllAssignedFreightsForAdmin, updateSupplierStatusOfFreight, NewSupplierList, createOrderAndWarehouse, GetSupplierCreatedWarehouseOrders, getSupplierWarehouses,
    addCustomsClearingAgent, getCustomsClearingAgents, getCustomsClearingAgentById, updateCustomsClearingAgent,
    deleteCustomsClearingAgent, addFreightForwarder, getFreightForwarders, getFreightForwarderById, updateFreightForwarder,
    deleteFreightForwarder, addGroupageHandler, getGroupageHandlers, getGroupageHandlerById, updateGroupageHandler, deleteGroupageHandler,
    addTransporter, getTransporters, getTransporterById, updateTransporter, deleteTransporter, GetSupplierProfile,
    UpdateSupplierProfile, GetNotificationSupplier, updateOrderAndWarehouse, AddTask, staffTaskList, supplierTaskList, adminTaskList, addSupplierWarehouseProduct,
    updateSupplierWarehouseProduct, getSupplierWarehouseProducts, adminUpdateSupplierWarehouse, MoveSupplierWarehouseOrder, AllOrderNumbers, AllWarehouseBatchNumbers,
    getAllFacilitiesForAssignment, getSupplierAssignedFacilities, assignSupplierFacilities,
    getSupplierCompanyList, addSupplierCompany, getSupplierCompanies, getSupplierCompanyById, updateSupplierCompany, deleteSupplierCompany, toggleSupplierCompanyStatus
}
