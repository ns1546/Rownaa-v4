const express = require('express');
const authController = require('./auth.controller');
const { authGuard, optionalAuth, requireRole } = require('../../middlewares/authGuard');
const { validate } = require('../../middlewares/validator');
const {
    loginSchema,
    registerSchema,
    changePasswordSchema,
    forgotPasswordSchema,
    verifyEmailSchema,
    resendVerificationSchema,
    resetPasswordSchema,
    googleAuthSchema,
    requestLoginCodeSchema,
    verifyLoginCodeSchema
} = require('../../../shared/validations');

const router = express.Router();

router.get('/providers', (req, res, next) => authController.providers(req, res, next));
router.post('/register', validate(registerSchema), (req, res, next) => authController.register(req, res, next));
router.post('/verify-email', validate(verifyEmailSchema), (req, res, next) => authController.verifyEmail(req, res, next));
router.post('/resend-verification', validate(resendVerificationSchema), (req, res, next) => authController.resendVerification(req, res, next));
router.post('/login', validate(loginSchema), (req, res, next) => authController.login(req, res, next));
router.post('/request-login-code', validate(requestLoginCodeSchema), (req, res, next) => authController.requestLoginCode(req, res, next));
router.post('/verify-login-code', validate(verifyLoginCodeSchema), (req, res, next) => authController.verifyLoginCode(req, res, next));
router.post('/google', validate(googleAuthSchema), (req, res, next) => authController.googleAuth(req, res, next));
router.get('/google/start', (req, res, next) => authController.googleOAuthStart(req, res, next));
router.get('/google/callback', (req, res, next) => authController.googleOAuthCallback(req, res, next));
router.post('/forgot-password', validate(forgotPasswordSchema), (req, res, next) => authController.forgotPassword(req, res, next));
router.post('/reset-password', validate(resetPasswordSchema), (req, res, next) => authController.resetPassword(req, res, next));
router.put('/password', authGuard, validate(changePasswordSchema), (req, res, next) => authController.changePassword(req, res, next));
router.get('/me', optionalAuth, (req, res, next) => authController.me(req, res, next));
router.post('/logout', (req, res) => authController.logout(req, res));
router.get('/blocked', authGuard, requireRole('admin'), (req, res, next) => authController.getBlockedLogins(req, res, next));
router.post('/unblock', authGuard, requireRole('admin'), (req, res, next) => authController.unblockLogin(req, res, next));
router.get('/health', (req, res) => res.json({ status: 'ok', service: 'auth-service' }));

module.exports = router;
