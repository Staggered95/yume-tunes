import { rateLimit } from 'express-rate-limit'

const jsonHandler = (message) => (_req, res) => {
    res.status(429).json({ success: false, message });
};

// 1. General API limiter — generous enough for normal browsing + audio/lyrics
export const apiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 400,
    standardHeaders: true,
    legacyHeaders: false,
    skip: (req) => req.path.startsWith('/ingest'), // don't throttle your own CLI
    handler: jsonHandler('Too many requests. Please slow down and try again shortly.'),
});

// 2. Strict Auth limiter — stops login/register/password-reset brute force
export const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 15,
    standardHeaders: true,
    legacyHeaders: false,
    skip: (req) => req.path === '/refresh' || req.path === '/me',
    handler: jsonHandler('Too many auth attempts. Please try again in 15 minutes.'),
});

// 3. Contact form limiter — prevents email spam
export const contactLimiter = rateLimit({
    windowMs: 60 * 60 * 1000, // 1 hour
    max: 5,
    standardHeaders: true,
    legacyHeaders: false,
    handler: jsonHandler('Too many messages sent. Please try again later.'),
});