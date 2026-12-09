const { randomUUID } = require('crypto');
const analyticsRepo = require('./analytics.repository');
const db = require('../../config/db');
const { AppError } = require('../../middlewares/errorHandler');
const { sanitizePlainText } = require('../../utils/sanitize');
const customerActivityService = require('../users/customerActivity.service');
const smsService = require('../sms/sms.service');
const emailService = require('../../infrastructure/emailService');
const notificationsService = require('../notifications/notifications.service');

const FUNNEL_STAGES = [
    { key: 'visit', rank: 1, label: 'Site Visit' },
    { key: 'explore', rank: 2, label: 'Fleet / Service Browsed' },
    { key: 'car_select', rank: 3, label: 'Vehicle Selected' },
    { key: 'checkout_start', rank: 4, label: 'Entered Checkout' },
    { key: 'checkout_details', rank: 5, label: 'Filled Route & Details' },
    { key: 'checkout_payment', rank: 6, label: 'Payment Selection' },
    { key: 'auth_gate', rank: 7, label: 'Sign-In / OTP Gate' },
    { key: 'order_placed', rank: 8, label: 'Order Confirmed' }
];

const STALE_ACTIVE_MS = 15 * 60 * 1000;

function parseFareNumber(priceVal) {
    if (priceVal === null || priceVal === undefined) return 0;
    const n = Number(String(priceVal).replace(/[^\d.]/g, ''));
    return Number.isFinite(n) ? n : 0;
}

function normalizePhoneTail(raw) {
    const digits = String(raw || '').replace(/\D/g, '');
    if (digits.length < 6) return null;
    return digits.startsWith('880') && digits.length >= 13 ? `0${digits.slice(3)}` : digits;
}

function cleanField(val, maxLen = 200) {
    if (val === undefined || val === null) return null;
    const s = sanitizePlainText(String(val), '').slice(0, maxLen).trim();
    return s || null;
}

function classifyEffectiveOutcome(session, nowMs) {
    if (session.outcome === 'converted' || session.bookingId || session.furthestStageRank >= 8) {
        return 'converted';
    }
    if (session.outcome === 'dropped') return 'dropped';
    const updatedMs = Date.parse(session.updatedAt || session.createdAt || '');
    if (Number.isFinite(updatedMs) && (nowMs - updatedMs) > STALE_ACTIVE_MS) {
        return 'dropped';
    }
    return 'active';
}

function formatSectionLabel(section) {
    const map = {
        hero_console: 'Home: Booking Console',
        fleet_browse: 'Find Cars: Browsing / Filters',
        car_selected: 'Find Cars: Vehicle Selected',
        find_cars_modal: 'Find Cars: Contact Modal',
        checkout_loaded: 'Checkout: Initial Load',
        checkout_service_type: 'Checkout: Service & Vehicle',
        checkout_passenger_info: 'Checkout: Passenger Info',
        checkout_route_pickup: 'Checkout: Pickup & Dropoff',
        checkout_schedule: 'Checkout: Date & Time',
        checkout_promo_voucher: 'Checkout: Promo / Vouchers',
        checkout_payment_method: 'Checkout: Payment Method / TrxID',
        checkout_submit_attempt: 'Checkout: Submit Attempt',
        checkout_validation_error: 'Checkout: Form Validation Error',
        checkout_auth_gate: 'Checkout: Login / Register Gate',
        checkout_auth_gate_signin: 'Checkout: Auth Gate Sign-In',
        checkout_auth_gate_register: 'Checkout: Auth Gate Register',
        checkout_auth_gate_otp: 'Checkout: Email/SMS OTP Verify',
        checkout_confirmed: 'Checkout: Order Confirmed',
        portal_book_start: 'Customer Portal: Opened Get a Ride',
        portal_book_route: 'Customer Portal: Pickup & Dropoff',
        portal_book_schedule: 'Customer Portal: Date & Time',
        portal_book_vehicle: 'Customer Portal: Vehicle Selection',
        portal_book_payment: 'Customer Portal: Payment Selection',
        portal_pay_modal: 'Customer Portal: Payment Proof Modal',
        portal_book_error: 'Customer Portal: Validation / Submit Error',
        portal_booking_confirmed: 'Customer Portal: Order Confirmed',
        register_form: 'Register: Account Form',
        register_otp: 'Register: OTP Verification',
        login_form: 'Login: Sign-In Form',
        customer_portal: 'Customer Portal'
    };
    return map[section] || String(section || 'unknown').replace(/_/g, ' ');
}

function inferDropFriction(session) {
    if (session.dropReason) return session.dropReason;
    const err = String(session.lastError || '').toLowerCase();
    const sec = String(session.lastSection || '').toLowerCase();
    if (err.includes('otp') || err.includes('verification') || sec.includes('otp')) {
        return 'OTP / Verification Friction';
    }
    if (err.includes('trxid') || err.includes('sender') || err.includes('payment') || sec.includes('payment')) {
        return 'Payment / MFS Friction';
    }
    if (sec.includes('auth_gate') || sec.includes('login') || sec.includes('register')) {
        return 'Account / Login Gate Drop';
    }
    if (err.includes('phone') || err.includes('pickup') || err.includes('required') || sec.includes('validation_error')) {
        return 'Form Validation / Missing Info';
    }
    if (sec.includes('promo') || sec.includes('route') || sec.includes('checkout_loaded')) {
        return 'Price Check / Comparing Fare';
    }
    if (sec.includes('fleet') || sec.includes('find_cars')) {
        return 'Browsing Fleet / Checking Options';
    }
    return 'Session Left / Inactivity';
}

