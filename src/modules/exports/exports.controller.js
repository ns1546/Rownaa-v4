const exportsService = require('./exports.service');

class ExportsController {
    async listDirectory(req, res, next) {
        try {
            const directory = await exportsService.listDirectory();
            res.json({ success: true, ...directory });
        } catch (err) {
            next(err);
        }
    }

    async downloadArchive(req, res, next) {
        try {
            const adminActor = req.user?.username || req.user?.email || req.user?.id || 'admin';
            await exportsService.streamEncryptedZipToResponse({
                ...req.body,
                exportedBy: adminActor
            }, res);
        } catch (err) {
            if (!res.headersSent) {
                next(err);
            } else {
                try { res.destroy(err); } catch (_) {}
            }
        }
    }
}

module.exports = new ExportsController();
