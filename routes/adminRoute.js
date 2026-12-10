const express = require('express');
const admin_route = express();
const adminController = require('../controllers/adminController');
const { adminLoginValidation, adminChangPassValidation, Privacy_TermValidation,
    UpdateShipEstimateValidation, adminUpdateProfileValidation, forgotPasswordValidation, resetPasswordValidation } = require('../helpers/validation');
const { authMiddleWare } = require('../helpers/authJwt');

const path = require('path');
const multer = require('multer');

const storage = multer.diskStorage({
    destination: function (req, file, cb) {
        // list of document fields
        const documentFields = [
            "Invoice, Packing List",
            "Customs Documents",
            "other_documents",
            "document",
            "Waybills",
            "Supporting Documents",
            "packing_list",
            "Product Literature",
            "Letters of authority",
            "AD_Quotations",
            "Supplier Invoices",
            "Warehouse Entry Docs",
            "Invoice (AD)",
            "POP (AD)",
            "Delivery note",

            // Collection & Delivery
            "box_marking_attachment",
            "goods_description_attachment",
            "product_pictures",
            "other_attachments"

        ];

        if (documentFields.includes(file.fieldname)) {
            cb(null, path.join(__dirname, "../public/documents"));
        } else if (file.fieldname === "profile") {
            cb(null, path.join(__dirname, "../public/images"));
        } else {
            cb(new Error("Unexpected field: " + file.fieldname));
        }
    },

    filename: function (req, file, cb) {
        cb(null, Date.now() + "-" + file.originalname);
    }
});


var upload = multer({ storage: storage })

admin_route.post('/admin-login', adminLoginValidation, adminController.AdminLogin);
admin_route.post('/change-password', adminChangPassValidation, adminController.ChangePassword);
admin_route.post('/update-profile', upload.single('profile'), adminUpdateProfileValidation, adminController.updateProfile)
admin_route.post('/get-profile-admin', adminController.getProfileAdmin);
admin_route.post('/forgot-password', forgotPasswordValidation, adminController.forgotPassword);
admin_route.post('/reset-password', resetPasswordValidation, adminController.ResetPassword);

admin_route.post('/privacy-policy', Privacy_TermValidation, adminController.PrivacyPolicy);
admin_route.get('/get-privacy', adminController.GetPrivacy);

admin_route.post('/term-condition', Privacy_TermValidation, adminController.TermCondition);
admin_route.get('/get-terms', adminController.GetTerms);

admin_route.post('/add-freight', upload.fields([{ name: 'Customs Documents', maxCount: 5 }, { name: 'Waybills', maxCount: 5 }, { name: 'Supporting Documents', maxCount: 5 }, { name: 'Invoice, Packing List', maxCount: 5 },
{ name: 'Product Literature', maxCount: 5 }, { name: 'Letters of authority', maxCount: 5 }, { name: 'AD_Quotations', maxCount: 5 }, { name: 'Supplier Invoices', maxCount: 5 }, { name: 'Invoice (AD)', maxCount: 5 },
{ name: 'POP (AD)', maxCount: 5 }, { name: 'Delivery note', maxCount: 5 }]), adminController.Addfreight);
admin_route.post('/freight-list', adminController.GetFreightAdmin);
admin_route.post("/GetReadyFreightAdmin", adminController.GetReadyFreightAdmin);

admin_route.post("/confirmCollectionCompletion", adminController.confirmCollectionCompletion);
admin_route.post(
    "/addUpdateCollectionDelivery",
    upload.fields([
        { name: "box_marking_attachment", maxCount: 10 },
        { name: "goods_description_attachment", maxCount: 10 },
        { name: "product_pictures", maxCount: 10 },
        { name: "other_attachments", maxCount: 10 }
    ]),
    adminController.addUpdateCollectionDelivery
);
admin_route.post("/GetCollectionDelivery", adminController.GetCollectionDelivery);
admin_route.post("/GetCollectionDeliveryDetails", adminController.GetCollectionDeliveryDetails);
admin_route.post("/assignCollectionDeliveryToSupplier", adminController.assignCollectionDeliveryToSupplier);

