// System widgets (spec §7.3). Collected by widgets/registry.ts.
import type { WidgetType } from '../types';
import { cpuUsage } from './cpu';
import { coreUsage } from './cores';
import { ramUsage } from './ram';
import { systemLoad } from './load';
import { uptime } from './uptime';
import { systemTemp } from './temp';

export const SYSTEM_WIDGETS: WidgetType[] = [cpuUsage, coreUsage, ramUsage, systemLoad, uptime, systemTemp];
