const trashService = require('./trash.service');

class TrashController {
    async list(req, res, next) {
        try {
            const data = await trashService.listTrash({
                entityType: req.query.entityType || 'all',
                search: req.query.search || ''
            });
            res.json({ success: true, ...data });
        } catch (err) {
            next(err);
        }
    }

    async softDelete(req, res, next) {
        try {
            const result = await trashService.softDeleteItems(req.body || {}, req.user);
            res.json({ success: true, ...result });
        } catch (err) {
            next(err);
        }
    }

    async restore(req, res, next) {
        try {
            const result = await trashService.restoreItems(req.body || {}, req.user);
            res.json({ success: true, ...result });
        } catch (err) {
            next(err);
        }
    }

    async purge(req, res, next) {
        try {
            const result = await trashService.purgeItems(req.body || {}, req.user);
            res.json({ success: true, ...result });
        } catch (err) {
            next(err);
        }
    }

    async empty(req, res, next) {
        try {
            const result = await trashService.emptyTrash(req.body?.entityType || null, req.user);
            res.json({ success: true, ...result });
        } catch (err) {
            next(err);
        }
    }
}

module.exports = new TrashController();