admin_route.post("/ManageFreightStatus", adminController.ManageFreightStatus);
admin_route.post('/freight-list-byId', adminController.GetFreightAdminById);
admin_route.post('/new-freight-list', adminController.GetFreightCustomer);
admin_route.post('/edit-freight', upload.fields([{ name: 'Customs Documents', maxCount: 5 }, { name: 'Waybills', maxCount: 5 }, { name: 'Supporting Documents', maxCount: 5 }, { name: 'Invoice, Packing List', maxCount: 5 },
{ name: 'Product Literature', maxCount: 5 }, { name: 'Letters of authority', maxCount: 5 }, { name: 'AD_Quotations', maxCount: 5 }, { name: 'Supplier Invoices', maxCount: 5 }, { name: 'Invoice (AD)', maxCount: 5 },
{ name: 'POP (AD)', maxCount: 5 }, { name: 'Delivery note', maxCount: 5 }]), adminController.EditFreight);
admin_route.post(
    '/upload-freight-document',
    upload.fields([
        { name: 'Customs Documents', maxCount: 5 },
        { name: 'Waybills', maxCount: 5 },
        { name: 'Supporting Documents', maxCount: 5 },
        { name: 'Invoice, Packing List', maxCount: 5 },
        { name: 'Product Literature', maxCount: 5 },
        { name: 'Letters of authority', maxCount: 5 },
        { name: 'AD_Quotations', maxCount: 5 },
        { name: 'Supplier Invoices', maxCount: 5 },
        { name: 'Invoice (AD)', maxCount: 5 },
        { name: 'POP (AD)', maxCount: 5 },
        { name: 'Delivery note', maxCount: 5 }
    ]),
    adminController.UploadFreightDocument
);
admin_route.post('/get-freight', adminController.GetFreightById);
admin_route.post('/delete-freight', adminController.DeleteFreight);

admin_route.post('/add-country', adminController.AddCountryOrigin);
admin_route.post('/country-list', adminController.getCountryOriginList);
admin_route.post('/update-country', adminController.updateCountryOrigin);
admin_route.post('/get-country', adminController.GetCountryById);
admin_route.post('/delete-country', adminController.DeleteCountry);

// All list for Add Freight


admin_route.get('/clientlist', adminController.clientListAddFreight);
admin_route.get('/countrylist', adminController.CountryListAddFreight);

admin_route.post('/addEstimateShippingQuote', adminController.addEstimateShippingQuote);
admin_route.post('/deleteEstimateShippingQuote', adminController.deleteEstimateShippingQuote);
admin_route.post('/GetQuoteShipEstimateById', adminController.GetQuoteShipEstimateById);
admin_route.post('/GetQuoteShipEstimateBySupplier', adminController.GetQuoteShipEstimateBySupplier);
admin_route.get('/getAllFreightQuoteList', adminController.getAllFreightQuoteList);

admin_route.post('/shipping_estimate', upload.single('Supplier_Quote_Attachment'), adminController.Shipping_Estimate);
admin_route.post('/Shipping_Estimate_supplier', adminController.Shipping_Estimate_supplier)
admin_route.get('/shipestimate-list', adminController.ShipEstimateList);
admin_route.post('/update-shipestimate', UpdateShipEstimateValidation, adminController.updateShippingEstimate);
admin_route.post('/get-shipestimate', adminController.GetShipEstimateById);
admin_route.post('/GetShipEstimateSupplierId', adminController.GetShipEstimateSupplierId);
admin_route.post('/ApproveShippingEstimate', adminController.ApproveShippingEstimate);
admin_route.post('/delete-shipestimate', adminController.DeleteShipEstimate);

admin_route.post('/send-notification', upload.array("document", 10), adminController.SendNotification);
admin_route.post('/notification-list', adminController.GetNotification);
admin_route.post('/delete-notification', adminController.deleteNotification);

admin_route.post('/status-Freight', adminController.ChangeStatusFreight);
admin_route.post('/get-estimate-details', adminController.GetShipEstimateDetails);
admin_route.post('/order/details', adminController.order_Details);
admin_route.post('/assignWarehouseSupplierToOrder', adminController.assignWarehouseSupplierToOrder);
admin_route.post('/getAllAssignedOrdersToWarehouse', adminController.getAllAssignedOrdersToWarehouse);
admin_route.post('/getAllAssignedOrderBySupplier', adminController.getAllAssignedOrdersToWarehouseBySupplier);
admin_route.post("/OrderDetailsById", adminController.OrderDetailsById)

