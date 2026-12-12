import { getAllTags } from '../services/tagService.js';
import { logger } from '../utils/logger.js';

const getTagList = async (req, res) => {
    try {
        const rows = await getAllTags();
        res.status(200).json({ success: true, data: rows });
    } catch (err) {
        logger.error({ err }, 'Error fetching tag list');
        res.status(500).json({ success: false, error: 'Database error' });
    }
};

export default { getTagList };