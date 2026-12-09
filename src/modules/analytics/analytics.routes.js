const express = require('express');
const analyticsController = require('./analytics.controller');
const { authGuard, optionalAuth, requireRole } = require('../../middlewares/authGuard');
const { validate } = require('../../middlewares/validator');
const {
    analyticsOutreachSchema,
    analyticsContactCustomerSchema
} = require('../../../shared/validations');

const router = express.Router();

// Public / optional-auth journey event ingestion (supports JSON & sendBeacon text/plain JSON)
router.post(
    '/track',
    express.text({ type: 'text/plain', limit: '64kb' }),
    optionalAuth,
    (req, res, next) => analyticsController.track(req, res, next)
);

// Admin-only Customer Funnel, Drop-Off & Outreach Endpoints
router.get(
    '/customers',
    authGuard,
    requireRole('admin'),
    (req, res, next) => analyticsController.getCustomerDashboard(req, res, next)
);

router.get(
    '/sessions/:sessionId',
    authGuard,
    requireRole('admin'),
    (req, res, next) => analyticsController.getSessionDetail(req, res, next)
);

router.patch(
    '/sessions/:sessionId/outreach',
    authGuard,
    requireRole('admin'),
    validate(analyticsOutreachSchema),
    (req, res, next) => analyticsController.updateOutreach(req, res, next)
);

router.post(
    '/customers/:id/contact',
    authGuard,
    requireRole('admin'),
    validate(analyticsContactCustomerSchema),
    (req, res, next) => analyticsController.contactCustomer(req, res, next)
);

module.exports = router;
