const { randomUUID } = require('crypto');
const db = require('../../config/db');
const env = require('../../config/env');
const { AppError } = require('../../middlewares/errorHandler');
const bookingsRepo = require('../bookings/bookings.repository');
const paymentsRepo = require('./payments.repository');
const gatewaysAdapter = require('./gateways.adapter');
const customerActivityService = require('../users/customerActivity.service');
const platformService = require('../platform/platform.service');

const PROVIDER_LABELS = {
    cash: 'Cash on Completion',
    bkash_manual: 'bKash Manual Transfer',
    nagad_manual: 'Nagad Manual Transfer',
    rocket_manual: 'Rocket Manual Transfer',
    bank_manual: 'Bank Transfer (Manual)',
    sslcommerz: 'SSLCommerz Online Gateway',
    bkash: 'bKash Tokenized Checkout',
    nagad: 'Nagad Online Gateway'
};

function parseBookingPayable(booking) {
    if (!booking) return 0;
    if (booking.quoteStatus === 'awaiting_quote') return 0;
    if (Number(booking.advanceAmount) > 0) return Number(booking.advanceAmount);
    if (Number(booking.customerTotalPrice) > 0) return Number(booking.customerTotalPrice);
    const digits = String(booking.price || '').replace(/[^\d.]/g, '');
    return Number(digits) || 0;
}

class PaymentsService {
    setSocketIO(io) {
        this.io = io;
    }

    async getAvailableMethods() {
        const gwStatus = gatewaysAdapter.getStatus();
        const settings = await platformService.getSettings();
        const payCfg = settings.payments || {};

        const cashEnabled = payCfg.cashEnabled !== false;
        const manualEnabled = payCfg.manualEnabled !== false;
        const automatedEnabled = payCfg.automatedEnabled === true;

        const bkashNum = payCfg.manualBkashNumber !== undefined ? String(payCfg.manualBkashNumber).trim() : (env.MANUAL_PAYMENT.bkashNumber || '');
        const nagadNum = payCfg.manualNagadNumber !== undefined ? String(payCfg.manualNagadNumber).trim() : (env.MANUAL_PAYMENT.nagadNumber || '');
        const rocketNum = payCfg.manualRocketNumber !== undefined ? String(payCfg.manualRocketNumber).trim() : (env.MANUAL_PAYMENT.rocketNumber || '');
        const bankAcc = payCfg.manualBankAccount !== undefined ? String(payCfg.manualBankAccount).trim() : (env.MANUAL_PAYMENT.bankAccount || '');

        const manual = [
            {
                id: 'bkash_manual',
                mode: 'manual',
                label: 'bKash',
                fullLabel: 'bKash Manual Payment',
                accountType: payCfg.manualBkashType || 'Personal (Send Money)',
                accountNumber: bkashNum,
                instructions: payCfg.manualBkashInstructions || 'Open bKash App -> Send Money -> Enter exact amount & confirm, then enter Sender Number & TrxID below.',
                description: bkashNum
                    ? `${payCfg.manualBkashType || 'Send Money'} to ${bkashNum} and enter TrxID for admin verification`
                    : 'bKash number is being updated by administrator',
                requiresProof: true,
                enabled: manualEnabled && payCfg.manualBkashEnabled !== false && Boolean(bkashNum)
            },
            {
                id: 'nagad_manual',
                mode: 'manual',
                label: 'Nagad',
                fullLabel: 'Nagad Manual Payment',
                accountType: payCfg.manualNagadType || 'Personal (Send Money)',
                accountNumber: nagadNum,
                instructions: payCfg.manualNagadInstructions || 'Open Nagad App -> Send Money -> Enter exact amount & confirm, then enter Sender Number & TrxID below.',
                description: nagadNum
                    ? `${payCfg.manualNagadType || 'Send Money'} to ${nagadNum} and enter TrxID for admin verification`
                    : 'Nagad number is being updated by administrator',
                requiresProof: true,
                enabled: manualEnabled && payCfg.manualNagadEnabled !== false && Boolean(nagadNum)
            },
            {
                id: 'cash',
                mode: 'cash',
                label: 'Cash on Completion',
                description: 'Pay chauffeur directly upon journey completion',
                requiresProof: false,
                enabled: cashEnabled
            },
            {
                id: 'bank_manual',
                mode: 'manual',
                label: 'Bank Transfer (Manual)',
                accountType: 'Bank Deposit / BEFTN',
                accountNumber: bankAcc,
                instructions: payCfg.manualBankInstructions || 'Transfer to our official bank account and enter Account Title & Bank Reference ID below.',
                description: bankAcc || 'Bank account details pending',
                requiresProof: true,
                enabled: manualEnabled && payCfg.manualBankEnabled === true && Boolean(bankAcc)
            }
        ];

        if (rocketNum || payCfg.manualRocketEnabled) {
            manual.splice(2, 0, {
                id: 'rocket_manual',
                mode: 'manual',
                label: 'Rocket',
                fullLabel: 'Rocket Manual Transfer',
                accountType: payCfg.manualRocketType || 'Personal (Send Money)',
                accountNumber: rocketNum,
                instructions: 'Open Rocket App -> Send Money -> Enter exact amount, then enter Sender Number & TrxID below.',
                description: `Send Money to ${rocketNum || 'N/A'} and enter TrxID for admin verification`,
                requiresProof: true,
                enabled: manualEnabled && Boolean(payCfg.manualRocketEnabled) && Boolean(rocketNum)
            });
        }

        const automated = [
            {
                id: 'sslcommerz',
                mode: 'gateway',
                label: gwStatus.sslcommerz.label,
                enabledByAdmin: automatedEnabled && payCfg.sslcommerzEnabled === true,
                configured: gwStatus.sslcommerz.configured,
                enabled: automatedEnabled && payCfg.sslcommerzEnabled === true && gwStatus.sslcommerz.configured,
                isLive: gwStatus.sslcommerz.isLive
            },
            {
                id: 'bkash',
                mode: 'gateway',
                label: gwStatus.bkash.label,
                enabledByAdmin: automatedEnabled && payCfg.bkashGatewayEnabled === true,
                configured: gwStatus.bkash.configured,
                enabled: automatedEnabled && payCfg.bkashGatewayEnabled === true && gwStatus.bkash.configured
            },
            {
                id: 'nagad',
                mode: 'gateway',
                label: gwStatus.nagad.label,
                enabledByAdmin: automatedEnabled && payCfg.nagadGatewayEnabled === true,
                configured: gwStatus.nagad.configured,
                enabled: automatedEnabled && payCfg.nagadGatewayEnabled === true && gwStatus.nagad.configured
            }
        ];

        return {
            controls: {
                cashEnabled,
                manualEnabled,
                automatedEnabled,
                defaultMethod: payCfg.defaultMethod || 'mfs'
            },
            manual,
            automated,
            anyGatewayConfigured: automatedEnabled && automated.some(g => g.enabled)
        };
    }

