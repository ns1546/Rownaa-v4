const { randomUUID } = require('crypto');
const db = require('../../config/db');

const STAGE_RANKS = {
    visit: 1,
    explore: 2,
    car_select: 3,
    checkout_start: 4,
    checkout_details: 5,
    checkout_payment: 6,
    auth_gate: 7,
    order_placed: 8
};

function formatSessionRow(r) {
    if (!r) return null;
    return {
        sessionId: r.session_id,
        customerId: r.customer_id || null,
        leadName: r.lead_name || null,
        leadPhone: r.lead_phone || null,
        leadEmail: r.lead_email || null,
        entryPage: r.entry_page || null,
        currentPage: r.current_page || null,
        lastSection: r.last_section || null,
        furthestStage: r.furthest_stage || 'visit',
        furthestStageRank: Number(r.furthest_stage_rank || 1),
        serviceInterest: r.service_interest || null,
        vehicleInterest: r.vehicle_interest || null,
        pickupInterest: r.pickup_interest || null,
        dropoffInterest: r.dropoff_interest || null,
        estimatedFare: r.estimated_fare || null,
        lastError: r.last_error || null,
        outcome: r.outcome || 'active',
        outreachStatus: r.outreach_status || 'uncontacted',
        dropReason: r.drop_reason || null,
        adminNote: r.admin_note || null,
        contactedBy: r.contacted_by || null,
        contactedAt: r.contacted_at || null,
        deviceType: r.device_type || 'desktop',
        referrer: r.referrer || null,
        pageViews: Number(r.page_views || 1),
        eventsCount: Number(r.events_count || 1),
        durationSeconds: Number(r.duration_seconds || 0),
        bookingId: r.booking_id || null,
        createdAt: r.created_at,
        updatedAt: r.updated_at
    };
}

function formatEventRow(r) {
    if (!r) return null;
    let metadata = null;
    if (r.metadata_json) {
        try {
            metadata = JSON.parse(r.metadata_json);
        } catch (_) {
            metadata = null;
        }
    }
    return {
        id: r.id,
        sessionId: r.session_id,
        customerId: r.customer_id || null,
        page: r.page,
        section: r.section,
        stage: r.stage,
        eventType: r.event_type,
        label: r.label || '',
        metadata,
        createdAt: r.created_at
    };
}

class AnalyticsRepository {
    getStageRank(stage) {
        return STAGE_RANKS[stage] || 1;
    }

    async findSessionById(sessionId) {
        const row = await db.queryOne(
            'SELECT * FROM customer_journey_sessions WHERE session_id = ? AND deletedAt IS NULL',
            [sessionId]
        );
        return formatSessionRow(row);
    }

    async findSessionsByCustomerId(customerId) {
        if (!customerId) return [];
        const rows = await db.queryAll(
            'SELECT * FROM customer_journey_sessions WHERE customer_id = ? AND deletedAt IS NULL ORDER BY updated_at DESC LIMIT 20',
            [customerId]
        );
        return rows.map(formatSessionRow);
    }

    async findEventsBySessionId(sessionId) {
        const rows = await db.queryAll(
            'SELECT * FROM customer_journey_events WHERE session_id = ? ORDER BY created_at ASC LIMIT 250',
            [sessionId]
        );
        return rows.map(formatEventRow);
    }

