import express from 'express';
import 'dotenv/config';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import helmet from 'helmet';
import path from 'path';
import { fileURLToPath } from 'url';
import { startRecommendationCrons } from './services/recommendationCron.js';
import { apiLimiter, authLimiter, contactLimiter } from './middleware/rateLimiters.js';
import songRoutes from './routes/songRoutes.js';
import animeRoutes from './routes/animeRoutes.js';
import artistRoutes from './routes/artistRoutes.js';
import genreRoutes from './routes/genreRoutes.js';
import authRoutes from './routes/authRoutes.js';
import playlistRoutes from './routes/playlistRoutes.js';
import userRoutes from './routes/userRoutes.js';
import searchRoutes from './routes/searchRoutes.js';
import homeRoutes from './routes/homeRoutes.js';
import adminRoutes from './routes/adminRoutes.js';
import contactRoutes from './routes/contactRoutes.js';
import ingestRoutes from './routes/ingestRoutes.js';
import tagRoutes from './routes/tagRoutes.js';
import collectionRoutes from './routes/collectionRoutes.js';
import { logger, httpLogger } from './utils/logger.js';

const app = express();
app.set('trust proxy', 1);

const port = 5000;

const allowedOrigins = [
    'http://localhost:5173',
    'https://yumetunes.duckdns.org',
    'https://www.yumetunes.duckdns.org'
];

app.use(helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    contentSecurityPolicy: false
}));

app.use(cors({
    origin: function (origin, callback) {
        if (!origin) {
            return callback(null, true);
        }
        if (allowedOrigins.includes(origin)) {
            return callback(null, true);
        }
        logger.warn({ origin }, 'Blocked CORS request');
        return callback(null, false);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization']
}));

app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));
app.use(cookieParser());
app.use(httpLogger);

if (process.env.NODE_ENV !== 'production') {
    const __dirpath = path.dirname(fileURLToPath(import.meta.url));
    app.use('/images/covers', express.static(path.join(__dirpath, '../public/images/covers')));
    app.use('/images/users', express.static(path.join(__dirpath, '../public/images/users')));
    app.use('/images/banners', express.static(path.join(__dirpath, '../public/images/banners')));
    app.use('/audio', express.static(path.join(__dirpath, '../public/audio')));

    app.use(['/audio', '/images'], (req, res) => {
        res.redirect(302, `https://yumetunes.duckdns.org${req.originalUrl}`);
    });
}

// Rate Limiters
app.use(apiLimiter);
app.use('/auth', authLimiter);
app.use('/contact', contactLimiter);

// ROUTES
app.use('/songs', songRoutes);
app.use('/animes', animeRoutes);
app.use('/artists', artistRoutes);
app.use('/genres', genreRoutes);
app.use('/auth', authRoutes);
app.use('/playlists', playlistRoutes);
app.use('/user', userRoutes);
app.use('/search', searchRoutes);
app.use('/home', homeRoutes);
app.use('/admin', adminRoutes);
app.use('/contact', contactRoutes);
app.use('/ingest', ingestRoutes);
app.use('/tags', tagRoutes);
app.use('/collections', collectionRoutes);

if (process.env.ENABLE_RECOMMENDATION_CRONS === 'true') {
    startRecommendationCrons();
}

app.listen(port, '0.0.0.0', () => {
    logger.info({ port, env: process.env.NODE_ENV || 'development' }, 'Server started');
});