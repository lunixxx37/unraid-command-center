// General widgets (spec §7.10), in catalogue order.
import type { WidgetType } from '../types';
import { clockWidget, dateWidget } from './ClockDate';
import { dividerWidget, spacerWidget } from './DividerSpacer';
import { headerWidget } from './Header';
import { infoCard } from './InfoCard';
import { statusIndicator } from './StatusIndicator';
import { markdownWidget, textWidget } from './TextMarkdown';

export const GENERAL_WIDGETS: WidgetType[] = [textWidget, markdownWidget, clockWidget, dateWidget, headerWidget, dividerWidget, spacerWidget, statusIndicator, infoCard];