    async listPayments(filters = {}, user) {
        const isAdmin = user?.role === 'admin';
        const query = {
            status: filters.status || undefined,
            mode: filters.mode || undefined,
            provider: filters.provider || undefined,
            bookingId: filters.bookingId || undefined,
            search: filters.search || undefined,
            limit: Math.min(200, Math.max(1, parseInt(filters.limit, 10) || 100)),
            offset: Math.max(0, parseInt(filters.offset, 10) || 0)
        };
        if (!isAdmin) {
            query.customerId = user.userId;
        }
        return await paymentsRepo.findAll(query);
    }

    async submitManualPayment(payload, user) {
        const settings = await platformService.getSettings();
        const payCfg = settings.payments || {};
        if (payload.provider === 'cash' && payCfg.cashEnabled === false) {
            throw new AppError('Cash on Completion is currently disabled by administrator.', 403);
        }
        if (payload.provider !== 'cash' && payCfg.manualEnabled === false) {
            throw new AppError('Manual payments are currently disabled by administrator.', 403);
        }
        if (payload.provider === 'bkash_manual' && payCfg.manualBkashEnabled === false) {
            throw new AppError('Manual bKash payment is currently disabled by administrator.', 403);
        }
        if (payload.provider === 'nagad_manual' && payCfg.manualNagadEnabled === false) {
            throw new AppError('Manual Nagad payment is currently disabled by administrator.', 403);
        }
        if (payload.provider === 'rocket_manual' && !payCfg.manualRocketEnabled) {
            throw new AppError('Manual Rocket payment is currently disabled by administrator.', 403);
        }
        if (payload.provider === 'bank_manual' && payCfg.manualBankEnabled !== true) {
            throw new AppError('Manual Bank transfer is currently disabled by administrator.', 403);
        }

        const booking = await bookingsRepo.findById(payload.bookingId);
        if (!booking || booking.deletedAt) {
            throw new AppError('Booking not found', 404);
        }
        if (user.role !== 'admin') {
            let isOwner = booking.customerId === user.userId;
            if (!isOwner && booking.customerPhone) {
                const dbUser = await db.queryOne('SELECT phone FROM users WHERE id = ?', [user.userId]).catch(() => null);
                const norm = p => { const d = String(p || '').replace(/\D/g, ''); return d.length >= 6 ? (d.startsWith('880') && d.length >= 13 ? '0' + d.slice(3) : d) : null; };
                const uNorm = norm(dbUser?.phone);
                const bNorm = norm(booking.customerPhone);
                if (uNorm && bNorm && uNorm === bNorm) isOwner = true;
            }
            if (!isOwner) {
                throw new AppError('Forbidden: You can only submit payment for your own booking', 403);
            }
        }
        if (booking.paymentStatus === 'paid') {
            throw new AppError('This booking is already marked as paid', 409);
        }

        const isCash = payload.provider === 'cash';
        const expectedAmount = parseBookingPayable(booking);
        if (!isCash && booking.quoteStatus === 'awaiting_quote' && !(Number(payload.amount) > 0)) {
            throw new AppError('Quote is awaiting admin pricing before advance payment can be submitted', 400);
        }

        const amount = Number(payload.amount) > 0 ? Number(payload.amount) : expectedAmount;
        if (!isCash && expectedAmount > 0 && payload.amount !== undefined && Number(payload.amount) > 0 && Number(payload.amount) < expectedAmount) {
            throw new AppError(`Payment amount (৳${payload.amount}) cannot be less than required payable amount (৳${expectedAmount}).`, 400);
        }
        const cleanTrxId = isCash ? null : String(payload.transactionId || '').trim().toUpperCase();
        const cleanSender = isCash ? null : String(payload.senderPhone || '').trim();

        if (!isCash && cleanTrxId) {
            const dup = await paymentsRepo.findByProviderAndTrxId(payload.provider, cleanTrxId);
            if (dup && dup.status !== 'rejected') {
                throw new AppError(`Transaction ID '${cleanTrxId}' has already been submitted for ${PROVIDER_LABELS[payload.provider]}.`, 409);
            }
        }

        const now = new Date().toISOString();
        const paymentId = `pay-${randomUUID().slice(0, 12)}`;
        const mode = isCash ? 'cash' : 'manual';
        const paymentStatus = isCash ? 'unpaid' : 'pending_verification';
        const methodLabel = PROVIDER_LABELS[payload.provider] || payload.provider;

        const created = await db.transaction(async (tx) => {
            const row = await paymentsRepo.create({
                id: paymentId,
                bookingId: booking.id,
                customerId: booking.customerId || user.userId,
                amount,
                currency: 'BDT',
                mode,
                provider: payload.provider,
                status: paymentStatus,
                senderPhone: cleanSender,
                transactionId: cleanTrxId,
                proofNote: payload.proofNote || null,
                createdAt: now,
                updatedAt: now
            }, tx);

            await tx.execute(
                `UPDATE bookings
                 SET paymentMethod = ?, transactionRef = ?, paymentMode = ?, paymentStatus = ?
                 WHERE id = ?`,
                [
                    methodLabel,
                    cleanTrxId || booking.transactionRef || null,
                    mode,
                    paymentStatus,
                    booking.id
                ]
            );

            await tx.execute(
                `INSERT INTO notifications (id, userId, title, message, type, isRead, createdAt)
                 VALUES (?, ?, ?, ?, ?, 0, ?)`,
                [
                    `notif-${randomUUID().slice(0, 8)}`,
                    'admin',
                    isCash ? 'Cash on Completion Selected' : 'Manual Payment Pending Verification',
                    isCash
                        ? `Booking #${booking.id.slice(0, 8)} selected Cash on Completion (৳${amount}).`
                        : `Booking #${booking.id.slice(0, 8)} submitted ${methodLabel} TrxID ${cleanTrxId} (৳${amount}) from ${cleanSender}. Review & verify in Payments.`,
                    isCash ? 'info' : 'warning',
                    now
                ]
            );

            return row;
        });

        await customerActivityService.recordActivity({
            customerId: booking.customerId || user.userId,
            bookingId: booking.id,
            activityType: isCash ? 'PAYMENT_CASH_SELECTED' : 'PAYMENT_MANUAL_SUBMITTED',
            title: isCash ? 'Selected Cash on Completion' : `Submitted ${methodLabel} Proof`,
            description: isCash
                ? `Pay ৳${amount} to chauffeur on trip completion`
                : `TrxID: ${cleanTrxId} · Sender: ${cleanSender} · Amount: ৳${amount} (Awaiting Admin Verification)`,
            amount: `৳${amount}`,
            status: paymentStatus,
            actorId: user.userId,
            actorRole: user.role
        });

        const updatedBooking = await bookingsRepo.findById(booking.id);
        if (this.io && updatedBooking) {
            const evt = {
                id: updatedBooking.id,
                status: updatedBooking.status,
                paymentStatus: updatedBooking.paymentStatus
            };
            this.io.to('admin').emit('booking_updated', evt);
            if (updatedBooking.customerId) this.io.to(`user_${updatedBooking.customerId}`).emit('booking_updated', evt);
            if (updatedBooking.ownerId) this.io.to(`owner_${updatedBooking.ownerId}`).emit('booking_updated', evt);
        }
        return { payment: created, booking: updatedBooking };
    }

