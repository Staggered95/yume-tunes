import { OAuth2Client } from 'google-auth-library';
import { eq, or, sql } from 'drizzle-orm';
import { db } from '../../config/db.js';
import { users } from '../../models/schema.js';
import { logger } from '../../utils/logger.js';
import { sendAuthResponse } from './authHelpers.js';

const googleClient = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);

const generateUniqueUsername = async (email, givenName) => {
    const base =
        (email.split('@')[0] || givenName || 'user')
            .toLowerCase()
            .replace(/[^a-z0-9_]/g, '')
            .slice(0, 20) || 'user';

    let candidate = base;
    for (let i = 0; i < 5; i++) {
        const existing = await db
            .select({ id: users.id })
            .from(users)
            .where(eq(users.username, candidate))
            .limit(1);

        if (existing.length === 0) return candidate;
        candidate = `${base}_${Math.floor(1000 + Math.random() * 9000)}`;
    }
    return `${base}_${Date.now().toString().slice(-6)}`;
};

export const googleAuth = async (req, res) => {
    const { credential } = req.body;

    if (!credential) {
        return res.status(400).json({ success: false, message: 'Google credential is required' });
    }

    try {
        const ticket = await googleClient.verifyIdToken({
            idToken: credential,
            audience: process.env.GOOGLE_CLIENT_ID,
        });

        const {
            sub: googleId,
            email,
            email_verified: emailVerified,
            given_name: givenName,
            family_name: familyName,
            picture,
        } = ticket.getPayload();

        if (!email || !emailVerified) {
            return res.status(401).json({ success: false, message: 'Google account email is not verified' });
        }

        const normalizedEmail = email.toLowerCase();

        const [existing] = await db
            .select()
            .from(users)
            .where(or(eq(users.googleId, googleId), sql`LOWER(${users.email}) = ${normalizedEmail}`))
            .limit(1);

        let user;

        if (existing) {
            user = existing;
            if (!user.googleId) {
                const [updated] = await db
                    .update(users)
                    .set({
                        googleId,
                        userImage: user.userImage ?? picture ?? null,
                    })
                    .where(eq(users.id, user.id))
                    .returning();
                user = updated;
            }
        } else {
            const username = await generateUniqueUsername(normalizedEmail, givenName);
            const [inserted] = await db
                .insert(users)
                .values({
                    firstName: givenName || username,
                    lastName: familyName || null,
                    username,
                    email: normalizedEmail,
                    googleId,
                    userImage: picture || null,
                })
                .returning();
            user = inserted;
            logger.info({ userId: user.id, username }, 'User registered via Google');
        }

        return sendAuthResponse(req, res, user.id);
    } catch (err) {
        logger.warn({ err }, 'Google auth failed');
        return res.status(401).json({ success: false, message: 'Invalid Google token' });
    }
};