// Design › Background (spec §8.7): solid (the Background role), gradient (two colours, angle dial with the
// presets ↓ ↘ →, fixed while scrolling) or image (drop zone / "Choose image", fit, 3 × 3 anchor, dim scrim,
// baked blur, fixed, remove) with the size readout and the legibility warning. External addresses cannot be
// entered: the only way in is a local file, processed in the browser and stored as a same-origin asset.
import { useEffect, useRef, useState, type DragEvent } from 'react';
import { ArrowDown, ArrowDownRight, ArrowRight, ImagePlus, RefreshCw, Trash2 } from 'lucide-react';
import { Button, ColorField, IconButton, Slider, Stepper } from '@/components/ui';
import { t } from '@/i18n';
import { useEditor } from '../../store';
import { dashboardsClient, errorMessage } from '../../../client';
import { assetUrl } from '../../../render/style';
import { getPreset } from '../../../model/presets';
import { setRole } from '../../../model/theme';
import { contrast, formatHex, mix, parseColor, type RGBA } from '../../../model/color';
import type { Background, Design } from '../../../model/types';
import { AnchorGrid, AngleDial, Note, SegField, SwitchField, segFits, type AnchorCell } from '../controls';
import { Row, Section } from '../parts';
import { concreteColor, formatKiB, rolesOf, themeSwatches, useRecentColors } from '../shared';
import { DATA_URL_LIMIT, ImageError, decodeImageFile, processImage, statsOfUrl, type DecodedImage, type ImageStats } from './image';

type ImageBg = Extract<Background, { kind: 'image' }>;
type GradientBg = Extract<Background, { kind: 'gradient' }>;
type Kind = Background['kind'];

// The original of the image chosen in this editing session stays in memory so the blur can be re-processed
// (§8.7). Every asset produced from it is remembered; another image replaces it.
let original: { image: DecodedImage; hashes: Set<string> } | null = null;
const sizes = new Map<string, number>();
const statsByHash = new Map<string, ImageStats | null>();

function rememberOriginal(img: DecodedImage, hash: string) {
  if (original && original.image !== img) original.image.close();
  if (!original || original.image !== img) original = { image: img, hashes: new Set() };
  original.hashes.add(hash);
}

const POSITIONS: AnchorCell<ImageBg['position']>[][] = [
  [
    { value: 'top-left', name: 'Top left' },
    { value: 'top', name: 'Top' },
    { value: 'top-right', name: 'Top right' },
  ],
  [
    { value: 'left', name: 'Left' },
    { value: 'center', name: 'Centre' },
    { value: 'right', name: 'Right' },
  ],
  [
    { value: 'bottom-left', name: 'Bottom left' },
    { value: 'bottom', name: 'Bottom' },
    { value: 'bottom-right', name: 'Bottom right' },
  ],
];

function imageErrorText(e: unknown): string {
  if (e instanceof ImageError) {
    switch (e.code) {
      case 'type':
        return t('Use a PNG, JPEG or WebP image. SVG and other files are not accepted.');
      case 'decode':
        return t('The image could not be read.');
      case 'input-too-large':
        return t('The file is too large to process.');
      case 'canvas':
        return t('The browser could not process the image.');
      case 'too-large':
        return t('Image is too large after compression ({size}). Use a smaller or simpler image.', { size: e.size ? formatKiB(e.size) : '–' });
    }
  }
  return errorMessage(e);
}

const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

