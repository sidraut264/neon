import { createHandler } from '../src/handler.js';
import { providersFromEnv } from '../src/config.js';
import { createRouter } from '../src/router.js';
export const maxDuration = 300;
export default { fetch: createHandler(createRouter(providersFromEnv())) };
