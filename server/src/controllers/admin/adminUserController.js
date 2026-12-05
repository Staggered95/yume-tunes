import { eq, desc } from 'drizzle-orm';
import { db } from '../../config/db.js';
import { users } from '../../models/schema.js';
import { logger } from '../../utils/logger.js';

export const getAllUsers = async (req, res) => {
    try {
        const rows = await db
            .select({
                id: users.id,
                username: users.username,
                email: users.email,
                user_image: users.userImage,
                role: users.role,
                created_at: users.createdAt,
            })
            .from(users)
            .orderBy(desc(users.createdAt));

        res.status(200).json({ success: true, data: rows });
    } catch (err) {
        logger.error({ err }, 'Error fetching users');
        res.status(500).json({ success: false, message: 'Server error fetching users' });
    }
};

export const updateUserRole = async (req, res) => {
    const targetUserId = Number(req.params.id);
    const { newRole } = req.body;

    if (req.user && req.user.id === targetUserId) {
        return res.status(400).json({ success: false, message: 'You cannot change your own role.' });
    }

    try {
        await db.update(users).set({ role: newRole }).where(eq(users.id, targetUserId));
        logger.info({ targetUserId, newRole, adminId: req.user?.id }, 'User role updated');
        res.status(200).json({ success: true, message: 'User role updated successfully' });
    } catch (err) {
        logger.error({ err, targetUserId }, 'Error updating user role');
        res.status(500).json({ success: false, message: 'Server error updating role' });
    }
};