export function BackgroundTab({ design, memoryKey }: { design: Design; memoryKey: string }) {
  const dashboardId = useEditor((s) => s.id);
  const [recent, pushRecent] = useRecentColors(dashboardId);
  const bg = design.background;
  const [pendingImage, setPendingImage] = useState(false);
  const kind: Kind = pendingImage && bg.kind !== 'image' ? 'image' : bg.kind;
  const st = useEditor.getState;
  const write = (background: Background, name: string, coalesce?: string) => st().updateDesign({ background }, { name, coalesceKey: coalesce ? `bg:${coalesce}` : undefined });

  const setKind = (k: Kind) => {
    setPendingImage(false);
    if (k === bg.kind) return;
    if (k === 'solid') write({ kind: 'solid' }, t('Use a solid background'));
    else if (k === 'gradient') {
      const p = getPreset(design.preset)?.background;
      // the preset's own gradient, else the Background colour fading towards a hint of Primary
      const a = parseColor(design.roles.background);
      const b = parseColor(design.roles.primary);
      const to = a && b ? formatHex({ ...mix(a, b, 0.18), a: 1 }) : design.roles.panel;
      const g: GradientBg = p && p.kind === 'gradient' ? { ...p } : { kind: 'gradient', from: design.roles.background, to, angle: 165 };
      write(g, t('Use a gradient background'));
    } else setPendingImage(true);
  };

  return (
    <>
      <Section memoryKey={memoryKey} title={t('Background')}>
        <Row label={t('Type')} stacked={!segFits([t('Solid colour'), t('Gradient'), t('Image')])}>
          {(lid) => (
            <SegField
              labelledBy={lid}
              value={kind}
              options={[
                { value: 'solid', label: t('Solid colour') },
                { value: 'gradient', label: t('Gradient') },
                { value: 'image', label: t('Image') },
              ]}
              onChange={setKind}
            />
          )}
        </Row>
        {kind === 'solid' && (
          <Row label={t('Colour')} help={t('The Background colour role of the theme.')}>
            {() => (
              <ColorField
                label={t('Background colour')}
                className="w-full"
                value={design.roles.background}
                allowReset={false}
                swatches={[]}
                recent={recent}
                onRecent={pushRecent}
                onChange={(c) => {
                  const p = c ? parseColor(c) : null;
                  if (!p) return;
                  const d = st().doc?.design ?? design;
                  const next = setRole(d, 'background', formatHex({ ...p, a: 1 }));
                  st().updateDesign({ roles: next.roles, pins: next.pins }, { coalesceKey: 'role:background', name: t('Change colour ‘{role}’', { role: t('Background') }) });
                }}
              />
            )}
          </Row>
        )}
      </Section>
      {kind === 'gradient' && bg.kind === 'gradient' && <GradientControls bg={bg} design={design} memoryKey={memoryKey} recent={recent} onRecent={pushRecent} write={write} />}
      {kind === 'image' && <ImageControls bg={bg.kind === 'image' ? bg : null} design={design} memoryKey={memoryKey} write={write} onDone={() => setPendingImage(false)} />}
    </>
  );
}

// ---------------------------------------------------------------------------------------------------------------

function GradientControls({ bg, design, memoryKey, recent, onRecent, write }: { bg: GradientBg; design: Design; memoryKey: string; recent: string[]; onRecent: (c: string) => void; write: (b: Background, name: string, coalesce?: string) => void }) {
  const set = (patch: Partial<GradientBg>, coalesce: string) => write({ ...bg, ...patch }, t('Change gradient'), coalesce);
  const from = concreteColor(bg.from, design) ?? design.roles.background;
  const to = concreteColor(bg.to, design) ?? design.roles.panel;
  const presets: { angle: number; name: string; icon: React.ReactNode }[] = [
    { angle: 180, name: t('Top to bottom'), icon: <ArrowDown /> },
    { angle: 135, name: t('Diagonal'), icon: <ArrowDownRight /> },
    { angle: 90, name: t('Left to right'), icon: <ArrowRight /> },
  ];
  const swatches = themeSwatches(design, rolesOf('role:background', 'role:panel', bg.from, bg.to));
  return (
    <Section memoryKey={memoryKey} title={t('Gradient')}>
      <Row label={t('From')}>
        {() => <ColorField label={t('Gradient start')} className="w-full" value={bg.from} allowReset={false} swatches={swatches} recent={recent} onRecent={onRecent} onChange={(c) => c && set({ from: c }, 'from')} />}
      </Row>
      <Row label={t('To')}>
        {() => <ColorField label={t('Gradient end')} className="w-full" value={bg.to} allowReset={false} swatches={swatches} recent={recent} onRecent={onRecent} onChange={(c) => c && set({ to: c }, 'to')} />}
      </Row>
      <Row label={t('Angle')}>
        {() => (
          <div className="flex items-center gap-2">
            <AngleDial label={t('Gradient angle')} value={bg.angle} preview={`linear-gradient(${bg.angle}deg, ${from}, ${to})`} onChange={(v) => set({ angle: v }, 'angle')} />
            <div className="flex flex-col items-end gap-1">
              <Stepper label={t('Gradient angle')} value={bg.angle} min={0} max={360} unit="°" width="4.75rem" onChange={(v) => set({ angle: v % 360 }, 'angle')} />
              <div className="flex gap-0.5" role="group" aria-label={t('Angle presets')}>
                {presets.map((p) => (
                  <IconButton key={p.angle} label={p.name} active={bg.angle === p.angle} onClick={() => set({ angle: p.angle }, 'angle')}>
                    {p.icon}
                  </IconButton>
                ))}
              </div>
            </div>
          </div>
        )}
      </Row>
      <Row label={t('Fixed')} help={t('The background stays in place while the dashboard scrolls.')}>
        {(lid) => <SwitchField labelledBy={lid} checked={!!bg.fixed} onChange={(v) => set({ fixed: v ? true : undefined }, 'fixed')} />}
      </Row>
    </Section>
  );
}

