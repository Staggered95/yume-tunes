import { eq } from 'drizzle-orm';
import { db } from '../../config/db.js';
import { users } from '../../models/schema.js';
import { deleteMedia } from '../../utils/mediaManager.js';
import { logger } from '../../utils/logger.js';

export const getUserDetails = async (req, res) => {
    const userId = req.user.id;

    try {
        const rows = await db
            .select({
                first_name: users.firstName,
                last_name: users.lastName,
                username: users.username,
                email: users.email,
                created_at: users.createdAt,
                user_image: users.userImage,
                banner_image: users.bannerImage,
                role: users.role,
            })
            .from(users)
            .where(eq(users.id, userId));

        res.status(200).json({ success: true, data: rows });
    } catch (err) {
        logger.error({ err, userId }, 'Error fetching user details');
        res.status(500).json({ success: false, error: err.message });
    }
};

export const uploadAvatar = async (req, res) => {
    if (!req.file) {
        return res.status(400).json({ success: false, message: 'No file provided' });
    }

    const userId = req.user.id;
    const imagePath = req.file.path;

    try {
        const [oldUser] = await db
            .select({ userImage: users.userImage })
            .from(users)
            .where(eq(users.id, userId));

        await db.update(users).set({ userImage: imagePath }).where(eq(users.id, userId));

        if (oldUser?.userImage && oldUser.userImage !== imagePath) {
            await deleteMedia(oldUser.userImage);
        }

        res.json({ success: true, imageUrl: imagePath });
    } catch (err) {
        logger.error({ err, userId }, 'Avatar upload error');
        res.status(500).json({ success: false, message: 'Server error during upload' });
    }
};

export const uploadBanner = async (req, res) => {
    if (!req.file) {
        return res.status(400).json({ success: false, message: 'No file provided' });
    }

    const userId = req.user.id;
    const bannerPath = req.file.path;

    try {
        const [oldUser] = await db
            .select({ bannerImage: users.bannerImage })
            .from(users)
            .where(eq(users.id, userId));

        await db.update(users).set({ bannerImage: bannerPath }).where(eq(users.id, userId));

        if (oldUser?.bannerImage && oldUser.bannerImage !== bannerPath) {
            await deleteMedia(oldUser.bannerImage);
        }

        res.json({ success: true, imageUrl: bannerPath });
    } catch (err) {
        logger.error({ err, userId }, 'Banner upload error');
        res.status(500).json({ success: false, message: 'Server error during upload' });
    }
};

export const updateProfile = async (req, res) => {
    const { first_name, last_name } = req.body;
    const userId = req.user.id;

    try {
        const [updated] = await db
            .update(users)
            .set({ firstName: first_name, lastName: last_name })
            .where(eq(users.id, userId))
            .returning({
                id: users.id,
                first_name: users.firstName,
                last_name: users.lastName,
                username: users.username,
                email: users.email,
                user_image: users.userImage,
                banner_image: users.bannerImage,
                role: users.role,
                created_at: users.createdAt,
            });

        res.json({ success: true, user: updated });
    } catch (err) {
        logger.error({ err, userId }, 'Profile update error');
        res.status(500).json({ success: false, message: 'Server error updating profile' });
    }
};