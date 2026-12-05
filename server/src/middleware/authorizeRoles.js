import { eq } from 'drizzle-orm';
import { db } from '../config/db.js';
import { users } from '../models/schema.js';
import { logger } from '../utils/logger.js';

const authorizeRoles = (...allowedRoles) => {
    return async (req, res, next) => {
        try {
            const userId = req.user.id;

            const [user] = await db
                .select({ role: users.role })
                .from(users)
                .where(eq(users.id, userId))
                .limit(1);

            if (!user) {
                return res.status(404).json({ success: false, error: 'User not found' });
            }

            if (!allowedRoles.includes(user.role)) {
                logger.warn(
                    { userId, role: user.role, allowedRoles, url: req.originalUrl },
                    'Forbidden role access attempt'
                );
                return res.status(403).json({
                    success: false,
                    error: `Forbidden: Requires one of the following roles: ${allowedRoles.join(', ')}`,
                });
            }

            next();
        } catch (err) {
            logger.error({ err, userId: req.user?.id }, 'Role verification error');
            res.status(500).json({ success: false, error: 'Internal server error' });
        }
    };
};

export default authorizeRoles;