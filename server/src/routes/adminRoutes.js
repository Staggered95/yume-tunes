import express from 'express';
import adminController from '../controllers/admin/index.js';
import contentController from '../controllers/contentController.js';
import collectionController from '../controllers/collectionController.js';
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

// COLLECTIONS MANAGEMENT
router.get('/collections', adminAndMod, collectionController.adminGetCollections);
router.get('/collections/:id', adminAndMod, collectionController.adminGetCollectionById);
router.post('/collections', adminAndMod, bannerUpload.single('cover_image'), collectionController.adminCreateCollection);
router.put('/collections/:id', adminAndMod, bannerUpload.single('cover_image'), collectionController.adminUpdateCollection);
router.put('/collections/:id/toggle', adminAndMod, collectionController.adminToggleCollection);
router.delete('/collections/:id', adminOnly, collectionController.adminDeleteCollection);

// Others
router.get('/lyrics/missing', adminAndMod, adminController.getMissingLyrics);
router.post('/songs/:id/trim', adminController.trimSongAudio);

export default router;