// PCI device information from sysfs, with names from the pci.ids database (Alpine package hwdata-pci).
import fs from 'node:fs';
import { config } from '../config.js';
import { readTextSync } from './fsx.js';

const PCI_IDS = ['/usr/share/hwdata/pci.ids', '/usr/share/misc/pci.ids'];
const VENDORS: Record<string, string> = { '10de': 'NVIDIA', '1002': 'AMD', '8086': 'Intel', '1b36': 'Red Hat', '10ec': 'Realtek', '144d': 'Samsung' };
const nameCache = new Map<string, string | null>();

function lookupName(vendor: string, device: string): string | null {
  const key = `${vendor}:${device}`;
  if (nameCache.has(key)) return nameCache.get(key)!;
  let found: string | null = null;
  const file = PCI_IDS.find((p) => fs.existsSync(p));
  if (file) {
    const text = fs.readFileSync(file, 'utf8');
    const vi = text.indexOf(`\n${vendor}  `);
    if (vi >= 0) {
      const vendorName = text.slice(vi + 7, text.indexOf('\n', vi + 1)).trim();
      const di = text.indexOf(`\n\t${device}  `, vi);
      const nextVendor = text.slice(vi + 1).search(/\n[0-9a-f]{4}  /);
      if (di >= 0 && (nextVendor < 0 || di < vi + 1 + nextVendor)) {
        const devName = text.slice(di + 8, text.indexOf('\n', di + 1)).trim();
        found = `${vendorName.replace(/ Corporation| Inc\.|, Inc\./g, '')} ${devName}`.trim();
      } else found = vendorName;
    }
  }
  nameCache.set(key, found);
  return found;
}

export interface PciInfo { addr: string; vendor: string; device: string; classCode: string; isGpu: boolean; name: string }

/** addr like "01:00.0" or "0000:01:00.0". */
export function pciInfo(addrRaw: string): PciInfo {
  const addr = addrRaw.includes(':') && addrRaw.split(':').length === 2 ? `0000:${addrRaw}` : addrRaw;
  const base = `${config.sysfs}/bus/pci/devices/${addr}`;
  const vendor = (readTextSync(`${base}/vendor`) ?? '').trim().replace(/^0x/, '');
  const device = (readTextSync(`${base}/device`) ?? '').trim().replace(/^0x/, '');
  const classCode = (readTextSync(`${base}/class`) ?? '').trim().replace(/^0x/, '');
  const isGpu = classCode.startsWith('03');
  const name = (vendor && device && lookupName(vendor, device)) || (vendor ? `${VENDORS[vendor] ?? vendor} PCI ${addrRaw}` : `PCI ${addrRaw}`);
  return { addr: addrRaw, vendor, device, classCode, isGpu, name };
}