    async verifyManualPayment(paymentId, { action, note }, adminUser) {
        if (adminUser?.role !== 'admin') {
            throw new AppError('Forbidden: Admin access required to verify payments', 403);
        }

        const existing = await paymentsRepo.findById(paymentId);
        if (!existing) {
            throw new AppError('Payment record not found', 404);
        }
        if (existing.mode === 'gateway') {
            throw new AppError('Automated gateway payments are verified via provider callback/IPN', 400);
        }

        if (action === 'approve' && existing.status === 'paid') {
            const booking = await bookingsRepo.findById(existing.bookingId);
            return { payment: existing, booking, alreadySettled: true };
        }
        if (action === 'reject' && existing.status === 'paid') {
            throw new AppError('Cannot reject a payment that is already verified as paid', 409);
        }

        const now = new Date().toISOString();
        const methodLabel = PROVIDER_LABELS[existing.provider] || existing.provider;

        const result = await db.transaction(async (tx) => {
            const booking = await bookingsRepo.findById(existing.bookingId, tx);
            if (!booking) {
                throw new AppError('Linked booking not found', 404);
            }

            if (action === 'approve') {
                const updatedPay = await paymentsRepo.updateFields(paymentId, {
                    status: 'paid',
                    verifiedBy: adminUser.userId,
                    verifiedAt: now,
                    rejectionReason: null,
                    proofNote: note || existing.proofNote || null,
                    updatedAt: now
                }, tx);

                const nextStatus = booking.status === 'Pending' ? 'Confirmed' : booking.status;
                const nextQuoteStatus = ((booking.quoteStatus === 'priced' || booking.quoteStatus === 'quoted') && (Number(booking.advanceAmount) > 0 || booking.serviceType === 'event_wedding'))
                    ? 'confirmed'
                    : booking.quoteStatus;

                await tx.execute(
                    `UPDATE bookings
                     SET paymentStatus = 'paid',
                         paymentMode = 'manual',
                         paymentMethod = ?,
                         transactionRef = ?,
                         status = ?,
                         quoteStatus = ?
                     WHERE id = ?`,
                    [
                        methodLabel,
                        existing.transactionId || booking.transactionRef || null,
                        nextStatus,
                        nextQuoteStatus,
                        booking.id
                    ]
                );

                if (booking.customerId) {
                    await tx.execute(
                        `INSERT INTO notifications (id, userId, title, message, type, isRead, createdAt)
                         VALUES (?, ?, ?, ?, ?, 0, ?)`,
                        [
                            `notif-${randomUUID().slice(0, 8)}`,
                            booking.customerId,
                            'Payment Verified & Confirmed',
                            `Your ${methodLabel} payment (TrxID: ${existing.transactionId || 'Cash'}, ৳${existing.amount}) for Booking #${booking.id.slice(0, 8)} has been verified.`,
                            'success',
                            now
                        ]
                    );
                }

                return { payment: updatedPay, nextStatus };
            }

            // Reject branch
            const reason = note || 'Payment reference could not be matched with our merchant statement.';
            const updatedPay = await paymentsRepo.updateFields(paymentId, {
                status: 'rejected',
                verifiedBy: adminUser.userId,
                verifiedAt: now,
                rejectionReason: reason,
                updatedAt: now
            }, tx);

            await tx.execute(
                `UPDATE bookings
                 SET paymentStatus = 'rejected', paymentMode = 'manual'
                 WHERE id = ?`,
                [booking.id]
            );

            if (booking.customerId) {
                await tx.execute(
                    `INSERT INTO notifications (id, userId, title, message, type, isRead, createdAt)
                     VALUES (?, ?, ?, ?, ?, 0, ?)`,
                    [
                        `notif-${randomUUID().slice(0, 8)}`,
                        booking.customerId,
                        'Manual Payment Verification Failed',
                        `Your ${methodLabel} submission (TrxID: ${existing.transactionId || 'N/A'}) for Booking #${booking.id.slice(0, 8)} could not be verified: ${reason}`,
                        'warning',
                        now
                    ]
                );
            }

            return { payment: updatedPay, reason };
        });

        const updatedBooking = await bookingsRepo.findById(existing.bookingId);
        await customerActivityService.recordActivity({
            customerId: updatedBooking?.customerId || existing.customerId,
            bookingId: existing.bookingId,
            activityType: action === 'approve' ? 'PAYMENT_VERIFIED' : 'PAYMENT_REJECTED',
            title: action === 'approve' ? `Payment Verified (৳${existing.amount})` : 'Manual Payment Rejected',
            description: action === 'approve'
                ? `${methodLabel} TrxID ${existing.transactionId || 'Cash'} verified by admin`
                : `${methodLabel} TrxID ${existing.transactionId || 'N/A'} rejected: ${result.reason}`,
            amount: `৳${existing.amount}`,
            status: action === 'approve' ? 'paid' : 'rejected',
            actorId: adminUser.userId,
            actorRole: adminUser.role
        });

        if (this.io && updatedBooking) {
            const evt = { id: updatedBooking.id, status: updatedBooking.status, paymentStatus: updatedBooking.paymentStatus };
            this.io.to('admin').emit('booking_updated', evt);
            if (updatedBooking.customerId) this.io.to(`user_${updatedBooking.customerId}`).emit('booking_updated', evt);
            if (updatedBooking.ownerId) this.io.to(`owner_${updatedBooking.ownerId}`).emit('booking_updated', evt);
        }

        return { payment: result.payment, booking: updatedBooking };
    }