class AnalyticsService {
    async trackBatch(payload, authUser = null) {
        const sessionId = cleanField(payload.sessionId, 80);
        if (!sessionId) {
            throw new AppError('sessionId is required', 400);
        }

        // Only attach customerId when the authenticated user is a customer (never pollute customer funnels with admin/driver)
        const customerId = authUser && authUser.role === 'customer' ? String(authUser.userId) : null;
        if (authUser && ['admin', 'owner', 'driver'].includes(authUser.role)) {
            return { tracked: false, reason: 'non_customer_role_ignored' };
        }

        const rawEvents = Array.isArray(payload.events) && payload.events.length > 0
            ? payload.events
            : [{
                page: payload.page || 'index.html',
                section: payload.section || 'page_loaded',
                stage: payload.stage || 'visit',
                eventType: payload.eventType || 'page_view',
                label: payload.label || '',
                metadata: payload.metadata
            }];

        const events = rawEvents.map(ev => ({
            page: cleanField(ev.page, 120) || 'index.html',
            section: cleanField(ev.section, 120) || 'page_loaded',
            stage: ev.stage || 'visit',
            eventType: ev.eventType || 'page_view',
            label: cleanField(ev.label, 240) || '',
            metadata: ev.metadata && typeof ev.metadata === 'object' ? ev.metadata : null
        }));

        const lastEvent = events[events.length - 1];
        let highestRank = 1;
        let highestStage = 'visit';
        let hasExit = false;
        let hasConversion = false;

        for (const ev of events) {
            const rank = analyticsRepo.getStageRank(ev.stage);
            if (rank >= highestRank) {
                highestRank = rank;
                highestStage = ev.stage;
            }
            if (ev.eventType === 'exit') hasExit = true;
            if (ev.eventType === 'conversion' || ev.stage === 'order_placed') hasConversion = true;
        }

        const cleanBookingId = cleanField(payload.bookingId, 80);
        const sessionUpdate = {
            sessionId,
            customerId,
            leadName: cleanField(payload.leadName, 120),
            leadPhone: cleanField(payload.leadPhone, 40),
            leadEmail: cleanField(payload.leadEmail, 120)?.toLowerCase() || null,
            currentPage: cleanField(payload.page, 120) || lastEvent.page,
            lastSection: cleanField(payload.section, 120) || lastEvent.section,
            furthestStage: highestStage,
            serviceInterest: cleanField(payload.serviceInterest, 120),
            vehicleInterest: cleanField(payload.vehicleInterest, 160),
            pickupInterest: cleanField(payload.pickupInterest, 240),
            dropoffInterest: cleanField(payload.dropoffInterest, 240),
            estimatedFare: cleanField(payload.estimatedFare, 80),
            lastError: cleanField(payload.lastError, 300),
            deviceType: payload.deviceType || null,
            referrer: cleanField(payload.referrer, 300),
            durationSeconds: Number.isFinite(Number(payload.durationSeconds)) ? Number(payload.durationSeconds) : 0,
            bookingId: cleanBookingId,
            isExit: hasExit && !hasConversion && !cleanBookingId
        };

        const session = await analyticsRepo.upsertSessionAndInsertEvents(sessionUpdate, events);

        if (customerId && (events.some(e => e.eventType === 'auth_gate_open' || e.eventType === 'error') || sessionUpdate.isExit)) {
            const milestone = sessionUpdate.isExit && session.furthestStageRank >= 4 && session.outcome !== 'converted'
                ? {
                    activityType: 'CHECKOUT_DROPPED',
                    title: `Dropped at ${formatSectionLabel(session.lastSection)}`,
                    description: `${session.vehicleInterest || session.serviceInterest || 'Trip'} · ${session.pickupInterest || 'No pickup'} → ${session.dropoffInterest || 'No dropoff'}${session.lastError ? ` · Error: ${session.lastError}` : ''}`,
                    status: 'Dropped'
                }
                : null;
            if (milestone) {
                customerActivityService.recordActivity({
                    customerId,
                    activityType: milestone.activityType,
                    title: milestone.title,
                    description: milestone.description,
                    serviceType: session.serviceInterest,
                    vehicleName: session.vehicleInterest,
                    pickupLocation: session.pickupInterest,
                    dropoffLocation: session.dropoffInterest,
                    amount: session.estimatedFare,
                    status: milestone.status,
                    actorId: customerId,
                    actorRole: 'customer',
                    metadata: { sessionId, lastSection: session.lastSection }
                }).catch(() => {});
            }
        }

        return { tracked: true, sessionId: session.sessionId, outcome: session.outcome };
    }

