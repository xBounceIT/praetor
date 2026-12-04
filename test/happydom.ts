import { GlobalRegistrator } from '@happy-dom/global-registrator/lib/index.js';

GlobalRegistrator.register({ url: 'http://localhost:3000/' });

declare global {
  // eslint-disable-next-line no-var
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
