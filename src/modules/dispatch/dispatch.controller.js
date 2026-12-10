const dispatchService = require('./dispatch.service');

class DispatchController {
    async geocode(req, res, next) {
        try {
            const results = await dispatchService.geocodeLocations(req.query.q || '', {
                lat: req.query.lat,
                lng: req.query.lng,
                limit: req.query.limit,
                user: req.user,
                clientIp: req.ip
            });
            res.json({ success: true, count: results.length, results });
        } catch (err) {
            next(err);
        }
    }

    async reverse(req, res, next) {
        try {
            const location = await dispatchService.reverseGeocodeCoords(req.query.lat, req.query.lng, { user: req.user });
            res.json({ success: true, location });
        } catch (err) {
            next(err);
        }
    }

    async route(req, res, next) {
        try {
            const route = await dispatchService.computeRoute(req.body || {}, { user: req.user });
            res.json({ success: true, route });
        } catch (err) {
            next(err);
        }
    }

    async liveMap(req, res, next) {
        try {
            const snapshot = await dispatchService.getLiveMapSnapshot(req.user);
            res.json({ success: true, ...snapshot });
        } catch (err) {
            next(err);
        }
    }

    async metrics(req, res, next) {
        try {
            const metrics = await dispatchService.getDispatchMetrics();
            res.json({ success: true, ...metrics });
        } catch (err) {
            next(err);
        }
    }

    async findNearby(req, res, next) {
        try {
            const result = await dispatchService.findNearbyFleet(req.body, { user: req.user });
            res.json({ success: true, ...result });
        } catch (err) {
            next(err);
        }
    }

    async estimate(req, res, next) {
        try {
            const result = await dispatchService.estimateTrip(req.body, { user: req.user });
            res.json({ success: true, ...result });
        } catch (err) {
            next(err);
        }
    }

    async telemetryPing(req, res, next) {
        try {
            const result = await dispatchService.recordTelemetryPing(req.body, req.user);
            res.json(result);
        } catch (err) {
            next(err);
        }
    }
}

module.exports = new DispatchController();