    async upsertSessionAndInsertEvents(sessionUpdate, events) {
        const now = new Date().toISOString();
        const existing = await this.findSessionById(sessionUpdate.sessionId);

        const nextRank = Math.max(
            existing ? existing.furthestStageRank : 1,
            this.getStageRank(sessionUpdate.furthestStage)
        );
        const nextStage = nextRank === (existing ? existing.furthestStageRank : 0) && existing
            ? existing.furthestStage
            : (sessionUpdate.furthestStage || existing?.furthestStage || 'visit');

        // Never downgrade a converted session back to active/dropped
        let nextOutcome = existing?.outcome || 'active';
        if (nextOutcome !== 'converted') {
            if (sessionUpdate.bookingId || nextStage === 'order_placed') {
                nextOutcome = 'converted';
            } else if (sessionUpdate.isExit) {
                nextOutcome = 'dropped';
            } else if (sessionUpdate.outcome) {
                nextOutcome = sessionUpdate.outcome;
            }
        }

        const pageViewIncrement = events.filter(e => e.eventType === 'page_view').length;
        const eventsIncrement = Math.max(1, events.length);

        await db.transaction(async (tx) => {
            if (!existing) {
                await tx.execute(
                    `INSERT INTO customer_journey_sessions (
                        session_id, customer_id, lead_name, lead_phone, lead_email,
                        entry_page, current_page, last_section, furthest_stage, furthest_stage_rank,
                        service_interest, vehicle_interest, pickup_interest, dropoff_interest,
                        estimated_fare, last_error, outcome, outreach_status, device_type, referrer,
                        page_views, events_count, duration_seconds, booking_id, created_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'uncontacted', ?, ?, ?, ?, ?, ?, ?, ?)`,
                    [
                        sessionUpdate.sessionId,
                        sessionUpdate.customerId || null,
                        sessionUpdate.leadName || null,
                        sessionUpdate.leadPhone || null,
                        sessionUpdate.leadEmail || null,
                        sessionUpdate.currentPage || 'index.html',
                        sessionUpdate.currentPage || 'index.html',
                        sessionUpdate.lastSection || 'page_loaded',
                        nextStage,
                        nextRank,
                        sessionUpdate.serviceInterest || null,
                        sessionUpdate.vehicleInterest || null,
                        sessionUpdate.pickupInterest || null,
                        sessionUpdate.dropoffInterest || null,
                        sessionUpdate.estimatedFare || null,
                        sessionUpdate.lastError || null,
                        nextOutcome,
                        sessionUpdate.deviceType || 'desktop',
                        sessionUpdate.referrer || null,
                        Math.max(1, pageViewIncrement),
                        eventsIncrement,
                        Number(sessionUpdate.durationSeconds || 0),
                        sessionUpdate.bookingId || null,
                        now,
                        now
                    ]
                );
            } else {
                const nextDuration = Math.max(
                    Number(existing.durationSeconds || 0),
                    Number(sessionUpdate.durationSeconds || 0)
                );
                await tx.execute(
                    `UPDATE customer_journey_sessions
                     SET customer_id = COALESCE(?, customer_id),
                         lead_name = COALESCE(?, lead_name),
                         lead_phone = COALESCE(?, lead_phone),
                         lead_email = COALESCE(?, lead_email),
                         current_page = COALESCE(?, current_page),
                         last_section = COALESCE(?, last_section),
                         furthest_stage = ?,
                         furthest_stage_rank = ?,
                         service_interest = COALESCE(?, service_interest),
                         vehicle_interest = COALESCE(?, vehicle_interest),
                         pickup_interest = COALESCE(?, pickup_interest),
                         dropoff_interest = COALESCE(?, dropoff_interest),
                         estimated_fare = COALESCE(?, estimated_fare),
                         last_error = COALESCE(?, last_error),
                         outcome = ?,
                         device_type = COALESCE(?, device_type),
                         page_views = page_views + ?,
                         events_count = events_count + ?,
                         duration_seconds = ?,
                         booking_id = COALESCE(?, booking_id),
                         updated_at = ?
                     WHERE session_id = ?`,
                    [
                        sessionUpdate.customerId || null,
                        sessionUpdate.leadName || null,
                        sessionUpdate.leadPhone || null,
                        sessionUpdate.leadEmail || null,
                        sessionUpdate.currentPage || null,
                        sessionUpdate.lastSection || null,
                        nextStage,
                        nextRank,
                        sessionUpdate.serviceInterest || null,
                        sessionUpdate.vehicleInterest || null,
                        sessionUpdate.pickupInterest || null,
                        sessionUpdate.dropoffInterest || null,
                        sessionUpdate.estimatedFare || null,
                        sessionUpdate.lastError || null,
                        nextOutcome,
                        sessionUpdate.deviceType || null,
                        pageViewIncrement,
                        eventsIncrement,
                        nextDuration,
                        sessionUpdate.bookingId || null,
                        now,
                        sessionUpdate.sessionId
                    ]
                );
            }

            for (const ev of events) {
                await tx.execute(
                    `INSERT INTO customer_journey_events (
                        id, session_id, customer_id, page, section, stage, event_type, label, metadata_json, created_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                    [
                        `evt-${randomUUID().slice(0, 12)}`,
                        sessionUpdate.sessionId,
                        sessionUpdate.customerId || existing?.customerId || null,
                        ev.page,
                        ev.section,
                        ev.stage,
                        ev.eventType,
                        ev.label || '',
                        ev.metadata ? JSON.stringify(ev.metadata) : null,
                        now
                    ]
                );
            }
        });

        return await this.findSessionById(sessionUpdate.sessionId);
    }

    async updateSessionOutreach(sessionId, { outreachStatus, dropReason, adminNote, contactedBy, contactedAt }) {
        const now = new Date().toISOString();
        await db.execute(
            `UPDATE customer_journey_sessions
             SET outreach_status = COALESCE(?, outreach_status),
                 drop_reason = COALESCE(?, drop_reason),
                 admin_note = COALESCE(?, admin_note),
                 contacted_by = COALESCE(?, contacted_by),
                 contacted_at = COALESCE(?, contacted_at),
                 updated_at = ?
             WHERE session_id = ?`,
            [
                outreachStatus || null,
                dropReason !== undefined ? dropReason : null,
                adminNote !== undefined ? adminNote : null,
                contactedBy || null,
                contactedAt || null,
                now,
                sessionId
            ]
        );
        return await this.findSessionById(sessionId);
    }

    async markCustomerLatestSessionContacted(customerId, { outreachStatus, dropReason, adminNote, contactedBy }) {
        if (!customerId) return null;
        const latest = await db.queryOne(
            'SELECT session_id FROM customer_journey_sessions WHERE customer_id = ? AND deletedAt IS NULL ORDER BY updated_at DESC LIMIT 1',
            [customerId]
        );
        if (!latest) return null;
        return await this.updateSessionOutreach(latest.session_id, {
            outreachStatus: outreachStatus || 'contacted',
            dropReason,
            adminNote,
            contactedBy,
            contactedAt: new Date().toISOString()
        });
    }

    async getRawAnalyticsSnapshot() {
        const [sessionsRows, customers, bookings, drivers, payments, reviews] = await Promise.all([
            db.queryAll('SELECT * FROM customer_journey_sessions WHERE deletedAt IS NULL ORDER BY updated_at DESC LIMIT 500'),
            db.queryAll(
                "SELECT id, name, username, email, emailVerified, authProvider, phone, status, zones, createdAt FROM users WHERE role = 'customer' AND deletedAt IS NULL ORDER BY createdAt DESC"
            ),
            db.queryAll(
                `SELECT id, service, serviceType, customerName, customerId, ownerId, driverId, driverName, driverPhone, vehicle, pickupLocation, dropoffLocation,
                        customerPhone, price, customerTotalPrice, advanceAmount, driverBalance, paymentMethod, paymentStatus, transactionRef, status, dateTime, createdAt
                 FROM bookings WHERE deletedAt IS NULL ORDER BY createdAt DESC`
            ),
            db.queryAll(
                `SELECT id, name, phone FROM drivers WHERE deletedAt IS NULL`
            ).catch(() => []),
            db.queryAll(
                `SELECT id, bookingId, customerId, amount, mode, provider, status, senderPhone, transactionId, rejectionReason, createdAt, updatedAt
                 FROM payments WHERE deletedAt IS NULL ORDER BY createdAt DESC LIMIT 1000`
            ).catch(() => []),
            db.queryAll(
                'SELECT id, bookingId, customerId, rating, sentiment, category, comment, createdAt FROM reviews WHERE deletedAt IS NULL ORDER BY createdAt DESC'
            )
        ]);

        return {
            sessions: sessionsRows.map(formatSessionRow),
            customers,
            bookings,
            drivers,
            payments,
            reviews
        };
    }
}

module.exports = new AnalyticsRepository();
