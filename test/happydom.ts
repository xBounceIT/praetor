import { GlobalRegistrator } from '@happy-dom/global-registrator/lib/index.js';

// Match the app's origin so relative image URLs can resolve in Happy DOM.
GlobalRegistrator.register({ url: 'http://praetor.test/' });

declare global {
  // eslint-disable-next-line no-var
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
