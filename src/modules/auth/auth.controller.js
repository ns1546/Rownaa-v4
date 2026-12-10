const authService = require('./auth.service');
const { getCookieOptions } = require('../../utils/cookieOptions');

function sanitizeSafeRedirect(raw, role = null) {
    if (!raw || typeof raw !== 'string') return null;
    if (!/^[a-z0-9_-]+\.html(\?[^#]*)?(#.*)?$/i.test(raw)) return null;
    if (!role) {
        if (raw.includes('admin') || raw.includes('owner') || raw.includes('driver-panel')) return null;
        return raw;
    }
    const isPartnerOrAdmin = role === 'owner' || role === 'driver' || role === 'admin';
    if (raw.includes('admin') && role !== 'admin') return null;
    if (raw.includes('owner') && !isPartnerOrAdmin) return null;
    if (raw.includes('driver-panel') && !isPartnerOrAdmin) return null;
    return raw;
}

function sanitizeSourcePage(raw) {
    if (!raw || typeof raw !== 'string') return 'login-sliding.html';
    const allowed = ['login-sliding.html', 'login.html', 'register.html', 'login-cinematic.html', 'checkout.html'];
    const clean = raw.split('?')[0].split('#')[0].trim();
    return allowed.includes(clean) ? clean : 'login-sliding.html';
}

function extractRequestOrigin(req) {
    const host = req.get && req.get('host');
    if (!host) return null;
    const xfProto = String(req.headers?.['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
    const proto = xfProto || (req.secure ? 'https' : (req.protocol || 'http'));
    return `${proto}://${host}`;
}

class AuthController {
    async providers(req, res, next) {
        try {
            const info = await authService.getAuthProviders(extractRequestOrigin(req));
            res.json({ success: true, ...info });
        } catch (err) {
            next(err);
        }
    }

    async register(req, res, next) {
        try {
            const { name, username, email, password, role, phone } = req.body;
            const result = await authService.register({ name, username, email, password, role, phone });

            if (result.requiresEmailVerification) {
                return res.status(200).json({
                    success: true,
                    requiresEmailVerification: true,
                    emailSent: result.emailSent,
                    smtpConfigured: result.smtpConfigured,
                    message: 'Account created! Enter the 6-digit verification code sent to your email.',
                    role: result.user.role,
                    user: result.user
                });
            }

            res.cookie('token', result.token, getCookieOptions(req));
            res.json({
                success: true,
                requiresEmailVerification: false,
                message: 'Account registered successfully',
                role: result.user.role,
                user: result.user,
                token: result.token
            });
        } catch (err) {
            next(err);
        }
    }

    async verifyEmail(req, res, next) {
        try {
            const { user, token } = await authService.verifyEmail(req.body);
            res.cookie('token', token, getCookieOptions(req));
            res.json({
                success: true,
                message: 'Email verified successfully! You are now signed in.',
                role: user.role,
                user,
                token
            });
        } catch (err) {
            next(err);
        }
    }

    async resendVerification(req, res, next) {
        try {
            const result = await authService.resendVerificationCode(req.body);
            res.json(result);
        } catch (err) {
            next(err);
        }
    }

    async login(req, res, next) {
        try {
            const { username, password } = req.body;
            const { user, token } = await authService.login({ username, password });

            res.cookie('token', token, getCookieOptions(req));
            res.json({
                success: true,
                message: 'Authentication successful',
                role: user.role,
                user,
                token
            });
        } catch (err) {
            if (err.code === 'EMAIL_NOT_VERIFIED') {
                return res.status(403).json({
                    success: false,
                    code: 'EMAIL_NOT_VERIFIED',
                    email: err.email || null,
                    error: err.message
                });
            }
            if (err.code === 'LOGIN_CODE_REQUIRED') {
                return res.status(403).json({
                    success: false,
                    requiresLoginCode: true,
                    code: 'LOGIN_CODE_REQUIRED',
                    email: err.email || null,
                    error: err.message
                });
            }
            next(err);
        }
    }

    async requestLoginCode(req, res, next) {
        try {
            const result = await authService.requestLoginCode(req.body.identifier);
            res.json(result);
        } catch (err) {
            next(err);
        }
    }

    async verifyLoginCode(req, res, next) {
        try {
            const { user, token } = await authService.verifyLoginCode(req.body);
            res.cookie('token', token, getCookieOptions(req));
            res.json({
                success: true,
                message: 'Signed in via Email Verification Code',
                role: user.role,
                user,
                token
            });
        } catch (err) {
            next(err);
        }
    }

    async googleAuth(req, res, next) {
        try {
            const { user, token, isNewUser } = await authService.authenticateWithGoogleCredential(req.body);
            res.cookie('token', token, getCookieOptions(req));
            res.json({
                success: true,
                isNewUser,
                message: isNewUser ? 'Google account registered and signed in' : 'Signed in with Google',
                role: user.role,
                user,
                token
            });
        } catch (err) {
            next(err);
        }
    }

    async googleOAuthStart(req, res, next) {
        const sourcePage = sanitizeSourcePage(req.query.source);
        try {
            const rawRole = String(req.query.role || 'customer').toLowerCase();
            const role = rawRole === 'owner' ? 'owner' : (rawRole === 'driver' ? 'driver' : 'customer');
            const redirectPage = (req.query.redirect && /^[a-z0-9_-]+\.html(\?[^#]*)?(#.*)?$/i.test(String(req.query.redirect)))
                ? String(req.query.redirect)
                : '';
            const reqOrigin = extractRequestOrigin(req);
            const { authUrl, signedState } = await authService.buildGoogleOAuthStartUrl({
                role,
                redirectPage,
                sourcePage: sourcePage.split('?')[0],
                reqOrigin
            });
            res.cookie('oauth_state', signedState, getCookieOptions(req, 10 * 60 * 1000));
            res.redirect(302, authUrl);
        } catch (err) {
            const msg = err?.message || 'Google Sign-In is unavailable.';
            if (req.headers.accept && req.headers.accept.includes('application/json') && !req.headers.accept.includes('text/html')) {
                return next(err);
            }
            const sep = sourcePage.includes('?') ? '&' : '?';
            res.redirect(302, `/${sourcePage}${sep}oauthError=${encodeURIComponent(msg)}`);
        }
    }

    async googleOAuthCallback(req, res, next) {
        const opts = getCookieOptions(req, 0);
        try {
            const expectedState = req.cookies?.oauth_state || '';
            res.clearCookie('oauth_state', {
                httpOnly: opts.httpOnly,
                secure: opts.secure,
                sameSite: opts.sameSite
            });
            const { user, token, redirectPage } = await authService.completeGoogleOAuthCallback({
                code: req.query.code,
                state: req.query.state,
                expectedState,
                oauthError: req.query.error,
                oauthErrorDesc: req.query.error_description,
                reqOrigin: extractRequestOrigin(req)
            });
            res.cookie('token', token, getCookieOptions(req));
            const fallback = (user.role === 'owner' || user.role === 'driver')
                ? 'owner-panel.html'
                : ((user.role === 'admin' || user.role === 'staff') ? 'admin-panel.html' : 'customer-panel.html');
            const dest = sanitizeSafeRedirect(redirectPage, user.role) || fallback;
            res.redirect(302, `/${dest}`);
        } catch (err) {
            console.error('[Auth] Google OAuth callback failed:', err?.message || err);
            const targetPage = sanitizeSourcePage(err?.sourcePage || 'login-sliding.html').split('?')[0];
            const safeReason = err.statusCode && err.statusCode < 500
                ? (err.message || 'Google sign-in failed. Please verify your account or try again.')
                : 'Google sign-in service is temporarily unavailable.';
            res.redirect(302, `/${targetPage}?oauthError=${encodeURIComponent(safeReason)}`);
        }
    }

    async me(req, res, next) {
        try {
            if (!req.user) {
                return res.status(401).json({ success: false, error: 'Not authenticated' });
            }
            const user = await authService.getProfile(req.user.userId);
            res.json({
                success: true,
                user
            });
        } catch (err) {
            next(err);
        }
    }

    async logout(req, res) {
        const opts = getCookieOptions(req);
        res.clearCookie('token', {
            httpOnly: opts.httpOnly,
            secure: opts.secure,
            sameSite: opts.sameSite
        });
        res.clearCookie('rownaa_token', {
            httpOnly: opts.httpOnly,
            secure: opts.secure,
            sameSite: opts.sameSite
        });
        res.json({
            success: true,
            message: 'Session closed successfully'
        });
    }

    async forgotPassword(req, res, next) {
        try {
            const result = await authService.requestPasswordReset(req.body?.identifier || req.body?.username || req.body?.email || req.body?.phone);
            res.json(result);
        } catch (err) {
            next(err);
        }
    }

    async resetPassword(req, res, next) {
        try {
            const result = await authService.resetPassword(req.body);
            res.json(result);
        } catch (err) {
            next(err);
        }
    }

    async changePassword(req, res, next) {
        try {
            const result = await authService.changePassword(req.user.userId, req.body);
            res.json(result);
        } catch (err) {
            next(err);
        }
    }
    async getBlockedLogins(req, res, next) {
        try {
            const blocked = authService.getBlockedLogins();
            res.json({ success: true, count: blocked.length, blocked });
        } catch (err) { next(err); }
    }

    async unblockLogin(req, res, next) {
        try {
            const target = req.body?.key || req.body?.identifier || req.params?.identifier || '';
            const result = authService.unblockLogin(target);
            if (typeof req.app?.locals?.clearAuthBuckets === 'function') {
                req.app.locals.clearAuthBuckets();
            }
            res.json({ success: true, message: 'Account restriction cleared.', ...result });
        } catch (err) { next(err); }
    }
}

module.exports = new AuthController();
