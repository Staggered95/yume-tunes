/* ==================================================
 * FILE: ./routes/userRoutes.js
 * ================================================== */
import express from 'express';
import verifyToken from '../middleware/verifyToken.js';
import userController from '../controllers/userController.js';
import telemetryController from '../controllers/telemetryController.js';

import upload from '../middleware/upload.js';
import bannerUpload from '../middleware/bannerUpload.js'; 

const router = express.Router();

router.use(verifyToken);
router.get('/likedsongs', userController.getLikedSongs);
router.get('/likedsongs/minimal', userController.getLikedSongsMinimalData);
router.get('/', userController.getUserDetails);
router.post('/telemetry', telemetryController.logListenEvent);
router.get('/home-data', userController.getUserHomeData);
router.get('/history', userController.getListeningHistory);

router.post('/upload-avatar', upload.single('user_image'), userController.uploadAvatar);

router.post('/upload-banner', bannerUpload.single('banner_image'), userController.uploadBanner);

router.put('/update', userController.updateProfile);
router.post('/likedsongs/:id', userController.toggleLikeSong);

export default router;


/* ==================================================
 * FILE: ./routes/artistRoutes.js
 * ================================================== */
import express from 'express';
import artistController from '../controllers/artistController.js';
const router = express.Router();

router.get('/', artistController.getArtists);
router.get('/:name', artistController.getArtistDetails);

export default router;


/* ==================================================
 * FILE: ./routes/authRoutes.js
 * ================================================== */
import express from 'express';
import authController from '../controllers/authController.js';
import verifyToken from '../middleware/verifyToken.js';
const router = express.Router();

router.post('/login', authController.login);
router.post('/register', authController.register);
router.get('/refresh', authController.refresh);
router.post("/refresh", authController.refresh);
router.post('/logout', authController.logout);
router.get('/me', verifyToken, authController.me);
router.post('/forgot-password', authController.forgotPassword);
router.post('/reset-password/:id/:token', authController.resetPassword);
router.post('/google', authController.googleAuth);

export default router;



/* ==================================================
 * FILE: ./routes/contactRoutes.js
 * ================================================== */
import express from 'express';
import rateLimit from 'express-rate-limit';
import { submitContactForm } from '../controllers/contactController.js';

const router = express.Router();

// HE BOT SHIELD: Max 3 requests per hour per IP address
const contactLimiter = rateLimit({
    windowMs: 60 * 60 * 1000, // 1 hour window
    max: 3, // limit each IP to 3 requests per windowMs
    message: { success: false, message: 'You have reached the maximum number of messages. Please try again later.' },
    standardHeaders: true, 
    legacyHeaders: false,
});

// Apply the limiter ONLY to the contact endpoint
router.post('/', contactLimiter, submitContactForm);

export default router;


/* ==================================================
 * FILE: ./routes/playlistRoutes.js
 * ================================================== */
import express from 'express';
import playlistController from '../controllers/playlistController.js';
import verifyToken from '../middleware/verifyToken.js';
const router = express.Router();

router.use(verifyToken);

router.post('/', playlistController.createPlaylist);
router.get('/', playlistController.getPlaylists);
router.get('/:id', playlistController.getPlaylistById);
router.post('/:playlistId/songs', playlistController.addToPlaylist);
router.delete('/:playlistId/songs/:songId', playlistController.deleteFromPlaylist);
router.delete('/:id', playlistController.deletePlaylist);
router.put('/:id', playlistController.updatePlaylist);

export default router;


/* ==================================================
 * FILE: ./routes/searchRoutes.js
 * ================================================== */
import express from 'express';
import searchController from '../controllers/searchController.js';

const router = express.Router();

router.get('/', searchController.getGlobalSearch);

export default router;


/* ==================================================
 * FILE: ./routes/homeRoutes.js
 * ================================================== */
import express from 'express';
import homeController from '../controllers/homeController.js';
const router = express.Router();

