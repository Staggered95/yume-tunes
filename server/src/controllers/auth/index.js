import * as coreAuth from './coreAuthController.js';
import * as passwordCtrl from './passwordController.js';
import * as googleCtrl from './googleAuthController.js';

export default {
    ...coreAuth,
    ...passwordCtrl,
    ...googleCtrl,
};