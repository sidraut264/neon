import { providersFromEnv } from '../src/config.js';
import { createModelsHandler } from '../src/models.js';
export default { fetch: createModelsHandler(providersFromEnv()) };