router.get('/data', homeController.getPublicHomeData);

export default router;


/* ==================================================
 * FILE: ./routes/genreRoutes.js
 * ================================================== */
import express from 'express';
import genreController from '../controllers/genreController.js';
const router = express.Router();

router.get('/', genreController.getGenreList);

export default router;


/* ==================================================
 * FILE: ./routes/adminRoutes.js
 * ================================================== */
import express from 'express';
import adminController from '../controllers/adminController.js';
import contentController from '../controllers/contentController.js';
import verifyToken from '../middleware/verifyToken.js';
import authorizeRoles from '../middleware/authorizeRoles.js';
import songUpload from '../middleware/songUpload.js';
import bannerUpload from '../middleware/bannerUpload.js';

const router = express.Router();

router.use(verifyToken);

const adminAndMod = authorizeRoles('admin', 'moderator');
const adminOnly = authorizeRoles('admin');

const uploadFields = songUpload.fields([
    { name: 'audio_file', maxCount: 1 },
    { name: 'cover_image', maxCount: 1 }
]);

// USER MANAGEMENT (Strictly Admin Only)
router.get('/users', adminOnly, adminController.getAllUsers);
router.put('/users/:id/role', adminOnly, adminController.updateUserRole);

// ANALYTICS
router.get('/analytics/dashboard', adminAndMod, adminController.getDashboardStats);

// SONG MANAGEMENT
router.get('/songs', adminAndMod, adminController.getAllSongs);
router.post('/songs', adminAndMod, uploadFields, adminController.addSong);
router.put('/songs/:id', adminAndMod, uploadFields, adminController.updateSong);
router.put('/songs/:id/lyrics', adminAndMod, adminController.updateLyrics);
router.get('/songs/auto-lyrics', adminAndMod, adminController.autoGenerateLyrics);
router.delete('/songs/:id', adminOnly, adminController.deleteSong);

// ANIME & ARTISTS MANAGEMENT
router.get('/artists', verifyToken, adminAndMod, adminController.getAllArtists);
router.delete('/artists/:id', verifyToken, adminOnly, adminController.deleteArtist);
router.put('/artists/:id', verifyToken, adminOnly, adminController.updateArtist);
router.get('/animes', verifyToken, adminAndMod, adminController.getAllAnimes);
router.delete('/animes/:id', verifyToken, adminOnly, adminController.deleteAnime);
router.put('/animes/:id', verifyToken, adminOnly, adminController.updateAnime);

// QUOTES MANAGEMENT
router.get('/quotes', adminAndMod, contentController.getQuotes);
router.post('/quotes', adminAndMod, contentController.addQuote);
router.put('/quotes/:id', adminAndMod, contentController.editQuote);
router.put('/quotes/:id/toggle', adminAndMod, contentController.toggleQuoteStatus);
router.delete('/quotes/:id', adminOnly, contentController.deleteQuote);


// BANNERS MANAGEMENT
router.get('/banners', adminAndMod, contentController.getBanners);
router.post('/banners', adminAndMod, bannerUpload.single('banner_image'), contentController.addBanner);
router.put('/banners/:id/toggle', adminAndMod, contentController.toggleBannerStatus);
router.delete('/banners/:id', adminOnly, contentController.deleteBanner);

export default router;


/* ==================================================
 * FILE: ./routes/songRoutes.js
 * ================================================== */
import express from 'express';
import songController from '../controllers/songController.js';
const router = express.Router();

router.get('/all', songController.getAllSongs);
router.get('/search', songController.getSearchResults); 
router.get('/artist/:name', songController.getSongsByArtist);
router.get('/genre', songController.getSongsByGenre);
router.get('/anime/:title', songController.getSongsByAnime);



export default router;


/* ==================================================
 * FILE: ./routes/animeRoutes.js
 * ================================================== */
import express from 'express';
import animeController from "../controllers/animeController.js";
const router = express.Router();

router.get('/', animeController.getAllAnime);

export default router;