    async getCustomerAnalyticsDashboard(filters = {}) {
        const { sessions: rawSessions, customers, bookings, drivers = [], payments = [] } = await analyticsRepo.getRawAnalyticsSnapshot();
        const nowMs = Date.now();

        const userById = new Map();
        for (const c of customers) userById.set(c.id, c);

        const driverById = new Map();
        const driverByPhone = new Map();
        const driverByName = new Map();
        for (const d of drivers) {
            if (d.id) driverById.set(d.id, d);
            const norm = normalizePhoneTail(d.phone);
            if (norm) driverByPhone.set(norm, d);
            if (d.name) driverByName.set(String(d.name).trim().toLowerCase(), d);
        }
        const resolveBookingDriver = (b) => {
            if (!b) return null;
            let matched = b.driverId && driverById.get(b.driverId);
            if (!matched && b.driverPhone) matched = driverByPhone.get(normalizePhoneTail(b.driverPhone));
            if (!matched && b.driverName) matched = driverByName.get(String(b.driverName).trim().toLowerCase());
            if (!matched && !b.driverId && !b.driverName) return null;
            return {
                driverId: matched?.id || b.driverId || null,
                driverName: sanitizePlainText(matched?.name || b.driverName || 'Assigned Driver', 'Driver'),
                driverPhone: matched?.phone || b.driverPhone || null
            };
        };

        // Latest payment per bookingId for accurate incomplete-order classification
        const latestPaymentByBooking = new Map();
        for (const p of payments) {
            if (p && p.bookingId && !latestPaymentByBooking.has(p.bookingId)) {
                latestPaymentByBooking.set(p.bookingId, p);
            }
        }

        // Normalize session effective outcome & enrich with linked customer user if available
        const enrichedSessions = rawSessions.map(s => {
            const linkedUser = s.customerId ? userById.get(s.customerId) : null;
            const effectiveOutcome = classifyEffectiveOutcome(s, nowMs);
            const displayName = s.leadName || linkedUser?.name || (linkedUser?.username ? `User (${linkedUser.username})` : null) || 'Anonymous Visitor';
            const displayPhone = s.leadPhone || linkedUser?.phone || null;
            const displayEmail = s.leadEmail || linkedUser?.email || (linkedUser?.username && String(linkedUser.username).includes('@') ? linkedUser.username : null);
            return {
                ...s,
                effectiveOutcome,
                displayName: sanitizePlainText(displayName, 'Visitor'),
                displayPhone,
                displayEmail,
                hasContact: Boolean(displayPhone || displayEmail || s.customerId),
                lastSectionLabel: formatSectionLabel(s.lastSection),
                inferredReason: inferDropFriction(s)
            };
        });

        // Map bookings per customerId and normalized phone
        const bookingsByCustomer = new Map();
        const bookingsByPhone = new Map();
        for (const b of bookings) {
            if (b.customerId) {
                if (!bookingsByCustomer.has(b.customerId)) bookingsByCustomer.set(b.customerId, []);
                bookingsByCustomer.get(b.customerId).push(b);
            }
            const normPhone = normalizePhoneTail(b.customerPhone);
            if (normPhone) {
                if (!bookingsByPhone.has(normPhone)) bookingsByPhone.set(normPhone, []);
                bookingsByPhone.get(normPhone).push(b);
            }
        }

        const latestSessionByCustomer = new Map();
        for (const s of enrichedSessions) {
            if (s.customerId && !latestSessionByCustomer.has(s.customerId)) {
                latestSessionByCustomer.set(s.customerId, s);
            }
        }

        // Segment registered customers: Made ID vs Ordered
        const madeIdNeverOrdered = [];
        const orderedCustomers = [];

        for (const c of customers) {
            const normPhone = normalizePhoneTail(c.phone);
            const byId = bookingsByCustomer.get(c.id) || [];
            const byPhone = normPhone ? (bookingsByPhone.get(normPhone) || []) : [];
            const mergedMap = new Map();
            for (const b of [...byId, ...byPhone]) mergedMap.set(b.id, b);
            const userBookings = Array.from(mergedMap.values());

            const latestSess = latestSessionByCustomer.get(c.id) || null;
            const cleanName = sanitizePlainText(c.name, c.username || 'Customer');
            const emailVal = c.email || (c.username && String(c.username).includes('@') ? c.username : null);

            if (userBookings.length === 0) {
                madeIdNeverOrdered.push({
                    id: c.id,
                    name: cleanName,
                    username: c.username,
                    phone: c.phone || null,
                    email: emailVal,
                    emailVerified: c.emailVerified === undefined || c.emailVerified === null ? true : Boolean(c.emailVerified),
                    authProvider: c.authProvider || 'local',
                    status: c.status || 'approved',
                    zones: c.zones || 'Dhaka',
                    createdAt: c.createdAt,
                    lastTrackedPage: latestSess?.currentPage || null,
                    lastTrackedSection: latestSess?.lastSection || null,
                    lastTrackedSectionLabel: latestSess ? latestSess.lastSectionLabel : 'No web session captured yet',
                    lastError: latestSess?.lastError || null,
                    vehicleInterest: latestSess?.vehicleInterest || null,
                    serviceInterest: latestSess?.serviceInterest || null,
                    outreachStatus: latestSess?.outreachStatus || 'uncontacted',
                    dropReason: latestSess?.dropReason || (c.emailVerified === 0 ? 'Pending Email/OTP Verification' : null),
                    latestSessionId: latestSess?.sessionId || null,
                    lastSeenAt: latestSess?.updatedAt || c.createdAt
                });
            } else {
                let completedOrders = 0;
                let cancelledOrders = 0;
                let totalSpent = 0;
                for (const b of userBookings) {
                    const st = String(b.status || '').toLowerCase();
                    if (st === 'completed') completedOrders++;
                    else if (st === 'cancelled' || st === 'rejected') cancelledOrders++;
                    if (st !== 'cancelled' && st !== 'rejected') {
                        totalSpent += Number(b.customerTotalPrice) || parseFareNumber(b.price);
                    }
                }
                const lastBkg = userBookings[0];
                const drvInfo = resolveBookingDriver(userBookings.find(ub => ub.driverId || ub.driverName) || lastBkg);
                orderedCustomers.push({
                    id: c.id,
                    name: cleanName,
                    username: c.username,
                    phone: c.phone || lastBkg?.customerPhone || null,
                    email: emailVal,
                    status: c.status || 'approved',
                    createdAt: c.createdAt,
                    totalOrders: userBookings.length,
                    completedOrders,
                    cancelledOrders,
                    activeOrders: userBookings.length - completedOrders - cancelledOrders,
                    totalSpent,
                    lastOrderAt: lastBkg?.createdAt || null,
                    lastService: lastBkg?.service || null,
                    lastVehicle: lastBkg?.vehicle || null,
                    lastRoute: lastBkg ? `${lastBkg.pickupLocation || 'Pickup'} → ${lastBkg.dropoffLocation || 'Dropoff'}` : null,
                    lastDriverId: drvInfo?.driverId || null,
                    lastDriverName: drvInfo?.driverName || null,
                    lastDriverPhone: drvInfo?.driverPhone || null,
                    lastTrackedSectionLabel: latestSess ? latestSess.lastSectionLabel : null
                });
            }
        }

        // Compute Funnel & Drop-offs
        const totalSessions = enrichedSessions.length;
        const droppedSessions = enrichedSessions.filter(s => s.effectiveOutcome === 'dropped');
        const convertedSessions = enrichedSessions.filter(s => s.effectiveOutcome === 'converted');
        const activeSessions = enrichedSessions.filter(s => s.effectiveOutcome === 'active');
        const checkoutSessions = enrichedSessions.filter(s => s.furthestStageRank >= 4);
        const checkoutDropped = droppedSessions.filter(s => s.furthestStageRank >= 4);
        const abandonedCheckoutLeads = enrichedSessions.filter(
            s => s.furthestStageRank >= 4 && s.effectiveOutcome !== 'converted'
        );
        const recoverableCheckoutLeads = abandonedCheckoutLeads.filter(s => s.hasContact);

        const funnel = FUNNEL_STAGES.map((st, idx) => {
            const reached = enrichedSessions.filter(s => s.furthestStageRank >= st.rank).length;
            const prevReached = idx === 0
                ? totalSessions
                : enrichedSessions.filter(s => s.furthestStageRank >= FUNNEL_STAGES[idx - 1].rank).length;
            const fellHere = enrichedSessions.filter(
                s => s.effectiveOutcome === 'dropped' && s.furthestStageRank === st.rank
            ).length;
            const conversionFromPrev = prevReached > 0 ? Number(((reached / prevReached) * 100).toFixed(1)) : 0;
            const dropRateHere = reached > 0 ? Number(((fellHere / reached) * 100).toFixed(1)) : 0;
            return {
                stage: st.key,
                label: st.label,
                rank: st.rank,
                reached,
                fellHere,
                conversionFromPrev,
                dropRateHere
            };
        });

        // Drop-off by exact section ("where customers fall")
        const sectionMap = new Map();
        for (const s of droppedSessions) {
            const sec = s.lastSection || 'unknown';
            if (!sectionMap.has(sec)) {
                sectionMap.set(sec, {
                    section: sec,
                    label: formatSectionLabel(sec),
                    page: s.currentPage || 'index.html',
                    count: 0,
                    withContact: 0,
                    sampleErrors: []
                });
            }
            const entry = sectionMap.get(sec);
            entry.count++;
            if (s.hasContact) entry.withContact++;
            if (s.lastError && entry.sampleErrors.length < 3 && !entry.sampleErrors.includes(s.lastError)) {
                entry.sampleErrors.push(s.lastError);
            }
        }
        const dropOffBySection = Array.from(sectionMap.values())
            .map(item => ({
                ...item,
                sharePct: droppedSessions.length > 0 ? Number(((item.count / droppedSessions.length) * 100).toFixed(1)) : 0
            }))
            .sort((a, b) => b.count - a.count);

        // Drop-off by Service
        const serviceMap = new Map();
        for (const s of checkoutSessions) {
            const svc = s.serviceInterest || 'general';
            if (!serviceMap.has(svc)) {
                serviceMap.set(svc, { service: svc, starts: 0, converted: 0, dropped: 0 });
            }
            const item = serviceMap.get(svc);
            item.starts++;
            if (s.effectiveOutcome === 'converted') item.converted++;
            else if (s.effectiveOutcome === 'dropped') item.dropped++;
        }
        const dropOffByService = Array.from(serviceMap.values())
            .map(item => ({
                ...item,
                dropRate: item.starts > 0 ? Number(((item.dropped / item.starts) * 100).toFixed(1)) : 0
            }))
            .sort((a, b) => b.starts - a.starts);

        // Why customers didn't use service (reasons)
        const reasonMap = new Map();
        for (const s of droppedSessions) {
            const reason = s.inferredReason || 'Unknown';
            reasonMap.set(reason, (reasonMap.get(reason) || 0) + 1);
        }
        const dropReasons = Array.from(reasonMap.entries())
            .map(([reason, count]) => ({
                reason,
                count,
                sharePct: droppedSessions.length > 0 ? Number(((count / droppedSessions.length) * 100).toFixed(1)) : 0
            }))
            .sort((a, b) => b.count - a.count);

        // Device breakdown
        const deviceMap = new Map();
        for (const s of enrichedSessions) {
            const dev = s.deviceType || 'desktop';
            if (!deviceMap.has(dev)) deviceMap.set(dev, { device: dev, sessions: 0, converted: 0, dropped: 0 });
            const item = deviceMap.get(dev);
            item.sessions++;
            if (s.effectiveOutcome === 'converted') item.converted++;
            else if (s.effectiveOutcome === 'dropped') item.dropped++;
        }
        const deviceBreakdown = Array.from(deviceMap.values());

        // ============================================================
        // UNIFIED INCOMPLETE ORDER TRACKING (Bookings + Abandoned Carts)
        // ============================================================
        const sessionByBookingId = new Map();
        for (const s of enrichedSessions) {
            if (s.bookingId && !sessionByBookingId.has(s.bookingId)) {
                sessionByBookingId.set(s.bookingId, s);
            }
        }

        const incompleteBookings = [];
        for (const b of bookings) {
            const st = String(b.status || '').trim();
            const stLower = st.toLowerCase();
            if (stLower === 'completed' || stLower === 'ongoing' || stLower === 'active' || stLower === 'on trip' || stLower === 'in progress') {
                continue;
            }
            const pay = latestPaymentByBooking.get(b.id) || null;
            const paySt = String(pay?.status || b.paymentStatus || 'unpaid').toLowerCase();
            const payMethod = String(pay?.provider || b.paymentMethod || '').toLowerCase();
            const linkedUser = b.customerId ? userById.get(b.customerId) : null;
            const linkedSess = sessionByBookingId.get(b.id) || (b.customerId ? latestSessionByCustomer.get(b.customerId) : null) || null;
            const amount = Number(b.customerTotalPrice) || parseFareNumber(b.price) || Number(pay?.amount) || 0;
            const ageMin = b.createdAt ? Math.max(0, Math.round((nowMs - (Date.parse(b.createdAt) || nowMs)) / 60000)) : 0;

            let incompleteCategory = 'awaiting_approval';
            let incompleteStageLabel = 'Pending Admin Approval';
            let severity = 'medium';
            let reasonOrError = '';

            if (stLower === 'cancelled' || stLower === 'rejected') {
                incompleteCategory = 'cancelled_pre_trip';
                incompleteStageLabel = st === 'Rejected' ? 'Booking Rejected' : 'Cancelled Pre-Trip';
                severity = 'low';
                reasonOrError = pay?.rejectionReason || 'Cancelled before trip completion';
            } else if (paySt === 'failed' || paySt === 'rejected') {
                incompleteCategory = 'payment_failed';
                incompleteStageLabel = 'Payment Failed / Rejected';
                severity = 'high';
                reasonOrError = pay?.rejectionReason || 'Gateway/Manual payment verification failed';
            } else if (paySt === 'initiated') {
                incompleteCategory = 'payment_abandoned';
                incompleteStageLabel = 'Gateway Abandoned Mid-Pay';
                severity = 'high';
                reasonOrError = `Started ${pay?.provider || payMethod || 'online gateway'} payment and left without finishing`;
            } else if (paySt === 'pending_verification') {
                incompleteCategory = 'pending_verification';
                incompleteStageLabel = 'TrxID Awaiting Verify';
                severity = 'high';
                reasonOrError = `Manual TrxID ${pay?.transactionId || b.transactionRef || 'submitted'} pending verification`;
            } else if ((paySt === 'unpaid' || stLower === 'pending payment') && payMethod && !payMethod.includes('cash')) {
                incompleteCategory = 'payment_proof_missing';
                incompleteStageLabel = 'Payment Proof Missing';
                severity = 'high';
                reasonOrError = `Selected ${payMethod} without submitting TrxID or finishing payment`;
            } else if (stLower === 'confirmed' && !b.driverId) {
                incompleteCategory = 'unassigned_driver';
                incompleteStageLabel = 'Confirmed — Driver Unassigned';
                severity = 'medium';
                reasonOrError = ageMin > 30 ? `Stalled ${ageMin}m waiting chauffeur assignment` : 'Awaiting driver dispatch assignment';
            } else if (stLower === 'confirmed' && b.driverId) {
                // Fully confirmed & driver-assigned cash/paid bookings are ready for trip, not incomplete
                continue;
            } else {
                incompleteCategory = 'awaiting_approval';
                incompleteStageLabel = st === 'Pending Quote' ? 'Custom Quote Requested' : 'Awaiting Admin Approval';
                severity = ageMin > 30 ? 'high' : 'medium';
                reasonOrError = ageMin > 30 ? `Pending ${ageMin}m without confirmation` : 'Newly submitted request awaiting review';
            }

            const phone = b.customerPhone || pay?.senderPhone || linkedUser?.phone || linkedSess?.displayPhone || null;
            const email = linkedUser?.email || linkedSess?.displayEmail || null;
            const name = sanitizePlainText(b.customerName || linkedUser?.name || linkedSess?.displayName || 'Customer', 'Customer');

            const bDrvInfo = resolveBookingDriver(b);
            incompleteBookings.push({
                recordId: b.id,
                recordType: 'booking',
                incompleteCategory,
                incompleteStageLabel,
                severity,
                orderRef: `#${String(b.id).slice(0, 8)}`,
                bookingId: b.id,
                sessionId: linkedSess?.sessionId || null,
                customerId: b.customerId || null,
                customerName: name,
                customerPhone: phone,
                customerEmail: email,
                driverId: bDrvInfo?.driverId || null,
                driverName: bDrvInfo?.driverName || null,
                driverPhone: bDrvInfo?.driverPhone || null,
                service: b.service || b.serviceType || 'Ride Booking',
                vehicle: b.vehicle || 'Standard Fleet',
                pickupLocation: b.pickupLocation || null,
                dropoffLocation: b.dropoffLocation || null,
                amountAtRisk: amount,
                paymentMethod: pay?.provider || b.paymentMethod || 'cash',
                paymentStatus: paySt,
                transactionId: pay?.transactionId || b.transactionRef || null,
                bookingStatus: st,
                reasonOrError,
                deviceType: linkedSess?.deviceType || 'portal',
                hasContact: Boolean(phone || email || b.customerId),
                outreachStatus: linkedSess?.outreachStatus || 'uncontacted',
                ageMinutes: ageMin,
                createdAt: b.createdAt,
                updatedAt: pay?.updatedAt || b.createdAt
            });
        }

        const abandonedCartOrders = abandonedCheckoutLeads
            .filter(s => !s.bookingId || !bookings.some(b => b.id === s.bookingId))
            .map(s => {
                const estNum = parseFareNumber(s.estimatedFare);
                const ageMin = s.updatedAt ? Math.max(0, Math.round((nowMs - (Date.parse(s.updatedAt) || nowMs)) / 60000)) : 0;
                return {
                    recordId: s.sessionId,
                    recordType: 'abandoned_cart',
                    incompleteCategory: 'abandoned_cart',
                    incompleteStageLabel: `Abandoned Cart: ${s.lastSectionLabel}`,
                    severity: s.hasContact ? 'high' : 'medium',
                    orderRef: String(s.sessionId).slice(0, 12),
                    bookingId: null,
                    sessionId: s.sessionId,
                    customerId: s.customerId || null,
                    customerName: s.displayName,
                    customerPhone: s.displayPhone,
                    customerEmail: s.displayEmail,
                    service: s.serviceInterest || 'Checkout Cart',
                    vehicle: s.vehicleInterest || 'Pending Vehicle',
                    pickupLocation: s.pickupInterest || null,
                    dropoffLocation: s.dropoffInterest || null,
                    amountAtRisk: estNum,
                    paymentMethod: 'not_completed',
                    paymentStatus: 'abandoned',
                    transactionId: null,
                    bookingStatus: s.effectiveOutcome === 'active' ? 'In Checkout Now' : 'Abandoned Pre-Order',
                    reasonOrError: s.lastError || s.inferredReason || 'Left before submitting order',
                    deviceType: s.deviceType || 'desktop',
                    hasContact: s.hasContact,
                    outreachStatus: s.outreachStatus || 'uncontacted',
                    ageMinutes: ageMin,
                    createdAt: s.createdAt,
                    updatedAt: s.updatedAt
                };
            });

        let incompleteOrdersAll = [...incompleteBookings, ...abandonedCartOrders].sort((a, b) => {
            const sevRank = { high: 0, medium: 1, low: 2 };
            if ((sevRank[a.severity] ?? 1) !== (sevRank[b.severity] ?? 1)) {
                return (sevRank[a.severity] ?? 1) - (sevRank[b.severity] ?? 1);
            }
            return (Date.parse(b.updatedAt || b.createdAt || '') || 0) - (Date.parse(a.updatedAt || a.createdAt || '') || 0);
        });

        const incompleteStageCounts = new Map();
        let totalAtRiskRevenue = 0;
        for (const item of incompleteOrdersAll) {
            totalAtRiskRevenue += Number(item.amountAtRisk || 0);
            if (!incompleteStageCounts.has(item.incompleteCategory)) {
                incompleteStageCounts.set(item.incompleteCategory, {
                    category: item.incompleteCategory,
                    label: item.incompleteCategory === 'abandoned_cart' ? 'Abandoned Carts (Pre-Booking)' : item.incompleteStageLabel,
                    count: 0,
                    amountAtRisk: 0,
                    withContact: 0
                });
            }
            const bucket = incompleteStageCounts.get(item.incompleteCategory);
            bucket.count++;
            bucket.amountAtRisk += Number(item.amountAtRisk || 0);
            if (item.hasContact) bucket.withContact++;
        }
        const incompleteStageBreakdown = Array.from(incompleteStageCounts.values()).sort((a, b) => b.count - a.count);

        // Top bottleneck routes across incomplete orders
        const routeDropMap = new Map();
        for (const item of incompleteOrdersAll) {
            if (!item.pickupLocation && !item.dropoffLocation) continue;
            const key = `${item.pickupLocation || 'Any'} → ${item.dropoffLocation || 'As Directed'}`;
            if (!routeDropMap.has(key)) routeDropMap.set(key, { route: key, count: 0, amountAtRisk: 0 });
            const rItem = routeDropMap.get(key);
            rItem.count++;
            rItem.amountAtRisk += Number(item.amountAtRisk || 0);
        }
        const topBottleneckRoutes = Array.from(routeDropMap.values())
            .sort((a, b) => b.count - a.count || b.amountAtRisk - a.amountAtRisk)
            .slice(0, 6);

        let filteredIncompleteOrders = incompleteOrdersAll;
        if (filters.incompleteType && filters.incompleteType !== 'all') {
            filteredIncompleteOrders = filteredIncompleteOrders.filter(o => {
                if (filters.incompleteType === 'payment_issue') {
                    return ['payment_abandoned', 'payment_failed', 'pending_verification', 'payment_proof_missing'].includes(o.incompleteCategory);
                }
                if (filters.incompleteType === 'stalled_dispatch') {
                    return ['awaiting_approval', 'unassigned_driver'].includes(o.incompleteCategory);
                }
                return o.incompleteCategory === filters.incompleteType;
            });
        }
        if (filters.hasContact === 'true' || filters.hasContact === true) {
            filteredIncompleteOrders = filteredIncompleteOrders.filter(o => o.hasContact);
        }
        if (filters.search) {
            const iq = String(filters.search).trim().toLowerCase();
            filteredIncompleteOrders = filteredIncompleteOrders.filter(o =>
                [o.customerName, o.customerPhone, o.customerEmail, o.orderRef, o.bookingId, o.vehicle, o.service, o.pickupLocation, o.dropoffLocation, o.incompleteStageLabel, o.transactionId, o.driverName, o.driverPhone]
                    .some(v => v && String(v).toLowerCase().includes(iq))
            );
        }

        const recoveredLeadsCount = enrichedSessions.filter(s => s.outreachStatus === 'recovered').length;
        const unpaidOrFailedOrdersCount = incompleteBookings.filter(b =>
            ['payment_abandoned', 'payment_failed', 'pending_verification', 'payment_proof_missing'].includes(b.incompleteCategory)
        ).length;
        const unassignedOrStalledCount = incompleteBookings.filter(b =>
            ['awaiting_approval', 'unassigned_driver'].includes(b.incompleteCategory)
        ).length;
        const cancelledPreTripCount = incompleteBookings.filter(b => b.incompleteCategory === 'cancelled_pre_trip').length;

        // Filter sessions list if requested
        let filteredSessions = enrichedSessions;
        if (filters.outcome && filters.outcome !== 'all') {
            filteredSessions = filteredSessions.filter(s => s.effectiveOutcome === filters.outcome);
        }
        if (filters.section && filters.section !== 'all') {
            if (filters.section === 'checkout_only') {
                filteredSessions = filteredSessions.filter(s => s.furthestStageRank >= 4);
            } else {
                filteredSessions = filteredSessions.filter(s => s.lastSection === filters.section);
            }
        }
        if (filters.hasContact === 'true' || filters.hasContact === true) {
            filteredSessions = filteredSessions.filter(s => s.hasContact);
        }
        if (filters.search) {
            const q = String(filters.search).trim().toLowerCase();
            filteredSessions = filteredSessions.filter(s =>
                [s.displayName, s.displayPhone, s.displayEmail, s.lastSection, s.vehicleInterest, s.pickupInterest, s.dropoffInterest, s.serviceInterest, s.sessionId]
                    .some(v => v && String(v).toLowerCase().includes(q))
            );
        }

        return {
            summary: {
                totalSessions,
                activeSessions: activeSessions.length,
                droppedSessions: droppedSessions.length,
                convertedSessions: convertedSessions.length,
                overallConversionRate: totalSessions > 0 ? Number(((convertedSessions.length / totalSessions) * 100).toFixed(1)) : 0,
                checkoutStartedCount: checkoutSessions.length,
                checkoutDroppedCount: checkoutDropped.length,
                checkoutConversionRate: checkoutSessions.length > 0
                    ? Number(((convertedSessions.length / checkoutSessions.length) * 100).toFixed(1))
                    : 0,
                checkoutDropRate: checkoutSessions.length > 0
                    ? Number(((checkoutDropped.length / checkoutSessions.length) * 100).toFixed(1))
                    : 0,
                totalRegisteredCustomers: customers.length,
                customersWhoOrdered: orderedCustomers.length,
                customersMadeIdNoOrder: madeIdNeverOrdered.length,
                recoverableCheckoutLeads: recoverableCheckoutLeads.length,
                totalIncompleteOrders: incompleteOrdersAll.length,
                incompleteBookingsCount: incompleteBookings.length,
                abandonedCheckoutCartsCount: abandonedCartOrders.length,
                unpaidOrFailedOrdersCount,
                unassignedOrStalledCount,
                cancelledPreTripCount,
                atRiskRevenue: totalAtRiskRevenue,
                recoveredLeadsCount
            },
            funnel,
            dropOffBySection,
            dropOffByService,
            dropReasons,
            deviceBreakdown,
            incompleteStageBreakdown,
            topBottleneckRoutes,
            incompleteOrders: filteredIncompleteOrders.slice(0, 300),
            sessions: filteredSessions.slice(0, 250),
            customerSegments: {
                madeIdNeverOrdered,
                orderedCustomers,
                abandonedCheckoutLeads: abandonedCheckoutLeads.slice(0, 150)
            }
        };
    }

