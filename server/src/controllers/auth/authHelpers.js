import jwt from 'jsonwebtoken';

export const generateTokens = (userId) => {
    const accessToken = jwt.sign({ id: userId }, process.env.JWT_SECRET, { expiresIn: '15m' });
    const refreshToken = jwt.sign({ id: userId }, process.env.REFRESH_TOKEN_SECRET, { expiresIn: '7d' });
    return { accessToken, refreshToken };
};

export const sendAuthResponse = (req, res, userId) => {
    const { accessToken, refreshToken } = generateTokens(userId);
    const isMobile = req.headers['x-client-type'] === 'mobile';

    if (!isMobile) {
        res.cookie('jwt', refreshToken, {
            httpOnly: true,
            secure: process.env.NODE_ENV === 'production',
            sameSite: 'Strict',
            maxAge: 7 * 24 * 60 * 60 * 1000,
        });
    }

    return res.status(200).json({
        success: true,
        token: accessToken,
        ...(isMobile && { refreshToken }),
    });
};