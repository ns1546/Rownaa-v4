const fleetRegistryService = require('./fleetRegistry.service');
const { getCookieOptions } = require('../../utils/cookieOptions');

class FleetRegistryController {
    async staffRegister(req, res, next) {
        try {
            const result = await fleetRegistryService.staffRegister(req.body, req.user);
            res.status(201).json({
                success: true,
                message: 'Fleet registration submitted for approval',
                ...result
            });
        } catch (err) {
            next(err);
        }
    }

    async publicRegister(req, res, next) {
        try {
            const result = await fleetRegistryService.publicRegister(req.body, req.user);
            if (result.token) {
                const opts = getCookieOptions(req);
                res.cookie('token', result.token, opts);
                res.cookie('rownaa_token', result.token, opts);
            }
            res.status(201).json({
                success: true,
                message: 'Fleet registration submitted for approval',
                ...result
            });
        } catch (err) {
            next(err);
        }
    }

    async ownerAddVehicle(req, res, next) {
        try {
            const result = await fleetRegistryService.ownerAddVehicle(req.body, req.user);
            res.status(201).json({
                success: true,
                message: 'Vehicle submitted for approval',
                ...result
            });
        } catch (err) {
            next(err);
        }
    }

    async getVehicleDetail(req, res, next) {
        try {
            const detail = await fleetRegistryService.getVehicleDetail(req.params.id, req.user);
            res.json({ success: true, ...detail });
        } catch (err) {
            next(err);
        }
    }

    async listVehicles(req, res, next) {
        try {
            const vehicles = await fleetRegistryService.listVehicles(req.query, req.user);
            res.json({ success: true, count: vehicles.length, vehicles });
        } catch (err) {
            next(err);
        }
    }

    async listDrivers(req, res, next) {
        try {
            const drivers = await fleetRegistryService.listDrivers(req.query, req.user);
            res.json({ success: true, count: drivers.length, drivers });
        } catch (err) {
            next(err);
        }
    }

    async listOrganizations(req, res, next) {
        try {
            const organizations = await fleetRegistryService.listOrganizations();
            res.json({ success: true, count: organizations.length, organizations });
        } catch (err) {
            next(err);
        }
    }

    async getOrganizationDetail(req, res, next) {
        try {
            const detail = await fleetRegistryService.getOrganizationDetail(req.params.id);
            res.json({ success: true, ...detail });
        } catch (err) {
            next(err);
        }
    }

    async approveVehicle(req, res, next) {
        try {
            const vehicle = await fleetRegistryService.approveVehicle(req.params.id, req.body);
            res.json({ success: true, message: `Vehicle ${req.body.approvalStatus}`, vehicle });
        } catch (err) {
            next(err);
        }
    }

    async renewVehicleDocument(req, res, next) {
        try {
            const vehicle = await fleetRegistryService.renewVehicleDocument(req.params.id, req.body || {}, req.user);
            res.json({ success: true, message: 'Vehicle document renewed and submitted for verification', vehicle });
        } catch (err) {
            next(err);
        }
    }

    async approveDriver(req, res, next) {
        try {
            const driver = await fleetRegistryService.approveDriver(req.params.id, req.body);
            res.json({ success: true, message: `Driver ${req.body.approvalStatus}`, driver });
        } catch (err) {
            next(err);
        }
    }

    async approveOrganization(req, res, next) {
        try {
            const organization = await fleetRegistryService.approveOrganization(req.params.id, req.body);
            res.json({ success: true, message: `Organization ${req.body.approvalStatus}`, organization });
        } catch (err) {
            next(err);
        }
    }

    async getEligibleDrivers(req, res, next) {
        try {
            const data = await fleetRegistryService.getEligibleDrivers(req.params.id);
            res.json({ success: true, ...data });
        } catch (err) {
            next(err);
        }
    }

    async getMyProfileStatus(req, res, next) {
        try {
            const status = await fleetRegistryService.getMyProfileStatus(req.user);
            res.json({ success: true, ...status });
        } catch (err) {
            next(err);
        }
    }

    async completeFlashProfile(req, res, next) {
        try {
            const result = await fleetRegistryService.completeFlashProfile(req.body || {}, req.user);
            res.json({ success: true, message: 'Full KYC & Vehicle profile completed! Your account is now eligible for customer rides.', ...result });
        } catch (err) {
            next(err);
        }
    }
}

module.exports = new FleetRegistryController();