    async getSessionDetail(sessionId) {
        const session = await analyticsRepo.findSessionById(sessionId);
        if (!session) {
            throw new AppError('Journey session not found', 404);
        }
        const events = await analyticsRepo.findEventsBySessionId(sessionId);
        let customer = null;
        if (session.customerId) {
            customer = await db.queryOne(
                'SELECT id, name, username, email, phone, status, createdAt FROM users WHERE id = ?',
                [session.customerId]
            );
        }
        return {
            session: {
                ...session,
                effectiveOutcome: classifyEffectiveOutcome(session, Date.now()),
                lastSectionLabel: formatSectionLabel(session.lastSection),
                inferredReason: inferDropFriction(session)
            },
            customer,
            events: events.map(e => ({
                ...e,
                sectionLabel: formatSectionLabel(e.section)
            }))
        };
    }

    async updateOutreach(sessionId, payload, adminUser) {
        const existing = await analyticsRepo.findSessionById(sessionId);
        if (!existing) {
            throw new AppError('Journey session not found', 404);
        }
        const cleanReason = payload.dropReason !== undefined ? cleanField(payload.dropReason, 200) : undefined;
        const cleanNote = payload.adminNote !== undefined ? cleanField(payload.adminNote, 1000) : undefined;
        const updated = await analyticsRepo.updateSessionOutreach(sessionId, {
            outreachStatus: payload.outreachStatus,
            dropReason: cleanReason,
            adminNote: cleanNote,
            contactedBy: adminUser?.userId || 'admin',
            contactedAt: new Date().toISOString()
        });

        if (existing.customerId && (cleanNote || cleanReason || payload.outreachStatus)) {
            await customerActivityService.recordActivity({
                customerId: existing.customerId,
                activityType: 'ADMIN_OUTREACH_LOGGED',
                title: `Admin Follow-up (${payload.outreachStatus || existing.outreachStatus})`,
                description: [cleanReason ? `Reason: ${cleanReason}` : '', cleanNote || ''].filter(Boolean).join(' — ') || 'Updated customer follow-up status',
                status: payload.outreachStatus || existing.outreachStatus,
                actorId: adminUser?.userId || 'admin',
                actorRole: 'admin',
                metadata: { sessionId }
            });
        }

        return updated;
    }

