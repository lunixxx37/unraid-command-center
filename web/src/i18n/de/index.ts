// German dictionary, merged from per-area files (each area owns its file).
import { common } from './common';
import { shell } from './shell';
import { components } from './components';
import { lib } from './lib';
import { overview } from './overview';
import { hardware } from './hardware';
import { vms } from './vms';
import { storage } from './storage';
import { network } from './network';
import { traffic } from './traffic';
import { geo } from './geo';
import { docker } from './docker';
import { logs } from './logs';
import { security } from './security';
import { alerts } from './alerts';
import { services } from './services';
import { settings } from './settings';

export const de: Record<string, string> = {
  ...common,
  ...shell,
  ...components,
  ...lib,
  ...overview,
  ...hardware,
  ...vms,
  ...storage,
  ...network,
  ...traffic,
  ...geo,
  ...docker,
  ...logs,
  ...security,
  ...alerts,
  ...services,
  ...settings,
};
