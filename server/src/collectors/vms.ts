// VMs via libvirt (read-only socket only, virsh -r). CPU additionally from the machine.slice cgroup.
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { config } from '../config.js';
import { readText, listDir } from '../util/fsx.js';
import { errMsg, round } from '../util/misc.js';
import { sources } from '../core/source.js';
import { hub } from '../core/hub.js';
import { record } from '../core/history.js';
import { every } from '../core/scheduler.js';
import { settings } from '../core/settings.js';
import { pciInfo } from '../util/pci.js';
import { L } from '../i18n.js';

const URI = () => `qemu:///system?socket=${config.libvirtSock}`;

function virsh(args: string[], timeout = 8000): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile('virsh', ['-r', '-c', URI(), ...args], { timeout, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) reject(new Error((stderr || err.message).toString().trim().slice(0, 300)));
      else resolve(stdout);
    });
  });
}

interface XmlInfo { vcpus: number; memKiB: number; pins: Record<number, string>; emulatorPin: string | null; hostdevs: string[]; disks: { dev: string; file: string }[]; ifaces: { dev: string | null; mac: string; bridge: string | null }[]; os: string | null; autostart?: boolean }
const xmlCache = new Map<string, { t: number; info: XmlInfo }>();
const prevStats = new Map<string, { t: number; cpu: number; rx: number; tx: number; rd: number; wr: number }>();
let vms: any[] = [];
let vmIfaces: Record<string, string> = {};

function parseXml(x: string): XmlInfo {
  const pins: Record<number, string> = {};
  for (const m of x.matchAll(/<vcpupin vcpu='(\d+)' cpuset='([^']+)'/g)) pins[Number(m[1])] = m[2];
  const hostdevs: string[] = [];
  for (const m of x.matchAll(/<hostdev[\s\S]*?<\/hostdev>/g)) {
    const a = /<address domain='0x([0-9a-f]+)' bus='0x([0-9a-f]+)' slot='0x([0-9a-f]+)' function='0x([0-9a-f]+)'/.exec(m[0]);
    if (a) hostdevs.push(`${a[2].padStart(2, '0')}:${a[3].padStart(2, '0')}.${a[4]}`);
  }
  const disks: XmlInfo['disks'] = [];
  for (const m of x.matchAll(/<disk type='file' device='disk'>[\s\S]*?<source file='([^']+)'[\s\S]*?<target dev='([^']+)'/g)) disks.push({ file: m[1], dev: m[2] });
  const ifaces: XmlInfo['ifaces'] = [];
  for (const m of x.matchAll(/<interface type='[^']+'>([\s\S]*?)<\/interface>/g)) {
    ifaces.push({ mac: /<mac address='([^']+)'/.exec(m[1])?.[1] ?? '', bridge: /<source bridge='([^']+)'/.exec(m[1])?.[1] ?? null, dev: /<target dev='([^']+)'/.exec(m[1])?.[1] ?? null });
  }
  return {
    vcpus: Number(/<vcpu[^>]*>(\d+)<\/vcpu>/.exec(x)?.[1] ?? 0),
    memKiB: Number(/<memory unit='KiB'>(\d+)<\/memory>/.exec(x)?.[1] ?? 0),
    pins, emulatorPin: /<emulatorpin cpuset='([^']+)'/.exec(x)?.[1] ?? null,
    hostdevs, disks, ifaces,
    os: /<vmtemplate[^>]*os='([^']+)'/.exec(x)?.[1] ?? null,
  };
}


function parseDomstats(text: string) {
  const out = new Map<string, Record<string, string>>();
  let cur: Record<string, string> | null = null;
  for (const line of text.split('\n')) {
    const d = /^Domain: '(.+)'$/.exec(line.trim());
    if (d) {
      cur = {};
      out.set(d[1], cur);
      continue;
    }
    const kv = /^\s+([^=]+)=(.*)$/.exec(line);
    if (kv && cur) cur[kv[1]] = kv[2];
  }
  return out;
}

async function machineCgroupCpu(name: string): Promise<number | null> {
  const base = path.join(config.hostCgroup, 'machine');
  for (const d of await listDir(base)) {
    if (d.endsWith(`-${name.replace(/ /g, '\\x20')}.libvirt-qemu`) || d.endsWith(`-${name}.libvirt-qemu`)) {
      const st = await readText(path.join(base, d, 'cpu.stat'));
      const u = /usage_usec (\d+)/.exec(st ?? '');
      return u ? Number(u[1]) * 1000 : null;
    }
  }
  return null;
}

