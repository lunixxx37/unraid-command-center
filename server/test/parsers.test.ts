import { describe, it, expect } from 'vitest';
import { parseSyslogLine } from '../src/logs/sources.js';
import { classifySyslog, severityFromAppLine, SEV } from '../src/logs/classify.js';
import { parseNpmAccess } from '../src/access/access.js';
import { hexToIp, isPrivateIp } from '../src/util/ip.js';
import { parseSmart, mergeBootSections } from '../src/collectors/storage.js';
import { parseSockets, parseNetDev } from '../src/collectors/netparse.js';
import { parseIni, } from '../src/util/fsx.js';
import { fingerprint } from '../src/util/misc.js';
import { config } from '../src/config.js';

describe('syslog', () => {
  it('parses Unraid syslog lines', () => {
    const p = parseSyslogLine('Dec 17 07:30:27 tower sshd-session[163822]: Accepted publickey for root from 192.168.1.88 port 57173 ssh2', new Date(2026, 11, 17).getTime())!;
    expect(p.app).toBe('sshd-session');
    expect(p.pid).toBe(163822);
    expect(p.host).toBe('tower');
    expect(new Date(p.ts).getHours()).toBe(7);
    const c = classifySyslog(p.app, p.msg);
    expect(c.category).toBe('auth');
    expect(c.tags).toContain('login-ok');
  });
  it('year rollover: a December line read in January belongs to the previous year', () => {
    const p = parseSyslogLine('Dec 31 23:59:59 tower kernel: x', new Date(2027, 0, 1).getTime())!;
    expect(new Date(p.ts).getFullYear()).toBe(2026);
  });
  it('classifies kernel/OOM/network lines', () => {
    expect(classifySyslog('kernel', 'Out of memory: Killed process 123 (qemu)').severity).toBe(SEV.CRITICAL);
    expect(classifySyslog('kernel', 'docker0: port 19(vethdab987c) entered forwarding state').category).toBe('network');
    expect(classifySyslog('kernel', 'ata1.00: failed command: READ FPDMA QUEUED').category).toBe('hardware');
    expect(classifySyslog('sshd-session', 'Failed password for invalid user admin from 1.2.3.4 port 22 ssh2').tags).toContain('login-failed');
    expect(classifySyslog('webgui', 'Unsuccessful login user root from 192.168.1.50').category).toBe('auth');
  });
  it('application log levels', () => {
    expect(severityFromAppLine('time="x" level=error msg="boom"')).toBe(SEV.ERROR);
    expect(severityFromAppLine('[WRN] something')).toBe(SEV.WARNING);
    expect(severityFromAppLine('[2026-12-17 10:00:00.123 +01:00] [INF] [12] Main: started')).toBe(SEV.INFO);
  });
});

describe('npm access', () => {
  it('proxy-host format', () => {
    const e = parseNpmAccess('[17/Dec/2026:19:19:56 +0100] - 200 200 - POST http tower.local "/plugins/example/action.php" [Client 192.168.1.88] [Length 224] [Gzip -] [Sent-to 192.168.1.10] "Mozilla/5.0" "http://tower.local/Settings/Example"', 'x')!;
    expect(e.ip).toBe('192.168.1.88');
    expect(e.kind).toBe('lan');
    expect(e.status).toBe(200);
    expect(e.method).toBe('POST');
    expect(e.host).toBe('tower.local');
    expect(new Date(e.ts).toISOString()).toBe('2026-12-17T18:19:56.000Z');
  });
  it('fallback format via a tunnel', () => {
    config.tunnelIps.push('10.0.0.1');
    const e = parseNpmAccess('[17/Dec/2026:19:14:12 +0100] 404 - GET http 198.51.100.7 "/boaform/admin/login.asp" [Client 10.0.0.1] [Length 150] [Gzip -] "Mozilla/5.0" "-"', 'f')!;
    expect(e.kind).toBe('tunnel');
    expect(e.status).toBe(404);
    expect(e.path).toBe('/boaform/admin/login.asp');
  });
  it('public IP', () => {
    const e = parseNpmAccess('[01/Nov/2026:10:00:00 +0100] - 401 401 - GET https vault.example.com "/" [Client 203.0.113.15] [Length 10] [Gzip -] [Sent-to 192.168.1.10] "curl" "-"', 'p')!;
    expect(e.kind).toBe('http');
  });
});

describe('ip', () => {
  it('hex', () => {
    expect(hexToIp('0A01A8C0')).toBe('192.168.1.10');
    expect(hexToIp('0000000000000000FFFF00000A01A8C0')).toBe('192.168.1.10');
    expect(hexToIp('00000000000000000000000001000000')).toBe('::1');
  });
  it('private ranges', () => {
    expect(isPrivateIp('192.168.1.1')).toBe(true);
    expect(isPrivateIp('10.0.0.1')).toBe(true);
    expect(isPrivateIp('100.64.1.1')).toBe(true);
    expect(isPrivateIp('fd00::1')).toBe(true);
    expect(isPrivateIp('8.8.8.8')).toBe(false);
    expect(isPrivateIp('2606:4700::1')).toBe(false);
    expect(isPrivateIp('::ffff:192.168.1.1')).toBe(true);
  });
});

