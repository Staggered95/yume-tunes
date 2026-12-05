import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { eq } from 'drizzle-orm';
import { db } from '../../config/db.js';
import { users } from '../../models/schema.js';
import { sendEmail } from '../../utils/sendEmail.js';
import { logger } from '../../utils/logger.js';

const buildResetEmailHtml = (username, resetLink) => `
<div style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; max-width: 600px; margin: 0 auto; background-color: #121212; border: 1px solid #2a2a3a; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 15px rgba(0,0,0,0.5);">
    <div style="background-color: #1a1a2e; text-align: center; padding: 30px 20px; border-bottom: 2px solid #9D5CFA;">
        <img src="https://res.cloudinary.com/ddc6silap/image/upload/mascot_ipgjzj.png" alt="YumeTunes Mascot" style="max-width: 120px; height: auto; margin-bottom: 15px;" />
        <h1 style="color: #ffffff; margin: 0; font-size: 28px; letter-spacing: 1px;">Yume<span style="color: #9D5CFA;">Tunes</span></h1>
    </div>
    <div style="padding: 40px 30px; color: #e0e0e0;">
        <h2 style="color: #ffffff; font-size: 22px; margin-top: 0;">Password Reset Request</h2>
        <p style="font-size: 16px; line-height: 1.6;">Hello <strong style="color: #ffffff;">${username}</strong>,</p>
        <p style="font-size: 16px; line-height: 1.6;">We received a request to reset the password for your YumeTunes account. To proceed, please click the button below.</p>
        <div style="background-color: rgba(157, 92, 250, 0.1); border-left: 4px solid #9D5CFA; padding: 15px 20px; margin: 30px 0; border-radius: 0 8px 8px 0;">
            <p style="margin: 0; font-size: 14px; color: #e0e0e0;">⏱️ This link is securely encrypted and will expire in exactly <strong style="color: #9D5CFA;">15 minutes</strong>.</p>
        </div>
        <div style="text-align: center; margin: 40px 0;">
            <a href="${resetLink}" style="background-color: #9D5CFA; color: #ffffff; padding: 16px 36px; text-decoration: none; border-radius: 50px; font-weight: bold; font-size: 16px; text-transform: uppercase; letter-spacing: 1px; display: inline-block;">Reset My Password</a>
        </div>
        <p style="font-size: 14px; color: #888888; line-height: 1.6; border-top: 1px solid #2a2a3a; padding-top: 25px;">
            If you did not request a password reset, you can safely ignore this email. Your account remains completely secure and your password will not be changed.
        </p>
    </div>
    <div style="background-color: #0a0a0a; text-align: center; padding: 25px 20px; color: #666666; font-size: 12px;">
        <p style="margin: 0;">&copy; ${new Date().getFullYear()} YumeTunes. All rights reserved.</p>
        <p style="margin: 8px 0 0 0;">Your Personal Anime Music Sanctuary</p>
    </div>
</div>
`;

export const forgotPassword = async (req, res) => {
    const { email } = req.body;

    try {
        const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);

        if (!user) {
            return res.status(200).json({
                success: true,
                message: 'If that email exists in our system, a reset link has been sent.',
            });
        }

        if (!user.passwordHash) {
            return res.status(400).json({
                success: false,
                error: 'This account uses Google Sign-In. Please continue with Google.',
            });
        }

        const secret = process.env.JWT_SECRET + user.passwordHash;
        const token = jwt.sign({ email: user.email, id: user.id }, secret, { expiresIn: '15m' });
        const resetLink = `${process.env.MAIN_URL}/reset-password/${user.id}/${token}`;

        await sendEmail({
            to: user.email,
            subject: 'YumeTunes - Password Reset Request',
            html: buildResetEmailHtml(user.username, resetLink),
        });

        logger.info({ userId: user.id }, 'Password reset email sent');
        res.status(200).json({
            success: true,
            message: 'If that email exists in our system, a reset link has been sent.',
        });
    } catch (err) {
        logger.error({ err }, 'Forgot password error');
        res.status(500).json({
            success: false,
            message: 'An error occurred while attempting to send the email.',
        });
    }
};

export const resetPassword = async (req, res) => {
    const userId = Number(req.params.id);
    const { token } = req.params;
    const { newPassword } = req.body;

    try {
        const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);

        if (!user) {
            return res.status(400).json({ success: false, message: 'Invalid reset link.' });
        }

        const secret = process.env.JWT_SECRET + user.passwordHash;

        try {
            jwt.verify(token, secret);
        } catch {
            return res.status(400).json({
                success: false,
                message: 'This reset link has expired or has already been used.',
            });
        }

        const isSamePassword = await bcrypt.compare(newPassword, user.passwordHash);
        if (isSamePassword) {
            return res.status(400).json({
                success: false,
                message: 'Your new password cannot be the same as your current password.',
            });
        }

        const salt = await bcrypt.genSalt(10);
        const newHashedPassword = await bcrypt.hash(newPassword, salt);

        await db.update(users).set({ passwordHash: newHashedPassword }).where(eq(users.id, userId));

        logger.info({ userId }, 'Password reset completed');
        res.status(200).json({
            success: true,
            message: 'Password has been successfully reset! You can now log in.',
        });
    } catch (err) {
        logger.error({ err, userId }, 'Reset password error');
        res.status(500).json({
            success: false,
            message: 'An error occurred while resetting the password.',
        });
    }
};