    async initGatewayPayment({ bookingId, provider, amount, returnPage = 'checkout' }, user, clientIp = '127.0.0.1') {
        const settings = await platformService.getSettings();
        const payCfg = settings.payments || {};
        if (payCfg.automatedEnabled === false) {
            throw new AppError('Automated payment gateways are currently turned off by administrator.', 403);
        }
        if (
            (provider === 'sslcommerz' && payCfg.sslcommerzEnabled === false) ||
            (provider === 'bkash' && payCfg.bkashGatewayEnabled === false) ||
            (provider === 'nagad' && payCfg.nagadGatewayEnabled === false)
        ) {
            throw new AppError(`Payment gateway '${provider}' is currently disabled by administrator.`, 403);
        }
        const booking = await bookingsRepo.findById(bookingId);
        if (!booking || booking.deletedAt) {
            throw new AppError('Booking not found', 404);
        }
        if (user.role !== 'admin') {
            let isOwner = booking.customerId === user.userId;
            if (!isOwner && booking.customerPhone) {
                const dbUser = await db.queryOne('SELECT phone FROM users WHERE id = ?', [user.userId]).catch(() => null);
                const norm = p => { const d = String(p || '').replace(/\D/g, ''); return d.length >= 6 ? (d.startsWith('880') && d.length >= 13 ? '0' + d.slice(3) : d) : null; };
                const uNorm = norm(dbUser?.phone);
                const bNorm = norm(booking.customerPhone);
                if (uNorm && bNorm && uNorm === bNorm) isOwner = true;
            }
            if (!isOwner) {
                throw new AppError('Forbidden: You can only pay for your own booking', 403);
            }
        }
        if (booking.paymentStatus === 'paid') {
            throw new AppError('This booking has already been paid', 409);
        }
        if (booking.quoteStatus === 'awaiting_quote') {
            throw new AppError('This quote is awaiting admin pricing before online payment', 400);
        }

        const expectedPayable = parseBookingPayable(booking);
        if (expectedPayable > 0 && Number(amount) > 0 && Number(amount) < expectedPayable) {
            throw new AppError(`Payment amount (৳${amount}) cannot be less than required payable amount (৳${expectedPayable}).`, 400);
        }
        const payableAmount = expectedPayable > 0 ? Math.max(expectedPayable, Number(amount) || 0) : (Number(amount) || 0);
        if (!(payableAmount > 0)) {
            throw new AppError('Unable to determine a positive payable fare for this booking', 400);
        }

        if (!gatewaysAdapter.isConfigured(provider)) {
            const statusMap = gatewaysAdapter.getStatus();
            const missing = statusMap[provider]?.missingEnv || [];
            throw new AppError(
                `Automated gateway '${provider}' is not configured yet. Missing environment variables: ${missing.join(', ')}. Please configure credentials in .env or select Manual MFS / Cash payment.`,
                503
            );
        }

        const now = new Date().toISOString();
        const paymentId = `RWN${Date.now().toString(36).toUpperCase()}${randomUUID().slice(0, 6).toUpperCase()}`;
        const appBase = String(env.APP_URL || 'http://localhost:3000').replace(/\/$/, '');

        const safeReturnPage = returnPage === 'customer-panel' ? 'customer-panel' : 'checkout';
        await paymentsRepo.create({
            id: paymentId,
            bookingId: booking.id,
            customerId: booking.customerId || user.userId,
            amount: payableAmount,
            currency: 'BDT',
            mode: 'gateway',
            provider,
            status: 'initiated',
            proofNote: safeReturnPage,
            createdAt: now,
            updatedAt: now
        });

        try {
            let session;
            if (provider === 'sslcommerz') {
                session = await gatewaysAdapter.initSSLCommerz({
                    tranId: paymentId,
                    amount: payableAmount,
                    currency: 'BDT',
                    customerName: booking.customerName,
                    customerEmail: user.email || `${(booking.customerPhone || 'customer').replace(/\W/g, '')}@rownaa.com`,
                    customerPhone: booking.customerPhone,
                    pickupLocation: booking.pickupLocation,
                    productName: booking.service || 'Rownaa Chauffeur Booking',
                    successUrl: `${appBase}/api/payments/callback/sslcommerz/success`,
                    failUrl: `${appBase}/api/payments/callback/sslcommerz/fail`,
                    cancelUrl: `${appBase}/api/payments/callback/sslcommerz/cancel`,
                    ipnUrl: `${appBase}/api/payments/ipn/sslcommerz`
                });
            } else if (provider === 'bkash') {
                session = await gatewaysAdapter.initBkash({
                    tranId: paymentId,
                    amount: payableAmount,
                    customerPhone: booking.customerPhone,
                    customerId: booking.customerId,
                    callbackUrl: `${appBase}/api/payments/callback/bkash/return`
                });
            } else if (provider === 'nagad') {
                session = await gatewaysAdapter.initNagad({
                    tranId: paymentId,
                    bookingId: booking.id,
                    amount: payableAmount,
                    clientIp,
                    callbackUrl: `${appBase}/api/payments/callback/nagad/return`
                });
            }

            await paymentsRepo.updateFields(paymentId, {
                gatewaySessionKey: session.sessionKey,
                gatewayUrl: session.gatewayUrl,
                updatedAt: new Date().toISOString()
            });

            await bookingsRepo.updateFields(booking.id, {
                paymentMode: 'gateway',
                paymentMethod: PROVIDER_LABELS[provider]
            });

            return {
                paymentId,
                bookingId: booking.id,
                provider,
                amount: payableAmount,
                currency: 'BDT',
                gatewayUrl: session.gatewayUrl
            };
        } catch (err) {
            await paymentsRepo.updateFields(paymentId, {
                status: 'failed',
                rejectionReason: err.message,
                updatedAt: new Date().toISOString()
            });
            throw new AppError(`Gateway initialization failed (${provider}): ${err.message}`, 502);
        }
    }

