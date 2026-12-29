import { formatShanghaiDateTime } from './money';

export interface WatermarkMeta {
  takenAtIso: string;
  customerName: string;
  phone: string;
  garmentDetail: string;
}

export interface WatermarkResult {
  watermarkedDataUrl: string;
  watermarkText: string;
  takenAtIso: string;
}

export function buildWatermarkLines(meta: WatermarkMeta): string[] {
  const timeStr = formatShanghaiDateTime(meta.takenAtIso);
  const name = meta.customerName.trim() || '未填姓名';
  const phone = meta.phone.trim() || '未填联系方式';
  const detail = meta.garmentDetail.trim() || '未填衣物详情';
  return [
    `时间：${timeStr}`,
    `取衣人：${name}  联系方式：${phone}`,
    `衣物详情：${detail}`,
  ];
}

export function buildWatermarkSnapshotText(meta: WatermarkMeta): string {
  const timeStr = formatShanghaiDateTime(meta.takenAtIso);
  const name = meta.customerName.trim() || '未填姓名';
  const phone = meta.phone.trim() || '未填联系方式';
  const detail = meta.garmentDetail.trim() || '未填衣物详情';
  return `${timeStr} | ${name} | ${phone} | ${detail}`;
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const lines: string[] = [];
  let current = '';
  for (const ch of text) {
    const test = current + ch;
    if (ctx.measureText(test).width > maxWidth && current.length > 0) {
      lines.push(current);
      current = ch;
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);
  return lines;
}

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('读取图片失败'));
    reader.readAsDataURL(file);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('图片解码失败'));
    img.src = src;
  });
}

/**
 * Draw a crisp high-contrast bottom-left watermark onto the raw photo using HTML5 Canvas.
 * Always keeps rawImageDataUrl untouched so editing garmentDetail / name / phone can regenerate losslessly!
 */
export async function renderBottomLeftWatermark(
  rawImageDataUrl: string,
  meta: WatermarkMeta,
): Promise<WatermarkResult> {
  const img = await loadImage(rawImageDataUrl);

  // Downscale oversized mobile camera shots to max 1440px edge for fast upload & sharp text
  const MAX_EDGE = 1440;
  let width = img.naturalWidth || img.width;
  let height = img.naturalHeight || img.height;
  if (width > MAX_EDGE || height > MAX_EDGE) {
    const scale = MAX_EDGE / Math.max(width, height);
    width = Math.round(width * scale);
    height = Math.round(height * scale);
  }
  // Ensure minimum canvas size so watermark is always legible even on tiny test images
  width = Math.max(width, 480);
  height = Math.max(height, 360);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('浏览器不支持 Canvas 水印生成');
  }

  // Draw base image (cover/contain clean fill)
  ctx.fillStyle = '#0F172A';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  // Compute responsive typography for bottom-left watermark card
  const fontSize = Math.max(16, Math.min(30, Math.round(width * 0.028)));
  const lineHeight = Math.round(fontSize * 1.48);
  const padX = Math.round(fontSize * 0.9);
  const padY = Math.round(fontSize * 0.7);
  const margin = Math.round(Math.max(14, width * 0.025));
  const maxBoxWidth = Math.round(width * 0.88);
  const maxTextWidth = maxBoxWidth - padX * 2;

  ctx.font = `600 ${fontSize}px "PingFang SC", "Microsoft YaHei UI", sans-serif`;
  ctx.textBaseline = 'top';

  const rawLines = buildWatermarkLines(meta);
  const wrappedLines: string[] = [];
  for (const line of rawLines) {
    wrappedLines.push(...wrapTextLines(ctx, line, maxTextWidth));
  }

  let widest = 0;
  for (const line of wrappedLines) {
    widest = Math.max(widest, ctx.measureText(line).width);
  }

  const boxWidth = Math.min(maxBoxWidth, Math.ceil(widest) + padX * 2);
  const boxHeight = wrappedLines.length * lineHeight + padY * 2;
  const boxX = margin;
  const boxY = height - margin - boxHeight;

  // Draw bottom-left translucent dark card with cobalt left accent bar
  ctx.save();
  ctx.fillStyle = 'rgba(12, 22, 38, 0.76)';
  const r = Math.round(fontSize * 0.45);
  ctx.beginPath();
  ctx.moveTo(boxX + r, boxY);
  ctx.lineTo(boxX + boxWidth - r, boxY);
  ctx.quadraticCurveTo(boxX + boxWidth, boxY, boxX + boxWidth, boxY + r);
  ctx.lineTo(boxX + boxWidth, boxY + boxHeight - r);
  ctx.quadraticCurveTo(boxX + boxWidth, boxY + boxHeight, boxX + boxWidth - r, boxY + boxHeight);
  ctx.lineTo(boxX + r, boxY + boxHeight);
  ctx.quadraticCurveTo(boxX, boxY + boxHeight, boxX, boxY + boxHeight - r);
  ctx.lineTo(boxX, boxY + r);
  ctx.quadraticCurveTo(boxX, boxY, boxX + r, boxY);
  ctx.closePath();
  ctx.fill();

  // Left vertical blue indicator strip
  ctx.fillStyle = '#3B82F6';
  ctx.fillRect(boxX, boxY + r, Math.max(4, Math.round(fontSize * 0.22)), boxHeight - r * 2);

  // Draw crisp white text with subtle drop shadow
  ctx.fillStyle = '#FFFFFF';
  ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
  ctx.shadowBlur = 3;
  ctx.shadowOffsetY = 1;

  wrappedLines.forEach((line, idx) => {
    ctx.fillText(line, boxX + padX, boxY + padY + idx * lineHeight);
  });
  ctx.restore();

  return {
    watermarkedDataUrl: canvas.toDataURL('image/jpeg', 0.86),
    watermarkText: buildWatermarkSnapshotText(meta),
    takenAtIso: meta.takenAtIso,
  };
}

export function downloadDataUrl(dataUrl: string, filename: string): void {
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}
