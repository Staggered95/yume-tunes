import { unlink } from 'fs/promises';
import { eq, asc, desc, max, not } from 'drizzle-orm';
import { v2 as cloudinary } from 'cloudinary';
import { db } from '../config/db.js';
import { quotes, heroBanners } from '../models/schema.js';
import { logger } from '../utils/logger.js';

cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
});

const getPublicIdFromUrl = (url) => {
    if (!url || !url.includes('cloudinary')) return null;
    const splitUrl = url.split('/');
    const filename = splitUrl[splitUrl.length - 1];
    const folder = splitUrl[splitUrl.length - 2];
    return `${folder}/${filename.split('.')[0]}`;
};

// --- QUOTES ---

const getQuotes = async (req, res) => {
    try {
        const rows = await db
            .select({
                id: quotes.id,
                quote_text: quotes.quoteText,
                author: quotes.author,
                anime: quotes.anime,
                quote_type: quotes.quoteType,
                is_active: quotes.isActive,
                created_at: quotes.createdAt,
            })
            .from(quotes)
            .orderBy(desc(quotes.createdAt));

        res.status(200).json({ success: true, data: rows });
    } catch (err) {
        logger.error({ err }, 'Error fetching quotes');
        res.status(500).json({ success: false, message: 'Error fetching quotes' });
    }
};

const addQuote = async (req, res) => {
    const { quote_text, author, anime, quote_type } = req.body;
    try {
        await db.insert(quotes).values({
            quoteText: quote_text,
            author,
            anime,
            quoteType: quote_type || 'normal',
        });
        logger.info({ author, anime, adminId: req.user?.id }, 'Quote added');
        res.status(201).json({ success: true, message: 'Quote added!' });
    } catch (err) {
        logger.error({ err }, 'Error adding quote');
        res.status(500).json({ success: false, message: 'Error adding quote' });
    }
};

const editQuote = async (req, res) => {
    const quoteId = Number(req.params.id);
    const { quote_text, author, anime, quote_type } = req.body;
    try {
        await db
            .update(quotes)
            .set({
                quoteText: quote_text,
                author,
                anime,
                quoteType: quote_type || 'normal',
            })
            .where(eq(quotes.id, quoteId));

        res.status(200).json({ success: true, message: 'Quote updated!' });
    } catch (err) {
        logger.error({ err, quoteId }, 'Error updating quote');
        res.status(500).json({ success: false, message: 'Error updating quote' });
    }
};

const toggleQuoteStatus = async (req, res) => {
    const quoteId = Number(req.params.id);
    try {
        await db
            .update(quotes)
            .set({ isActive: not(quotes.isActive) })
            .where(eq(quotes.id, quoteId));

        res.status(200).json({ success: true, message: 'Quote visibility toggled!' });
    } catch (err) {
        logger.error({ err, quoteId }, 'Error toggling quote');
        res.status(500).json({ success: false, message: 'Error toggling quote' });
    }
};

const deleteQuote = async (req, res) => {
    const quoteId = Number(req.params.id);
    try {
        await db.delete(quotes).where(eq(quotes.id, quoteId));
        logger.info({ quoteId, adminId: req.user?.id }, 'Quote deleted');
        res.status(200).json({ success: true, message: 'Quote deleted!' });
    } catch (err) {
        logger.error({ err, quoteId }, 'Error deleting quote');
        res.status(500).json({ success: false, message: 'Error deleting quote' });
    }
};

// --- BANNERS ---

const getBanners = async (req, res) => {
    try {
        const rows = await db
            .select({
                id: heroBanners.id,
                title: heroBanners.title,
                subtitle: heroBanners.subtitle,
                image_path: heroBanners.imagePath,
                target_url: heroBanners.targetUrl,
                banner_type: heroBanners.bannerType,
                display_order: heroBanners.displayOrder,
                is_active: heroBanners.isActive,
            })
            .from(heroBanners)
            .orderBy(asc(heroBanners.displayOrder));

        res.status(200).json({ success: true, data: rows });
    } catch (err) {
        logger.error({ err }, 'Error fetching banners');
        res.status(500).json({ success: false, message: 'Error fetching banners' });
    }
};

const addBanner = async (req, res) => {
    const { title, subtitle, target_url, banner_type } = req.body;

    if (!req.file) {
        return res.status(400).json({ success: false, message: 'Banner image is required' });
    }

    let imagePath = req.file.path;

    if (!imagePath.includes('cloudinary')) {
        try {
            const folderName = process.env.NODE_ENV === 'production' ? 'carousel_banners' : 'dev_carousel';
            const result = await cloudinary.uploader.upload(req.file.path, {
                folder: folderName,
                format: 'webp',
                transformation: [{ width: 1920, crop: 'limit' }, { quality: 'auto:best' }],
            });
            imagePath = result.secure_url;

            await unlink(req.file.path).catch(() => logger.debug({ path: req.file.path }, 'Temp banner cleanup skipped'));
        } catch (err) {
            logger.error({ err }, 'Cloudinary banner upload failed');
            return res.status(500).json({ success: false, message: 'Error uploading image to CDN' });
        }
    }

    try {
        const [orderRow] = await db
            .select({ maxOrder: max(heroBanners.displayOrder) })
            .from(heroBanners);
        const nextOrder = (orderRow?.maxOrder ?? -1) + 1;

        await db.insert(heroBanners).values({
            title,
            subtitle,
            imagePath,
            targetUrl: target_url,
            bannerType: banner_type || 'home',
            displayOrder: nextOrder,
        });

        logger.info({ title, bannerType: banner_type || 'home', adminId: req.user?.id }, 'Banner added');
        res.status(201).json({ success: true, message: 'Banner uploaded!' });
    } catch (err) {
        logger.error({ err, title }, 'Error saving banner to database');
        res.status(500).json({ success: false, message: 'Error saving banner to database' });
    }
};

const toggleBannerStatus = async (req, res) => {
    const bannerId = Number(req.params.id);
    try {
        await db
            .update(heroBanners)
            .set({ isActive: not(heroBanners.isActive) })
            .where(eq(heroBanners.id, bannerId));

        res.status(200).json({ success: true, message: 'Banner visibility toggled!' });
    } catch (err) {
        logger.error({ err, bannerId }, 'Error toggling banner');
        res.status(500).json({ success: false, message: 'Error toggling banner' });
    }
};

const deleteBanner = async (req, res) => {
    const bannerId = Number(req.params.id);
    try {
        const [banner] = await db
            .select({ imagePath: heroBanners.imagePath })
            .from(heroBanners)
            .where(eq(heroBanners.id, bannerId));

        if (banner) {
            const publicId = getPublicIdFromUrl(banner.imagePath);
            if (publicId) {
                await cloudinary.uploader.destroy(publicId);
            }
            await db.delete(heroBanners).where(eq(heroBanners.id, bannerId));
            logger.info({ bannerId, adminId: req.user?.id }, 'Banner deleted');
        }

        res.status(200).json({ success: true, message: 'Banner deleted!' });
    } catch (err) {
        logger.error({ err, bannerId }, 'Error deleting banner');
        res.status(500).json({ success: false, message: 'Error deleting banner' });
    }
};

export default {
    getQuotes,
    addQuote,
    toggleQuoteStatus,
    deleteQuote,
    editQuote,
    getBanners,
    addBanner,
    toggleBannerStatus,
    deleteBanner,
};