    async _settleGatewayVerification(payment, verification, rawPayload) {
        if (!verification.valid) {
            if (payment.status !== 'paid') {
                await paymentsRepo.updateFields(payment.id, {
                    status: 'failed',
                    rawCallbackJson: JSON.stringify(rawPayload),
                    rejectionReason: 'Gateway verification returned invalid status',
                    updatedAt: new Date().toISOString()
                });
            }
            return { settled: false, reason: 'verification_failed', payment };
        }

        if (String(verification.currency || 'BDT').toUpperCase() !== String(payment.currency || 'BDT').toUpperCase()) {
            throw new AppError('Gateway currency mismatch detected', 400);
        }
        if (Math.abs(Number(verification.amount) - Number(payment.amount)) > 1) {
            throw new AppError(`Gateway amount mismatch (expected ৳${payment.amount}, received ৳${verification.amount})`, 400);
        }

        const now = new Date().toISOString();
        const methodLabel = PROVIDER_LABELS[payment.provider] || payment.provider;
        const trxRef = verification.bankTranId || verification.valId || payment.id;

        const outcome = await db.transaction(async (tx) => {
            const freshPay = await paymentsRepo.findById(payment.id, tx);
            if (!freshPay) throw new AppError('Payment record missing during settlement', 404);
            if (freshPay.status === 'paid') {
                return { alreadySettled: true, payment: freshPay };
            }

            const updatedPay = await paymentsRepo.updateFields(payment.id, {
                status: 'paid',
                gatewayValId: verification.valId || null,
                transactionId: trxRef,
                rawCallbackJson: JSON.stringify(rawPayload),
                verifiedBy: `gateway:${payment.provider}`,
                verifiedAt: now,
                rejectionReason: null,
                updatedAt: now
            }, tx);

            const booking = await bookingsRepo.findById(freshPay.bookingId, tx);
            if (booking) {
                const nextStatus = booking.status === 'Pending' ? 'Confirmed' : booking.status;
                const nextQuoteStatus = ((booking.quoteStatus === 'priced' || booking.quoteStatus === 'quoted') && (Number(booking.advanceAmount) > 0 || booking.serviceType === 'event_wedding'))
                    ? 'confirmed'
                    : booking.quoteStatus;

                await tx.execute(
                    `UPDATE bookings
                     SET paymentStatus = 'paid',
                         paymentMode = 'gateway',
                         paymentMethod = ?,
                         transactionRef = ?,
                         status = ?,
                         quoteStatus = ?
                     WHERE id = ?`,
                    [methodLabel, trxRef, nextStatus, nextQuoteStatus, booking.id]
                );

                if (booking.customerId) {
                    await tx.execute(
                        `INSERT INTO notifications (id, userId, title, message, type, isRead, createdAt)
                         VALUES (?, ?, ?, ?, ?, 0, ?)`,
                        [
                            `notif-${randomUUID().slice(0, 8)}`,
                            booking.customerId,
                            'Online Payment Successful',
                            `Your ${methodLabel} payment of ৳${freshPay.amount} (Ref: ${trxRef}) for Booking #${booking.id.slice(0, 8)} is confirmed.`,
                            'success',
                            now
                        ]
                    );
                }

                await tx.execute(
                    `INSERT INTO notifications (id, userId, title, message, type, isRead, createdAt)
                     VALUES (?, ?, ?, ?, ?, 0, ?)`,
                    [
                        `notif-${randomUUID().slice(0, 8)}`,
                        'admin',
                        'Automated Gateway Payment Received',
                        `Booking #${booking.id.slice(0, 8)} paid ৳${freshPay.amount} via ${methodLabel} (Ref: ${trxRef}).`,
                        'success',
                        now
                    ]
                );
            }

            return { alreadySettled: false, payment: updatedPay };
        });

        if (!outcome.alreadySettled) {
            await customerActivityService.recordActivity({
                customerId: payment.customerId,
                bookingId: payment.bookingId,
                activityType: 'PAYMENT_GATEWAY_PAID',
                title: `Online Payment Confirmed (৳${payment.amount})`,
                description: `Paid via ${methodLabel} · Ref: ${trxRef}`,
                amount: `৳${payment.amount}`,
                status: 'paid',
                actorId: `gateway:${payment.provider}`,
                actorRole: 'system'
            });
            if (this.io) {
                const evt = { id: payment.bookingId, paymentStatus: 'paid', status: 'Confirmed' };
                this.io.to('admin').emit('booking_updated', evt);
                if (payment.customerId) this.io.to(`user_${payment.customerId}`).emit('booking_updated', evt);
                const linkedBkg = await bookingsRepo.findById(payment.bookingId).catch(() => null);
                if (linkedBkg?.ownerId) this.io.to(`owner_${linkedBkg.ownerId}`).emit('booking_updated', evt);
            }
        }

        return { settled: true, alreadySettled: outcome.alreadySettled, payment: outcome.payment };
    }

