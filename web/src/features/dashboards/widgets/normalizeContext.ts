// Normalisation context backed by the widget registry (documents read from local storage, the server or a file).
// Its own module, so view mode and presentation can use it without importing the editor store (PERF-8).
import type { NormalizeContext } from '../model/validate';
import { isKnownWidgetType, widgetTypeDefaults } from './registry';

export const registryNormalizeContext: NormalizeContext = {
  knownType: isKnownWidgetType,
  typeDefaults: widgetTypeDefaults,
};
