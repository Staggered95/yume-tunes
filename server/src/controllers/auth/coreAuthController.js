import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { eq, or } from 'drizzle-orm';
import { db } from '../../config/db.js';
import { users } from '../../models/schema.js';
import { logger } from '../../utils/logger.js';
import { sendAuthResponse } from './authHelpers.js';

export const register = async (req, res) => {
    const { first_name, last_name, username, email, password } = req.body;

    if (!username || !email || !password) {
        return res.status(400).json({ success: false, error: 'Missing required fields' });
    }

    try {
        const existing = await db
            .select({ id: users.id })
            .from(users)
            .where(or(eq(users.username, username), eq(users.email, email)))
            .limit(1);

        if (existing.length > 0) {
            return res.status(400).json({ success: false, error: 'Username or Email already exists' });
        }

        const passwordHash = await bcrypt.hash(password, 10);

        const [user] = await db
            .insert(users)
            .values({
                firstName: first_name,
                lastName: last_name,
                username,
                email,
                passwordHash,
            })
            .returning({ id: users.id, username: users.username, email: users.email });

        logger.info({ userId: user.id, username: user.username }, 'User registered');
        return sendAuthResponse(req, res, user.id);
    } catch (err) {
        logger.error({ err, username }, 'Registration error');
        return res.status(500).json({ success: false, error: 'Internal server error' });
    }
};

export const login = async (req, res) => {
    const { username, email, password } = req.body;

    if (!username && !email) {
        return res.status(400).json({ success: false, error: 'Either email or username must be present' });
    }

    try {
        const condition = username ? eq(users.username, username) : eq(users.email, email);
        const [user] = await db.select().from(users).where(condition).limit(1);

        if (!user) {
            logger.warn({ identifier: username || email }, 'Login failed: user not found');
            return res.status(400).json({ success: false, error: 'No such user exists' });
        }

        if (!user.passwordHash) {
            return res.status(400).json({
                success: false,
                error: 'This account uses Google Sign-In. Please continue with Google.',
            });
        }

        const verified = await bcrypt.compare(password, user.passwordHash);
        if (!verified) {
            logger.warn({ userId: user.id }, 'Login failed: password mismatch');
            return res.status(400).json({ success: false, error: 'Password mismatch' });
        }

        return sendAuthResponse(req, res, user.id);
    } catch (err) {
        logger.error({ err }, 'Login error');
        return res.status(500).json({ success: false, error: 'Internal server error' });
    }
};

export const logout = (req, res) => {
    res.clearCookie('jwt', {
        httpOnly: true,
        sameSite: 'Strict',
        secure: process.env.NODE_ENV === 'production',
    });
    return res.status(200).json({ success: true, message: 'Logged out completely' });
};

export const me = async (req, res) => {
    try {
        const [user] = await db
            .select({
                id: users.id,
                first_name: users.firstName,
                last_name: users.lastName,
                username: users.username,
                email: users.email,
                user_image: users.userImage,
                role: users.role,
                created_at: users.createdAt,
            })
            .from(users)
            .where(eq(users.id, req.user.id))
            .limit(1);

        if (!user) {
            return res.status(404).json({ success: false, error: 'User no longer exists' });
        }

        res.status(200).json({ success: true, data: user });
    } catch (err) {
        logger.error({ err, userId: req.user?.id }, 'Fetch me error');
        res.status(500).json({ success: false, error: 'Internal server error' });
    }
};

export const refresh = async (req, res) => {
    const refreshToken = req.cookies?.jwt || req.body?.refreshToken;

    if (!refreshToken) {
        return res.status(401).json({ success: false, error: 'Unauthorized' });
    }

    try {
        const decoded = jwt.verify(refreshToken, process.env.REFRESH_TOKEN_SECRET);
        const accessToken = jwt.sign({ id: decoded.id }, process.env.JWT_SECRET, { expiresIn: '15m' });
        res.json({ success: true, token: accessToken });
    } catch (err) {
        return res.status(403).json({ success: false, error: 'Forbidden - Please log in again' });
    }
};