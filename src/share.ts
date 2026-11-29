// Share the final scorecard image: native share sheet when the browser supports sharing files,
// otherwise an on-screen image the player can long-press / right-click to save, plus copyable text.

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
  showOverlay(canvas.toDataURL('image/png'), text);
}

function showOverlay(src: string, text: string): void {
  document.getElementById('share-overlay')?.remove();
  const wrap = document.createElement('div');
  wrap.id = 'share-overlay';
  wrap.style.cssText = [
    'position:fixed', 'inset:0', 'z-index:20', 'background:rgba(11,16,32,.92)', 'display:flex', 'flex-direction:column',
    'align-items:center', 'justify-content:center', 'gap:10px', 'padding:12px', 'box-sizing:border-box',
    'font:bold 14px/1.3 ui-monospace,Menlo,Consolas,monospace', 'color:#fff1e8', 'text-align:center', 'touch-action:auto',
  ].join(';');
  const img = document.createElement('img');
  img.src = src;
  img.alt = 'Scorecard';
  img.style.cssText = 'max-width:min(92vw,960px);max-height:62vh;image-rendering:pixelated;border:2px solid #1d2b53;-webkit-touch-callout:default;user-select:auto';
  const hint = document.createElement('div');
  hint.textContent = 'Long-press (phone) or right-click (computer) the scorecard to save it, then post it.';
  const cap = document.createElement('div');
  cap.textContent = text;
  cap.style.cssText = 'color:#9cf27a;max-width:90vw';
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
  const copy = btn('Copy caption', '#1d2b53', () => {
    navigator.clipboard?.writeText(text).then(() => { copy.textContent = 'Copied!'; }, () => { copy.textContent = 'Copy failed'; });
  });
  btn('Close', '#be1e2d', () => wrap.remove());
  wrap.append(img, hint, cap, row);
  for (const ev of ['pointerdown', 'pointerup', 'pointermove', 'keydown']) wrap.addEventListener(ev, (e) => e.stopPropagation());
  document.body.appendChild(wrap);
}
