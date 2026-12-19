// Geo & Security widgets (spec §7.7). Collected by widgets/registry.ts.
import type { WidgetType } from '../types';
import { geoMap } from './GeoMap';
import { geoIncoming } from './Incoming';
import { geoCountries } from './Countries';
import { geoIps } from './TopIps';
import { secEvents } from './SecEvents';
import { secLogins } from './SecLogins';

export const GEO_SECURITY_WIDGETS: WidgetType[] = [geoMap, geoIncoming, geoCountries, geoIps, secEvents, secLogins];