admin_route.post('/sendMessage', adminController.sendMessage);
admin_route.post('/get-messages-list', adminController.getMessagesList);
admin_route.post('/get-all-messages', adminController.getAllMessages);
admin_route.post('/update-chat-onback', adminController.UpdateChatOnBack);
admin_route.post('/update-chat-onenter', adminController.UpdateChatOnEnter);

admin_route.post('/count-all', adminController.countAll);
admin_route.post('/count-graph', adminController.countGraph);
admin_route.post('/count-of-freight', adminController.countofFreight);

admin_route.post('/get-suppler-selected', adminController.GetSupplerSelected);
admin_route.post('/assign-estimateto-client', adminController.assignEstimatetoClient);

admin_route.post('/update-order-status', adminController.UpdateOrderStatus);
admin_route.post('/get-order-status', adminController.GetOrderStatus);
admin_route.post('/stage-of-shipment', adminController.StageOfShipment);

admin_route.post('/social-media-links', adminController.socialMediaLinks);
admin_route.get('/get-social-links', adminController.GetAllsocialLinks);


admin_route.post('/assignWarehouseOrderToSupplier', adminController.assignWarehouseOrderToSupplier)
admin_route.post('/getAssignedOrdersBySupplier', adminController.getAssignedOrdersBySupplier)


// Api for add_freight_to_warehouse
admin_route.post('/add_freight_to_warehouse', adminController.add_freight_to_warehouse)
admin_route.post("/restore_order_from_warehouse", adminController.restore_order_from_warehouse)
admin_route.post('/client_Shipping_Estimate', adminController.client_Shipping_Estimate)
admin_route.post('/GetWarehouseOrders', adminController.GetWarehouseOrders)
admin_route.post("/DeleteWarehouseOrder", adminController.DeleteWarehouseOrder)
admin_route.post('/createBatch', adminController.createBatch)
admin_route.post('/getAllBatch', adminController.getAllBatch)
admin_route.post('/NewGetAllBatch', adminController.NewGetAllBatch)
admin_route.post("/deleteBatch", adminController.deleteBatch)
admin_route.get("/getBatchList", adminController.getBatchList)
admin_route.post("/moveFreightToBatch", adminController.moveFreightToBatch)
admin_route.post("/UpdateOrderFromBatch", adminController.UpdateOrderStatusesFromBatch)
admin_route.post("/restoreOrderFromBatch", adminController.restoreOrderFromBatch)
admin_route.post("/getFreightsByBatch", adminController.getFreightsByBatch)
admin_route.post("/MoveToOrder", adminController.MoveToOrder)
admin_route.post("/MoveToClearaneOrder", adminController.MoveToClearaneOrder)
admin_route.post("/getCleranceOrder", adminController.getCleranceOrder)
admin_route.post("/getClerance", adminController.getClerance)
admin_route.post("/CompleteCleranceOrder", adminController.CompleteCleranceOrder)
admin_route.post("/DeleteClearanceOrder", adminController.DeleteClearanceOrder)
admin_route.post("/InprocessCleranceOrder", adminController.InprocessCleranceOrder)
admin_route.post("/StillToCleranceOrder", adminController.StillToCleranceOrder)
admin_route.post("/addWarehouse", adminController.addWarehouse)
admin_route.post("/editWarehouse", adminController.editWarehouse)
admin_route.get("/getWarehouse", adminController.getWarehouse)
admin_route.post("/getWarehouseBySupplierId", adminController.getWarehouseBySupplierId)
admin_route.post("/DeleteWarehouse", adminController.DeleteWarehouse)
admin_route.post("/editWarehouseDetails", upload.fields([{ name: "Warehouse Entry Docs", maxCount: 5 }, { name: 'Waybills', maxCount: 5 }, { name: 'Supporting Documents', maxCount: 5 }, { name: 'Invoice, Packing List', maxCount: 5 },
{ name: 'Product Literature', maxCount: 5 }, { name: 'Letters of authority', maxCount: 5 }, { name: 'AD_Quotations', maxCount: 5 }, { name: 'Supplier Invoices', maxCount: 5 }]), adminController.editWarehouseDetails)
admin_route.get("/GetCountries", adminController.GetCountries)
admin_route.get("/GetCitiesByCountry", adminController.GetCitiesByCountry)
admin_route.post("/RevertOrder", adminController.RevertOrder)
admin_route.post("/addWarehouseProduct", upload.fields([{ name: 'Warehouse Entry Docs', maxCount: 5 }, { name: 'Waybills', maxCount: 5 }, { name: 'Supporting Documents', maxCount: 5 }, { name: 'Invoice, Packing List', maxCount: 5 },
{ name: 'Product Literature', maxCount: 5 }, { name: 'Letters of authority', maxCount: 5 }, { name: 'AD_Quotations', maxCount: 5 }, { name: 'Supplier Invoices', maxCount: 5 }]), adminController.addWarehouseProduct)
admin_route.post("/getWarehouseOrderProduct", adminController.getWarehouseOrderProduct)
admin_route.post("/updateWarehouseProduct", adminController.updateWarehouseProduct)
admin_route.post("/getWarehouseProductById", adminController.getWarehouseProductById)
admin_route.post("/deleteWarehouseProduct", adminController.deleteWarehouseProduct)