describe('proc', () => {
  it('net/dev and tcp', () => {
    const dev = parseNetDev('Inter-|   Receive\n face |bytes\n  eth0: 100 2 0 0 0 0 0 0 200 3 0 0 0 0 0 0\n');
    expect(dev[0]).toMatchObject({ name: 'eth0', rxBytes: 100, txBytes: 200 });
    const tcp = parseSockets('  sl  local_address rem_address   st\n   0: 0A01A8C0:0016 5801A8C0:C553 01 00000000:00000000 00:00000000 00000000     0        0 12345 1 0000000000000000 20 4 30 10 -1\n', 'tcp');
    expect(tcp[0]).toMatchObject({ lip: '192.168.1.10', lport: 22, rip: '192.168.1.88', rport: 50515, state: 'ESTABLISHED' });
  });
  it('emhttp ini', () => {
    const i = parseIni('["disk1"]\nname="disk1"\ntemp="35"\n["cache"]\nname="cache"\n');
    expect(i.disk1.temp).toBe('35');
    expect(i.cache.name).toBe('cache');
  });
});

describe('smart', () => {
  it('ATA', () => {
    const s = parseSmart(`SMART Attributes Data Structure revision number: 10
ID# ATTRIBUTE_NAME          FLAG     VALUE WORST THRESH TYPE      UPDATED  WHEN_FAILED RAW_VALUE
  5 Reallocated_Sector_Ct   0x0033   100   100   010    Pre-fail  Always       -       8
  9 Power_On_Hours          0x0032   070   070   000    Old_age   Always       -       26353
`);
    expect(s.kind).toBe('ata');
    expect(s.powerOnHours).toBe(26353);
    expect(s.health).toBe('crit');
  });
  it('NVMe', () => {
    const s = parseSmart(`SMART/Health Information (NVMe Log 0x02, NSID 0x1)
Critical Warning:                   0x00
Available Spare:                    100%
Available Spare Threshold:          10%
Percentage Used:                    56%
Power On Hours:                     11,878
Media and Data Integrity Errors:    0
`);
    expect(s.kind).toBe('nvme');
    expect(s.wear).toBe(56);
    expect(s.powerOnHours).toBe(11878);
    expect(s.health).toBe('ok');
  });
});

describe('disks.ini', () => {
  const merge = (text: string) => mergeBootSections(parseIni(text));
  const sec = (name: string, kv: Record<string, string>) => `["${name}"]\nname="${name}"\n${Object.entries({ status: 'DISK_OK', ...kv }).map(([k, v]) => `${k}="${v}"`).join('\n')}\n`;
  const usb = sec('flash', { device: 'sda', type: 'Flash', transport: 'usb', fsType: 'vfat', fsSize: '15292816', fsUsed: '2614400' });
  // Issue #9: mirrored boot pool on two SATA devices, each listed as pool member and as boot device
  const mirror =
    sec('boot', { device: 'sdw', type: 'Cache', fsType: 'auto' }) +
    sec('boot2', { device: 'sdv', type: 'Cache' }) +
    sec('flash', { device: 'sdw', type: 'Boot', fsType: 'zfs', fsSize: '1000', fsUsed: '250' }) +
    sec('flash2', { device: 'sdv', type: 'Boot' });

  it('lists each device of a mirrored boot pool once', () => {
    const r = merge(sec('disk1', { device: 'sdb', type: 'Data' }) + mirror);
    expect(r.map((x) => [x.name, x.d.device, x.boot])).toEqual([['disk1', 'sdb', null], ['boot', 'sdw', 'flash'], ['boot2', 'sdv', 'flash2']]);
    expect(new Set(r.map((x) => x.d.device)).size).toBe(r.length);
  });
  it('a pool used only for booting shows the usage of the boot partition', () => {
    const [boot, boot2] = merge(mirror);
    expect(boot.d).toMatchObject({ type: 'Cache', fsType: 'zfs', fsSize: '1000', fsUsed: '250' });
    expect(boot2.d.fsSize).toBe('');
  });
  it('a pool that also holds data never takes the usage of the boot partition', () => {
    const flash = sec('flash', { device: 'nvme0n1', type: 'Boot', fsType: 'vfat', fsSize: '4000', fsUsed: '900' });
    const started = merge(sec('cache', { device: 'nvme0n1', type: 'Cache', bootPool: 'yes', fsType: 'zfs', fsSize: '900000', fsUsed: '1234' }) + flash);
    expect(started).toHaveLength(1);
    expect(started[0].d).toMatchObject({ fsType: 'zfs', fsSize: '900000', fsUsed: '1234' });
    const stopped = merge(sec('cache', { device: 'nvme0n1', type: 'Cache', bootPool: 'yes', fsType: 'zfs' }) + flash);
    expect(stopped[0].d.fsSize).toBeUndefined();
  });
  it('keeps a fault that only the boot section reports', () => {
    const r = merge(sec('boot', { device: 'sdw', type: 'Cache', color: 'green-on' }) + sec('flash', { device: 'sdw', type: 'Boot', status: 'DISK_DSBL', color: 'red-on' }));
    expect(r[0].d).toMatchObject({ status: 'DISK_DSBL', color: 'red-on' });
  });
  it('leaves a USB flash drive and a boot device without a pool alone, skips empty slots', () => {
    expect(merge(usb + sec('disk2', { device: '', type: 'Data', status: 'DISK_NP' })).map((x) => [x.name, x.boot])).toEqual([['flash', null]]);
    expect(merge(sec('flash', { device: 'sdw', type: 'Boot' })).map((x) => [x.name, x.boot])).toEqual([['flash', 'flash']]);
  });
});

describe('fingerprint', () => {
  it('groups variants', () => {
    expect(fingerprint('Connection from 1.2.3.4 port 5555')).toBe(fingerprint('Connection from 5.6.7.8 port 6666'));
  });
});