async function refresh() {
  if (!fs.existsSync(config.libvirtSock)) {
    sources.unavailable('vms', L('The read-only libvirt socket is not mounted (VM manager disabled?).', 'Der libvirt-Lese-Socket ist nicht eingebunden (VM-Manager aus?).'), undefined, config.libvirtSock);
    vms = [];
    hub.publish('vms', { vms, q: sources.q('vms') });
    return;
  }
  const listText = await virsh(['list', '--all']);
  const lines = listText.split('\n').slice(2).filter((l) => l.trim());
  const doms = lines.map((l) => {
    const m = /^\s*(\S+)\s+(.+?)\s{2,}(.+?)\s*$/.exec(l);
    return m ? { id: m[1], name: m[2].trim(), state: m[3].trim() } : null;
  }).filter((x): x is { id: string; name: string; state: string } => !!x);
  const statsText = await virsh(['domstats', '--state', '--cpu-total', '--balloon', '--interface', '--block', '--vcpu', '--list-active']).catch(() => '');
  const stats = parseDomstats(statsText);
  let autostartList: string[] = [];
  try {
    autostartList = (await virsh(['list', '--all', '--autostart', '--name'])).split('\n').map((s) => s.trim()).filter(Boolean);
  } catch { /* ignore */ }
  const t = Date.now();
  const out: any[] = [];
  const ifMap: Record<string, string> = {};
  for (const d of doms) {
    let xi = xmlCache.get(d.name);
    if (!xi || t - xi.t > 300000 || (d.state === 'running' && !xi.info.ifaces.some((i) => i.dev))) {
      try {
        xi = { t, info: parseXml(await virsh(['dumpxml', d.name])) };
        xmlCache.set(d.name, xi);
      } catch {
        /* without details */
      }
    }
    const info = xi?.info;
    const s = stats.get(d.name);
    const running = d.state === 'running';
    let cpuPct: number | null = null, rx: number | null = null, tx: number | null = null, rd: number | null = null, wr: number | null = null;
    let cpuTime = s ? Number(s['cpu.time']) : NaN;
    if (!Number.isFinite(cpuTime) && running) cpuTime = (await machineCgroupCpu(d.name)) ?? NaN;
    let rxTot = 0, txTot = 0, rdTot = 0, wrTot = 0;
    if (s) {
      for (const [k, v] of Object.entries(s)) {
        if (/^net\.\d+\.rx\.bytes$/.test(k)) rxTot += Number(v);
        if (/^net\.\d+\.tx\.bytes$/.test(k)) txTot += Number(v);
        if (/^block\.\d+\.rd\.bytes$/.test(k)) rdTot += Number(v);
        if (/^block\.\d+\.wr\.bytes$/.test(k)) wrTot += Number(v);
        const ni = /^net\.(\d+)\.name$/.exec(k);
        if (ni) ifMap[v] = d.name;
      }
    }
    const p = prevStats.get(d.name);
    if (running && p && t > p.t && Number.isFinite(cpuTime)) {
      const dt = (t - p.t) / 1000;
      cpuPct = Math.max(0, ((cpuTime - p.cpu) / 1e9 / dt) * 100);
      rx = Math.max(0, (rxTot - p.rx) / dt);
      tx = Math.max(0, (txTot - p.tx) / dt);
      rd = Math.max(0, (rdTot - p.rd) / dt);
      wr = Math.max(0, (wrTot - p.wr) / dt);
    }
    if (running && Number.isFinite(cpuTime)) prevStats.set(d.name, { t, cpu: cpuTime, rx: rxTot, tx: txTot, rd: rdTot, wr: wrTot });
    else prevStats.delete(d.name);
    const vcpus = info?.vcpus ?? (s ? Number(s['vcpu.current']) : 0);
    const balloonCur = s ? Number(s['balloon.current']) * 1024 : null;
    const vm = {
      name: d.name, state: d.state, running, autostart: autostartList.includes(d.name),
      vcpus, pins: info?.pins ?? {}, emulatorPin: info?.emulatorPin ?? null,
      memory: info ? info.memKiB * 1024 : balloonCur,
      memoryRss: s && s['balloon.rss'] ? Number(s['balloon.rss']) * 1024 : null,
      hostdevs: (info?.hostdevs ?? []).map((a) => {
        const p = pciInfo(a);
        return { addr: a, name: p.name, isGpu: p.isGpu };
      }),
      disks: info?.disks ?? [], ifaces: info?.ifaces ?? [],
      cpu: round(cpuPct, 1), cpuOfVcpus: cpuPct !== null && vcpus ? round(cpuPct / vcpus, 1) : null,
      netRx: round(rx, 0), netTx: round(tx, 0), diskRead: round(rd, 0), diskWrite: round(wr, 0),
      os: info?.os ?? null,
    };
    out.push(vm);
    if (running) {
      record(`vm.${d.name}.cpu`, vm.cpuOfVcpus);
      record(`vm.${d.name}.rx`, rx);
      record(`vm.${d.name}.tx`, tx);
      record(`vm.${d.name}.mem`, vm.memoryRss ?? vm.memory);
      record(`vm.${d.name}.diskRead`, rd);
      record(`vm.${d.name}.diskWrite`, wr);
    }
  }
  vms = out;
  vmIfaces = ifMap;
  sources.ok('vms');
  hub.publish('vms', { vms, q: sources.q('vms') });
}

export function getVms() {
  return vms;
}
export function getVmIfaces() {
  return vmIfaces;
}

export async function startVms() {
  sources.define('vms', () => L('VMs (libvirt, read-only)', 'VMs (libvirt, nur lesend)'), 'VMs', settings().intervals.vms);
  every('vms', () => settings().intervals.vms, async () => {
    try {
      await refresh();
    } catch (e) {
      sources.error('vms', L('libvirt not responding', 'libvirt antwortet nicht'), errMsg(e));
      throw e;
    }
  });
}