// ---------------------------------------------------------------------------------------------------------------

function ImageControls({ bg, design, memoryKey, write, onDone }: { bg: ImageBg | null; design: Design; memoryKey: string; write: (b: Background, name: string, coalesce?: string) => void; onDone: () => void }) {
  const [busy, setBusy] = useState<null | 'processing' | 'uploading'>(null);
  const [error, setError] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const [blurDraft, setBlurDraft] = useState<number | null>(null);
  const [stats, setStats] = useState<ImageStats | null>(bg ? (statsByHash.get(bg.asset) ?? null) : null);
  const input = useRef<HTMLInputElement>(null);
  const url = bg ? assetUrl(bg.asset) : null;
  const canReblur = !!bg && !!original && original.hashes.has(bg.asset);

  // luminance extremes of a stored image (computed once per asset)
  useEffect(() => {
    if (!bg || !url) return;
    if (statsByHash.has(bg.asset)) {
      setStats(statsByHash.get(bg.asset) ?? null);
      return;
    }
    let live = true;
    void statsOfUrl(url).then((s) => {
      statsByHash.set(bg.asset, s);
      if (live) setStats(s);
    });
    return () => {
      live = false;
    };
  }, [bg, url]);

  const store = async (img: DecodedImage, blur: number, name: string, coalesce?: string) => {
    setError(null);
    setBusy('processing');
    await nextFrame();
    let processed;
    try {
      processed = processImage(img, blur);
    } catch (e) {
      setBusy(null);
      setError(imageErrorText(e));
      return;
    }
    setBusy('uploading');
    try {
      const r = await dashboardsClient.uploadAsset({ dataUrl: processed.dataUrl });
      rememberOriginal(img, r.hash);
      sizes.set(r.hash, processed.size);
      statsByHash.set(r.hash, processed.stats);
      const cur = useEditor.getState().doc?.design.background;
      const prev = cur && cur.kind === 'image' ? cur : null;
      write(
        { kind: 'image', asset: r.hash, width: processed.width, height: processed.height, fit: prev?.fit ?? 'cover', position: prev?.position ?? 'center', dim: prev?.dim ?? 55, blur, ...(prev?.fixed ? { fixed: true } : {}) },
        name,
        coalesce,
      );
      onDone();
    } catch (e) {
      setError(imageErrorText(e));
    } finally {
      setBusy(null);
    }
  };

  const choose = async (file: File | undefined | null) => {
    if (!file || busy) return;
    setError(null);
    let img: DecodedImage;
    try {
      img = await decodeImageFile(file);
    } catch (e) {
      setError(imageErrorText(e));
      return;
    }
    await store(img, bg?.blur ?? 0, bg ? t('Replace background image') : t('Set background image'));
  };

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setOver(false);
    void choose(e.dataTransfer.files?.[0]);
  };

  const set = (patch: Partial<ImageBg>, coalesce: string, name = t('Change background image')) => bg && write({ ...bg, ...patch }, name, coalesce);
  const size = bg ? sizes.get(bg.asset) : undefined;
  const dim = bg?.dim ?? 55;

  // legibility: Text on the dimmed image, worst of the dark and the light end (§8.7)
  const legibility = (() => {
    if (!bg || !stats) return null;
    const text = parseColor(design.roles.text);
    const base = parseColor(design.roles.background);
    if (!text || !base) return null;
    const on = (c: { r: number; g: number; b: number }) => contrast(text, mix({ ...c, a: 1 } as RGBA, base, dim / 100));
    return Math.round(Math.min(on(stats.dark), on(stats.light)) * 10) / 10;
  })();

  const statusLine = busy === 'processing' ? t('Processing the image …') : busy === 'uploading' ? t('Storing the image …') : null;

  return (
    <>
      <Section memoryKey={memoryKey} title={t('Image')}>
        <div
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes('Files')) {
              e.preventDefault();
              setOver(true);
            }
          }}
          onDragLeave={() => setOver(false)}
          onDrop={onDrop}
          className={`relative flex flex-col overflow-hidden rounded-[var(--cc-radius-md)] border border-dashed transition-colors dur-1 ${over ? 'border-accent bg-accent-bg' : 'border-line-2 bg-bg-2'}`}
        >
          {bg && url ? (
            <div className="relative h-28 w-full" aria-hidden>
              <div className="absolute inset-0" style={{ backgroundImage: `url("${url}")`, backgroundSize: bg.fit === 'tile' ? 'auto' : bg.fit, backgroundRepeat: bg.fit === 'tile' ? 'repeat' : 'no-repeat', backgroundPosition: bg.position.replace('-', ' '), backgroundColor: design.roles.background }} />
              <div className="absolute inset-0" style={{ background: design.roles.background, opacity: dim / 100 }} />
              <span className="absolute bottom-2 left-3 text-lg font-semibold" style={{ color: design.roles.text }}>
                Aa
              </span>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-1.5 px-4 py-5 text-center">
              <ImagePlus className="size-6 text-fg-3" aria-hidden />
              <span className="text-xs text-fg-1">{t('Drop an image here')}</span>
              <span className="text-2xs text-fg-3">{t('PNG, JPEG or WebP · stored up to 128 KiB')}</span>
            </div>
          )}
          <div className="flex items-center gap-1.5 border-t border-line-1 bg-surface-1 px-2 py-1.5">
            <Button size="sm" icon={bg ? <RefreshCw className="size-3.5" /> : <ImagePlus className="size-3.5" />} disabled={!!busy} onClick={() => input.current?.click()}>
              {bg ? t('Replace image') : t('Choose image')}
            </Button>
            <span className="num min-w-0 flex-1 truncate text-right text-2xs text-fg-3" aria-live="polite">
              {statusLine ?? (bg ? (size ? t('{size} of {limit}', { size: formatKiB(size), limit: formatKiB(DATA_URL_LIMIT) }) : `${bg.width} × ${bg.height}`) : '')}
            </span>
            {bg && (
              <IconButton label={t('Remove image')} tone="danger" disabled={!!busy} onClick={() => write({ kind: 'solid' }, t('Remove background image'))}>
                <Trash2 />
              </IconButton>
            )}
          </div>
          <input
            ref={input}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="sr-only"
            tabIndex={-1}
            aria-hidden
            onChange={(e) => {
              void choose(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </div>
        {error && (
          <div role="alert" className="text-2xs text-crit-fg">
            {error}
          </div>
        )}
        {!bg && !error && <p className="text-2xs text-fg-3">{t('The image is scaled to at most 1920 px and compressed in the browser. Addresses of external images cannot be used.')}</p>}
      </Section>
      {bg && (
        <Section memoryKey={memoryKey} title={t('Placement')}>
          <Row label={t('Fit')}>
            {(lid) => (
              <SegField
                labelledBy={lid}
                value={bg.fit}
                options={[
                  { value: 'cover', label: t('Cover') },
                  { value: 'contain', label: t('Contain') },
                  { value: 'tile', label: t('Tile') },
                ]}
                onChange={(v) => set({ fit: v }, 'fit')}
              />
            )}
          </Row>
          <Row label={t('Position')}>
            {() => <AnchorGrid label={t('Image position')} value={bg.position} cells={POSITIONS.map((r) => r.map((c) => ({ ...c, name: t(c.name) })))} disabled={bg.fit === 'tile'} onChange={(v) => set({ position: v }, 'position')} />}
          </Row>
          <Row label={t('Dim')} help={t('A scrim in the Background colour keeps text legible.')}>
            {(lid) => <Slider labelledBy={lid} label={t('Dim')} className="w-full" min={0} max={90} step={5} unit="%" ticks={[55]} value={dim} onChange={(v) => set({ dim: v }, 'dim')} />}
          </Row>
          <Row label={t('Blur')} help={canReblur ? t('Baked into the image; no filter runs on the wall display.') : undefined}>
            {(lid) =>
              canReblur && original ? (
                <Slider
                  labelledBy={lid}
                  label={t('Blur')}
                  className="w-full"
                  min={0}
                  max={24}
                  step={1}
                  unit="px"
                  disabled={!!busy}
                  value={blurDraft ?? bg.blur}
                  onChange={(v) => setBlurDraft(v)}
                  onCommit={(v) => {
                    setBlurDraft(null);
                    if (v !== bg.blur && original) void store(original.image, v, t('Change background blur'), 'blur');
                  }}
                />
              ) : (
                <span className="text-right text-2xs text-fg-3">{t('Blur {n} px · choose the image again to change', { n: bg.blur })}</span>
              )
            }
          </Row>
          <Row label={t('Fixed')} help={t('The image stays in place while the dashboard scrolls.')}>
            {(lid) => <SwitchField labelledBy={lid} checked={!!bg.fixed} onChange={(v) => set({ fixed: v ? true : undefined }, 'fixed')} />}
          </Row>
          {legibility !== null && legibility < 4.5 && (
            <Note tone="warn">
              {t('Text on this image reaches only {ratio} : 1. Raise the dim value.', { ratio: legibility.toFixed(1) })}
            </Note>
          )}
        </Section>
      )}
    </>
  );
}