admin_route.post("/updateClientWarehouseProduct", adminController.updateClientWarehouseProduct)
admin_route.post("/DeleteWarehouseProduct", adminController.DeleteWarehouseProduct)

admin_route.post("/updateWareHouseProductBySupplier", adminController.updateWareHouseProductBySupplier)

admin_route.post("/GetFreightImages", adminController.GetFreightImages)
admin_route.post("/DeleteDocument", adminController.DeleteDocument)
admin_route.post("/clearanceDocument", adminController.clearanceDocument)
admin_route.post("/ShipmentDocument", adminController.ShipmentDocument)
admin_route.get("/GetDeliveredOrder", adminController.GetDeliveredOrder)
admin_route.get("/OrderInvoiceList", adminController.OrderInvoiceList)
admin_route.post("/revertMovedFreight", adminController.revertMovedFreight)
admin_route.get("/createFreightFolders", adminController.createFreightFolders)
admin_route.post("/addEstimatSupplierInvoice", adminController.addEstimatSupplierInvoice)
admin_route.get("/getAllSupplierInvoices", adminController.getAllSupplierInvoices)
admin_route.post("/deleteSupplierInvoice/:id", adminController.deleteSupplierInvoice)
admin_route.get("/getWaybillDropdown", adminController.getWaybillDropdown)
admin_route.get("/getSupplierInvoiceById/:id", adminController.getSupplierInvoiceById)
admin_route.post("/copySupplierInvoice", adminController.copySupplierInvoice);
admin_route.post("/addFreightQuoteInvoice", adminController.addFreightQuoteInvoice);
admin_route.post("/deleteFreightQuoteInvoice", adminController.deleteFreightQuoteInvoice);
admin_route.post("/GetFreightQuoteInvoiceById", adminController.GetFreightQuoteInvoiceById);
admin_route.post("/GetFreightQuoteInvoiceBySupplier", adminController.GetFreightQuoteInvoiceBySupplier);
admin_route.get("/getAllFreightQuoteInvoiceList", adminController.getAllFreightQuoteInvoiceList);
admin_route.get("/getAdminFrieghtComponentList", adminController.getAdminFrieghtComponentList);
admin_route.get("/getNewAdminFrieghtComponentList", adminController.getNewAdminFrieghtComponentList);
admin_route.post("/add-freight-quotes-estimate", adminController.addUpdateFreightQuotes);
admin_route.post("/GetFreightQuoteEstimateById", adminController.GetFreightQuoteEstimateById);
admin_route.post("/deleteFreightQuoteEstimate", adminController.deleteFreightQuoteEstimateById);
admin_route.get("/GetFreightQuoteEstimateList", adminController.GetFreightQuoteEstimateList);
admin_route.post("/approveRejectFreightQuote", adminController.approveRejectFreightQuote);
admin_route.post("/updateFreightQuoteHistoryStatus", adminController.updateFreightQuoteHistoryStatus);
admin_route.post("/viewFreightQuoteStatusHistory", adminController.viewFreightQuoteStatusHistory);
admin_route.post("/getFreightQuoteEstimateBySupplier", adminController.getFreightQuoteEstimateBySupplier);
admin_route.post("/addUpdateSupplierShipmentInvoice", adminController.addUpdateSupplierShipmentInvoice);
admin_route.post("/GetSupplierShipmentInvoiceById", adminController.GetSupplierShipmentInvoiceById);
admin_route.get("/getAllSupplierShipmentInvoices", adminController.getAllSupplierShipmentInvoices);
admin_route.post("/deleteSupplierShipmentInvoice", adminController.deleteSupplierShipmentInvoiceById);
// admin_route.get("/company-addresses", adminController.getCompanyAddresses);
admin_route.get("/company-addresses", adminController.getCompanyAddressWithBankDetails);
admin_route.get("/company-address/:id", adminController.getCompanyAddressById);
admin_route.post("/addOrUpdate-company-address", adminController.addUpdateCountryAddresses);
admin_route.post("/deleteCountryAddress/:id", adminController.deleteCountryAddress);
admin_route.post("/addUpdateNewFreightQuoteInvoice", adminController.addUpdateNewFreightQuoteInvoice);
admin_route.post("/GetNewFreightQuoteInvoiceById", adminController.GetNewFreightQuoteInvoiceById);
admin_route.get("/getAllNewFreightQuoteInvoices", adminController.getAllNewFreightQuoteInvoices);
admin_route.post("/deleteNewFreightQuoteInvoice/:quote_invoice_id", adminController.deleteNewFreightQuoteInvoiceById);

