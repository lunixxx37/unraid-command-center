// GPU widgets (spec §7.4). Collected by widgets/registry.ts.
import type { WidgetType } from '../types';
import { gpuUsage } from './usage';
import { gpuTemp } from './temp';
import { gpuFan, gpuPower, gpuVram } from './notCollected';

export const GPU_WIDGETS: WidgetType[] = [gpuUsage, gpuTemp, gpuVram, gpuPower, gpuFan];
