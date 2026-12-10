const express = require('express');
const router = express.Router();
const dispatchController = require('./dispatch.controller');
const { authGuard, optionalAuth, requireRole } = require('../../middlewares/authGuard');
const { validate } = require('../../middlewares/validator');
const { dispatchNearbySchema, dispatchEstimateSchema, telemetryPingSchema } = require('../../../shared/validations');

// Public or Authenticated: Admin-governed POI geocoding, reverse geocoding, road routing & nearby cars
router.get('/geocode', optionalAuth, dispatchController.geocode);
router.get('/reverse', optionalAuth, dispatchController.reverse);
router.post('/route', optionalAuth, dispatchController.route);
router.post('/nearby', optionalAuth, validate(dispatchNearbySchema), dispatchController.findNearby);
router.post('/estimate', optionalAuth, validate(dispatchEstimateSchema), dispatchController.estimate);

// Authenticated: live fleet & customer locations snapshot + GPS telemetry ping
router.get('/live-map', authGuard, dispatchController.liveMap);
router.get('/metrics', authGuard, requireRole('admin'), dispatchController.metrics);
router.post('/telemetry/ping', authGuard, requireRole('driver', 'owner', 'admin'), validate(telemetryPingSchema), dispatchController.telemetryPing);

module.exports = router;