admin_route.post("/createQuoteInvoice", adminController.createQuoteInvoice);
admin_route.get("/getFreightOrderList", adminController.getFreightOrderList);
admin_route.get("/getFreightNumberList", adminController.getFreightNumberList);
admin_route.post("/getCustomerQuotesReport", adminController.getCustomerQuotesReport);
admin_route.post("/getCustomerInvoicesReport", adminController.getCustomerInvoicesReport);
admin_route.post("/getCustomerBalancesOutstandingReport", adminController.getCustomerBalancesOutstandingReport);
admin_route.post("/getCustomerReceiptsReport", adminController.getCustomerReceiptsReport);
admin_route.post("/GetCustomerQuoteReportById", adminController.GetCustomerQuoteReportById);
admin_route.post("/getCustomerQuotesByItemReport", adminController.getCustomerQuotesByItemReport);
admin_route.post("/getSalesByCustomerReport", adminController.getSalesByCustomerReport);
admin_route.post("/getQuoteBySalesCustomerReport", adminController.getQuoteByCustomerReport);
admin_route.post("/getSalesByCustomerSummaryReport", adminController.getSalesByCustomerSummaryReport);
admin_route.post("/getSalesByItemReport", adminController.GetSalesByItemReport);
admin_route.post("/getSalesBySalesRepReport", adminController.getSalesBySalesRepReport);
admin_route.post("/getQuotesSalesBySalesRepReport", adminController.getQuotesSalesBySalesRepReport);
admin_route.post("/getSupplierBalancesDaysOutstandingReport", adminController.getSupplierBalancesDaysOutstandingReport);
admin_route.post("/getCustomerBalancesDaysOutstandingReport", adminController.getCustomerBalancesDaysOutstandingReport);
admin_route.post("/getSupplierWarehouseDaysOutstandingReport", adminController.getSupplierWarehouseDaysOutstandingReport);
admin_route.post("/getWarehouseDaysOutstandingReport", adminController.getWarehouseDaysOutstandingReport);
admin_route.post("/getSupplierInvoicesReport", adminController.getSupplierInvoicesReport);
admin_route.post("/getCustomerStatementReport", adminController.getCustomerStatementReport);

admin_route.post("/qouteEstimateDetailsByFreight", adminController.qouteEstimateDetailsByFreight);    // for PDF
admin_route.get("/getBatchReport/:batch_id", adminController.getBatchReport);
admin_route.post("/newSalesByCustomerReport", adminController.newSalesByCustomerReport);
admin_route.post("/newSalesByCustomerOrderReport", adminController.newSalesByCustomerOrderReport);
admin_route.post("/newSalesByItemReport", adminController.newSalesByItemReport);
admin_route.post("/newSalesByItemOrderReport", adminController.newSalesByItemOrderReport);
admin_route.post("/newSalesBySalesRepReport", adminController.newSalesBySalesRepReport);
admin_route.post("/newSalesBySalesRepOrderReport", adminController.newSalesBySalesRepOrderReport);

module.exports = admin_route;
