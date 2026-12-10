const express = require('express');
const fleetRegistryController = require('./fleetRegistry.controller');
const { authGuard, optionalAuth, requireRole } = require('../../middlewares/authGuard');
const { validate } = require('../../middlewares/validator');
const {
    staffRegisterSchema,
    ownerAddVehicleSchema,
    approveVehicleSchema,
    approveDriverSchema,
    approveOrganizationSchema,
    renewDocumentSchema,
    completeFlashProfileSchema
} = require('../../../shared/validations');

const router = express.Router();

router.post('/staff-register', authGuard, requireRole('admin'), validate(staffRegisterSchema), (req, res, next) => fleetRegistryController.staffRegister(req, res, next));
router.post('/register', optionalAuth, validate(staffRegisterSchema), (req, res, next) => fleetRegistryController.publicRegister(req, res, next));
router.get('/my-profile-status', authGuard, requireRole('owner', 'driver'), (req, res, next) => fleetRegistryController.getMyProfileStatus(req, res, next));
router.post('/complete-flash-profile', express.json({ limit: '25mb' }), authGuard, requireRole('owner', 'driver'), validate(completeFlashProfileSchema), (req, res, next) => fleetRegistryController.completeFlashProfile(req, res, next));
router.post('/owner-add-vehicle', authGuard, requireRole('owner', 'driver', 'admin'), validate(ownerAddVehicleSchema), (req, res, next) => fleetRegistryController.ownerAddVehicle(req, res, next));

router.get('/vehicles', authGuard, requireRole('admin', 'owner', 'driver'), (req, res, next) => fleetRegistryController.listVehicles(req, res, next));
router.get('/vehicles/:id/eligible-drivers', authGuard, requireRole('admin'), (req, res, next) => fleetRegistryController.getEligibleDrivers(req, res, next));
router.get('/vehicles/:id', authGuard, requireRole('admin', 'owner', 'driver'), (req, res, next) => fleetRegistryController.getVehicleDetail(req, res, next));
router.get('/drivers', authGuard, requireRole('admin', 'owner', 'driver'), (req, res, next) => fleetRegistryController.listDrivers(req, res, next));

router.get('/organizations', authGuard, requireRole('admin'), (req, res, next) => fleetRegistryController.listOrganizations(req, res, next));
router.get('/organizations/:id', authGuard, requireRole('admin'), (req, res, next) => fleetRegistryController.getOrganizationDetail(req, res, next));

router.patch('/vehicles/:id/approve', authGuard, requireRole('admin'), validate(approveVehicleSchema), (req, res, next) => fleetRegistryController.approveVehicle(req, res, next));
router.patch('/vehicles/:id/renew-document', authGuard, requireRole('owner', 'driver', 'admin'), validate(renewDocumentSchema), (req, res, next) => fleetRegistryController.renewVehicleDocument(req, res, next));
router.patch('/drivers/:id/approve', authGuard, requireRole('admin'), validate(approveDriverSchema), (req, res, next) => fleetRegistryController.approveDriver(req, res, next));
router.patch('/organizations/:id/approve', authGuard, requireRole('admin'), validate(approveOrganizationSchema), (req, res, next) => fleetRegistryController.approveOrganization(req, res, next));

module.exports = router;
