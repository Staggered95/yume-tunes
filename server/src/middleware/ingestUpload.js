import multer from 'multer';
import path from 'path';
import crypto from 'crypto';
import fs from 'fs';

const baseDir = fs.existsSync('/public')
    ? '/public'
    : path.resolve(process.cwd(), 'public');

const audioDir = path.join(baseDir, 'audio');
if (!fs.existsSync(audioDir)) {
    fs.mkdirSync(audioDir, { recursive: true });
}

const ALLOWED_EXTS = new Set(['.m4a', '.mp3', '.opus', '.ogg', '.webm', '.aac']);

const storage = multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, audioDir),
    filename: (_req, file, cb) => {
        const ext = path.extname(file.originalname).toLowerCase() || '.m4a';
        const hash = crypto.randomBytes(6).toString('hex');
        cb(null, `ingest-${hash}-${Date.now()}${ext}`);
    },
});

const fileFilter = (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (file.mimetype.startsWith('audio/') || ALLOWED_EXTS.has(ext)) {
        return cb(null, true);
    }
    cb(new Error(`Unsupported audio file: ${file.originalname} (${file.mimetype})`), false);
};

const ingestUpload = multer({
    storage,
    fileFilter,
    limits: { fileSize: 50 * 1024 * 1024 },
});

export default ingestUpload;