import * as songCtrl from './adminSongController.js';
import * as userCtrl from './adminUserController.js';
import * as metaCtrl from './adminMetaController.js';
import * as analyticsCtrl from './adminAnalyticsController.js';

export default {
    ...songCtrl,
    ...userCtrl,
    ...metaCtrl,
    ...analyticsCtrl,
};