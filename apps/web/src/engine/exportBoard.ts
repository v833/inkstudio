/**
 * Exports the current SVG whiteboard (AI strokes + user annotations) as a crisp 1600x900 PNG.
 */
export async function exportWhiteboardPng(svgEl: SVGSVGElement | null, filename = 'inkstudio-board.png'): Promise<void> {
  if (!svgEl) return;

  const clone = svgEl.cloneNode(true) as SVGSVGElement;
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('width', '1600');
  clone.setAttribute('height', '900');

  // Remove transient cursor / thinking indicators
  clone.querySelectorAll('[data-capture-skip]').forEach((node) => node.remove());

  // Resolve CSS custom properties into inline values so standalone SVG renders accurately
  const computed = getComputedStyle(document.documentElement);
  const vars = [
    '--wb-ink-black',
    '--wb-ink-blue',
    '--wb-ink-red',
    '--wb-ink-green',
    '--wb-ink-orange',
  ];
  let serialized = new XMLSerializer().serializeToString(clone);
  for (const v of vars) {
    const val = computed.getPropertyValue(v).trim() || '#2a2724';
    serialized = serialized.replaceAll(`var(${v})`, val);
  }

  const blob = new Blob([serialized], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = url;
    });

    const canvas = document.createElement('canvas');
    canvas.width = 1600;
    canvas.height = 900;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Warm paper whiteboard backdrop
    const grad = ctx.createLinearGradient(0, 0, 1600, 900);
    grad.addColorStop(0, '#fdfdfb');
    grad.addColorStop(0.6, '#f6f5f1');
    grad.addColorStop(1, '#efeee9');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 1600, 900);
    ctx.drawImage(img, 0, 0, 1600, 900);

    const pngUrl = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = pngUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  } finally {
    URL.revokeObjectURL(url);
  }
}