    async contactCustomer(customerIdOrLead, payload, adminUser) {
        const channel = payload.channel;
        const cleanMsg = cleanField(payload.message, 1000);
        if (!cleanMsg) throw new AppError('Message is required', 400);

        let user = null;
        if (customerIdOrLead && !String(customerIdOrLead).startsWith('cj-')) {
            user = await db.queryOne('SELECT id, name, email, phone, username FROM users WHERE id = ?', [customerIdOrLead]);
        }
        let session = null;
        if (payload.sessionId) {
            session = await analyticsRepo.findSessionById(payload.sessionId);
        } else if (String(customerIdOrLead).startsWith('cj-')) {
            session = await analyticsRepo.findSessionById(customerIdOrLead);
        }

        if (!user && session?.customerId) {
            user = await db.queryOne('SELECT id, name, email, phone, username FROM users WHERE id = ?', [session.customerId]);
        }

        if (!user && !session) {
            throw new AppError('Customer or lead session not found', 404);
        }

        const recipientPhone = user?.phone || session?.leadPhone || null;
        const recipientEmail = user?.email || session?.leadEmail || (user?.username && String(user.username).includes('@') ? user.username : null);
        const recipientName = user?.name || session?.leadName || 'Customer';

        let deliveryResult = { channel, dispatched: false };

        if (channel === 'sms') {
            if (!recipientPhone) {
                throw new AppError('No phone number available for this customer/lead', 400);
            }
            const smsRes = await smsService.dispatch({
                recipient: recipientPhone,
                recipientRole: 'customer',
                message: cleanMsg,
                type: 'admin_recovery_outreach'
            });
            deliveryResult = { channel: 'sms', dispatched: true, status: smsRes.status, recipient: recipientPhone };
        } else if (channel === 'email') {
            if (!recipientEmail) {
                throw new AppError('No email address available for this customer/lead', 400);
            }
            const subject = cleanField(payload.subject, 160) || 'Rownaa Concierge — Need help completing your ride?';
            const emailRes = await emailService.sendMail({
                to: recipientEmail,
                subject,
                text: `Hello ${recipientName},\n\n${cleanMsg}\n\n— Rownaa Support Team`,
                html: `<div style="font-family:Arial,sans-serif;padding:20px;background:#111315;color:#f5f5f7;border-radius:10px;"><h2 style="color:#ccff00;margin-top:0;">Rownaa Mobility</h2><p>Hello ${sanitizePlainText(recipientName, 'Customer')},</p><p>${sanitizePlainText(cleanMsg, '')}</p><p style="color:#94a3b8;font-size:12px;">— Rownaa Concierge Team</p></div>`,
                purpose: 'admin_outreach'
            });
            deliveryResult = { channel: 'email', dispatched: Boolean(emailRes.sent), ...emailRes, recipient: recipientEmail };
        } else if (channel === 'notification') {
            if (!user?.id) {
                throw new AppError('In-app notifications require a registered customer account', 400);
            }
            const notif = await notificationsService.createNotification({
                userId: user.id,
                title: cleanField(payload.subject, 160) || 'Message from Rownaa Concierge',
                message: cleanMsg,
                type: 'info'
            });
            deliveryResult = { channel: 'notification', dispatched: true, notificationId: notif.id };
        } else {
            deliveryResult = { channel: 'note', dispatched: true };
        }

        const nextStatus = payload.outreachStatus || 'contacted';
        const cleanReason = cleanField(payload.dropReason, 200);

        if (session) {
            await analyticsRepo.updateSessionOutreach(session.sessionId, {
                outreachStatus: nextStatus,
                dropReason: cleanReason || undefined,
                adminNote: `[${channel.toUpperCase()}] ${cleanMsg}`,
                contactedBy: adminUser?.userId || 'admin',
                contactedAt: new Date().toISOString()
            });
        } else if (user?.id) {
            await analyticsRepo.markCustomerLatestSessionContacted(user.id, {
                outreachStatus: nextStatus,
                dropReason: cleanReason || undefined,
                adminNote: `[${channel.toUpperCase()}] ${cleanMsg}`,
                contactedBy: adminUser?.userId || 'admin'
            });
        }

        if (user?.id) {
            await customerActivityService.recordActivity({
                customerId: user.id,
                activityType: 'ADMIN_OUTREACH',
                title: `Admin Outreach via ${channel.toUpperCase()}`,
                description: cleanMsg,
                status: nextStatus,
                actorId: adminUser?.userId || 'admin',
                actorRole: 'admin',
                metadata: { channel, dropReason: cleanReason || null, sessionId: session?.sessionId || null }
            });
        }

        return {
            success: true,
            delivery: deliveryResult,
            outreachStatus: nextStatus
        };
    }
}

module.exports = new AnalyticsService();