    async handleGatewayCallback(provider, outcome, query = {}, body = {}) {
        const merged = { ...query, ...body };
        let payment = null;

        if (provider === 'sslcommerz') {
            if (merged.tran_id) payment = await paymentsRepo.findById(merged.tran_id);
        } else if (provider === 'bkash') {
            if (merged.paymentID) payment = await paymentsRepo.findByGatewaySessionKey(merged.paymentID);
        } else if (provider === 'nagad') {
            if (merged.payment_ref_id) payment = await paymentsRepo.findByGatewaySessionKey(merged.payment_ref_id);
            else if (merged.order_id) payment = await paymentsRepo.findAll({ provider: 'nagad', limit: 20 }).then(rows => rows.find(r => r.id.replace(/[^A-Za-z0-9]/g, '').slice(0, 20) === merged.order_id));
        }

        if (!payment) {
            return { result: 'failed', returnPage: 'checkout', bookingId: '', paymentId: '', reason: 'payment_not_found' };
        }

        const returnPage = payment.proofNote === 'customer-panel' ? 'customer-panel' : 'checkout';

        if (outcome === 'fail' || outcome === 'cancel' || merged.status === 'failure' || merged.status === 'cancel' || merged.status === 'Cancelled' || merged.status === 'Failed') {
            const isCancel = outcome === 'cancel' || String(merged.status || '').toLowerCase().startsWith('cancel');
            if (payment.status !== 'paid') {
                await paymentsRepo.updateFields(payment.id, {
                    status: isCancel ? 'cancelled' : 'failed',
                    rawCallbackJson: JSON.stringify(merged),
                    updatedAt: new Date().toISOString()
                });
                await bookingsRepo.updateFields(payment.bookingId, {
                    paymentStatus: isCancel ? 'unpaid' : 'failed'
                });
            }
            return { result: isCancel ? 'cancelled' : 'failed', returnPage, bookingId: payment.bookingId, paymentId: payment.id };
        }

        if (!gatewaysAdapter.isConfigured(provider)) {
            return { result: 'failed', returnPage, bookingId: payment.bookingId, paymentId: payment.id, reason: 'gateway_unconfigured' };
        }

        try {
            let verification;
            if (provider === 'sslcommerz') {
                if (!merged.val_id) throw new Error('Missing SSLCommerz val_id');
                verification = await gatewaysAdapter.validateSSLCommerz({ valId: merged.val_id });
                if (verification.tranId && verification.tranId !== payment.id) {
                    throw new Error('SSLCommerz tran_id mismatch');
                }
            } else if (provider === 'bkash') {
                const pid = merged.paymentID || payment.gatewaySessionKey;
                verification = await gatewaysAdapter.executeBkash({ paymentId: pid });
            } else if (provider === 'nagad') {
                const refId = merged.payment_ref_id || payment.gatewaySessionKey;
                verification = await gatewaysAdapter.verifyNagad({ paymentRefId: refId });
            }

            const settled = await this._settleGatewayVerification(payment, verification, merged);
            return {
                result: settled.settled ? 'success' : 'failed',
                returnPage,
                bookingId: payment.bookingId,
                paymentId: payment.id
            };
        } catch (err) {
            if (payment.status !== 'paid') {
                await paymentsRepo.updateFields(payment.id, {
                    status: 'failed',
                    rejectionReason: err.message,
                    rawCallbackJson: JSON.stringify(merged),
                    updatedAt: new Date().toISOString()
                });
            }
            return { result: 'failed', returnPage, bookingId: payment.bookingId, paymentId: payment.id, reason: err.message };
        }
    }

    async handleGatewayIpn(provider, body = {}) {
        if (provider !== 'sslcommerz') {
            throw new AppError(`IPN not supported for provider '${provider}'`, 400);
        }
        if (!gatewaysAdapter.isConfigured('sslcommerz')) {
            throw new AppError('SSLCommerz is not configured', 503);
        }
        const tranId = body.tran_id;
        const valId = body.val_id;
        if (!tranId || !valId) {
            throw new AppError('Missing tran_id or val_id in IPN payload', 400);
        }
        const payment = await paymentsRepo.findById(tranId);
        if (!payment) {
            throw new AppError('Payment transaction not found', 404);
        }
        const verification = await gatewaysAdapter.validateSSLCommerz({ valId });
        if (verification.tranId && verification.tranId !== payment.id) {
            throw new AppError('IPN tran_id mismatch', 400);
        }
        return await this._settleGatewayVerification(payment, verification, body);
    }
}

module.exports = new PaymentsService();
