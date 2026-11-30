// Share the final scorecard image or a Shot Replay GIF: native share sheet when supported,
// plus a live preview overlay with Download, Copy Caption, and Close.

export async function shareImage(canvas: HTMLCanvasElement, text: string): Promise<void> {
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'));
  if (blob) {
    try {
      const file = new File([blob], 'hv-golf-scorecard.png', { type: 'image/png' });
      const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
      if (nav.canShare?.({ files: [file] }) && navigator.share) {
        await navigator.share({ files: [file], text, title: 'HV Championship Golf' });
        return;
      }
    } catch (e) {
      if ((e as DOMException)?.name === 'AbortError') return; // user closed the share sheet
    }
  }
  showOverlay(canvas.toDataURL('image/png'), text, 'hv-golf-scorecard.png', null);
}

/** Shows the encoded Shot Replay GIF looping live, with Share (on supported devices) and Download GIF. */
export function shareReplayGif(blob: Blob, text: string, filename = 'hv-golf-replay.gif'): void {
  const url = URL.createObjectURL(blob);
  const file = new File([blob], filename, { type: 'image/gif' });
  showOverlay(url, text, filename, file, () => URL.revokeObjectURL(url), true);
}

function showOverlay(
  src: string,
  text: string,
  filename: string,
  shareFile: File | null,
  onClose?: () => void,
  isReplay = false,
): void {
  document.getElementById('share-overlay')?.remove();
  const wrap = document.createElement('div');
  wrap.id = 'share-overlay';
  wrap.style.cssText = [
    'position:fixed', 'inset:0', 'z-index:20', 'background:rgba(11,16,32,.94)', 'display:flex', 'flex-direction:column',
    'align-items:center', 'justify-content:center', 'gap:10px', 'padding:12px', 'box-sizing:border-box',
    'font:bold 14px/1.3 ui-monospace,Menlo,Consolas,monospace', 'color:#fff1e8', 'text-align:center', 'touch-action:auto',
  ].join(';');

  if (isReplay) {
    const title = document.createElement('div');
    title.textContent = 'SHOT REPLAY';
    title.style.cssText = 'color:#ffec27;font-size:18px;letter-spacing:2px';
    wrap.appendChild(title);
  }

  const img = document.createElement('img');
  img.src = src;
  img.alt = isReplay ? 'Shot Replay GIF' : 'Scorecard';
  img.style.cssText = 'max-width:min(92vw,960px);max-height:60vh;image-rendering:pixelated;border:2px solid #29adff;-webkit-touch-callout:default;user-select:auto';

  const cap = document.createElement('div');
  cap.textContent = text;
  cap.style.cssText = 'color:#9cf27a;max-width:90vw';

  const hint = document.createElement('div');
  hint.textContent = isReplay
    ? 'Tap Download or Share to send this GIF to friends.'
    : 'Long-press (phone) or right-click (computer) the scorecard to save it, then post it.';
  hint.style.cssText = 'color:#c2c3c7;font-size:12px';

  const row = document.createElement('div');
  row.style.cssText = 'display:flex;gap:10px;flex-wrap:wrap;justify-content:center';
  const btn = (label: string, bg: string, fn: () => void) => {
    const b = document.createElement('button');
    b.textContent = label;
    b.style.cssText = `font:inherit;color:#fff1e8;background:${bg};border:2px solid #0b1020;padding:10px 16px;min-height:44px;cursor:pointer`;
    b.addEventListener('click', fn);
    row.appendChild(b);
    return b;
  };

  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (shareFile && nav.canShare?.({ files: [shareFile] }) && navigator.share) {
    btn('Share GIF', '#008751', () => {
      void navigator.share({ files: [shareFile], text, title: 'HV Championship Golf Replay' }).catch(() => { /* cancelled */ });
    });
  }

  btn(isReplay ? 'Download GIF' : 'Download PNG', '#008751', () => {
    const a = document.createElement('a');
    a.href = src;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  });

  const copy = btn('Copy Caption', '#1d2b53', () => {
    navigator.clipboard?.writeText(text).then(() => { copy.textContent = 'Copied!'; }, () => { copy.textContent = 'Copy failed'; });
  });

  const close = () => {
    wrap.remove();
    onClose?.();
  };
  btn('Close', '#be1e2d', close);

  wrap.append(img, cap, hint, row);
  for (const ev of ['pointerdown', 'pointerup', 'pointermove']) wrap.addEventListener(ev, (e) => e.stopPropagation());
  wrap.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') close();
  });
  document.body.appendChild(wrap);
}
