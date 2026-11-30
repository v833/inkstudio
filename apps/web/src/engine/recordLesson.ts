/**
 * Records live whiteboard SVG animations + burned-in subtitle bar + live TTS voiceover track
 * into a downloadable WebM micro-lesson video (1280x720).
 */
export interface LessonRecorder {
  stop: () => Promise<void>;
}

export interface RecordLessonOptions {
  getSvg: () => SVGSVGElement | null;
  getCaption?: () => string;
  audioStream?: MediaStream | null;
  filename?: string;
}

export function startWhiteboardRecording(options: RecordLessonOptions): LessonRecorder {
  const { getSvg, getCaption, audioStream, filename = 'inkstudio-lesson.webm' } = options;

  const canvas = document.createElement('canvas');
  canvas.width = 1280;
  canvas.height = 720;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');

  const videoStream = canvas.captureStream(24);
  const tracks: MediaStreamTrack[] = [...videoStream.getVideoTracks()];
  if (audioStream) {
    for (const t of audioStream.getAudioTracks()) {
      tracks.push(t);
    }
  }
  const combinedStream = new MediaStream(tracks);

  const mime =
    audioStream && MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus')
      ? 'video/webm;codecs=vp9,opus'
      : MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
        ? 'video/webm;codecs=vp9'
        : 'video/webm';

  const recorder = new MediaRecorder(combinedStream, {
    mimeType: mime,
    videoBitsPerSecond: 2_800_000,
    audioBitsPerSecond: 128_000,
  });

  const chunks: Blob[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data.size > 0) chunks.push(ev.data);
  };

  let active = true;
  let busy = false;
  const computed = getComputedStyle(document.documentElement);
  const cssVars = ['--wb-ink-black', '--wb-ink-blue', '--wb-ink-red', '--wb-ink-green', '--wb-ink-orange'].map((k) => [
    `var(${k})`,
    computed.getPropertyValue(k).trim() || '#1e2022',
  ]);

  const drawSubtitleOverlay = () => {
    const caption = getCaption?.()?.trim();
    if (!caption) return;
    ctx.save();
    ctx.font = '500 22px "PingFang SC", "Microsoft YaHei", sans-serif';
    const text = caption.length > 36 ? `${caption.slice(0, 36)}…` : caption;
    const metrics = ctx.measureText(text);
    const padX = 22;
    const boxW = Math.min(1140, metrics.width + padX * 2);
    const boxH = 44;
    const bx = (1280 - boxW) / 2;
    const by = 720 - boxH - 18;

    ctx.fillStyle = 'rgba(30, 32, 34, 0.78)';
    ctx.beginPath();
    ctx.roundRect(bx, by, boxW, boxH, 22);
    ctx.fill();

    ctx.fillStyle = '#fbfaf6';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 640, by + boxH / 2 + 1);
    ctx.restore();
  };

  const drawFrame = () => {
    if (!active || busy) return;
    const svgEl = getSvg();
    if (!svgEl) return;
    busy = true;

    const clone = svgEl.cloneNode(true) as SVGSVGElement;
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    clone.setAttribute('width', '1280');
    clone.setAttribute('height', '720');
    let xml = new XMLSerializer().serializeToString(clone);
    for (const [token, val] of cssVars) {
      xml = xml.replaceAll(token, val);
    }

    const blob = new Blob([xml], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      ctx.fillStyle = '#faf8f2';
      ctx.fillRect(0, 0, 1280, 720);
      ctx.drawImage(img, 0, 0, 1280, 720);
      drawSubtitleOverlay();
      URL.revokeObjectURL(url);
      busy = false;
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      busy = false;
    };
    img.src = url;
  };

  recorder.start(250);
  drawFrame();
  const timer = window.setInterval(drawFrame, 55);

  return {
    stop: () =>
      new Promise<void>((resolve) => {
        active = false;
        window.clearInterval(timer);
        recorder.onstop = () => {
          const out = new Blob(chunks, { type: mime });
          const url = URL.createObjectURL(out);
          const a = document.createElement('a');
          a.href = url;
          a.download = filename;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          URL.revokeObjectURL(url);
          videoStream.getTracks().forEach((t) => t.stop());
          resolve();
        };
        if (recorder.state !== 'inactive') {
          recorder.stop();
        } else {
          resolve();
        }
      }),
  };
}
