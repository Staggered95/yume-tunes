import * as libraryCtrl from './userLibraryController.js';
import * as activityCtrl from './userActivityController.js';
import * as profileCtrl from './userProfileController.js';

export default {
    ...libraryCtrl,
    ...activityCtrl,
    ...profileCtrl,
};