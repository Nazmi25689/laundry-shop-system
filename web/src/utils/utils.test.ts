import { describe, expect, it } from 'vitest';
import { formatFenToYuan, parseYuanToFen } from './money';
import { buildWatermarkLines, buildWatermarkSnapshotText } from './watermark';

describe('Frontend money & watermark utilities', () => {
  it('converts yuan strings to exact integer fen without float error', () => {
    expect(parseYuanToFen('39.90')).toBe(3990);
    expect(parseYuanToFen('39.9')).toBe(3990);
    expect(parseYuanToFen('19.99')).toBe(1999);
    expect(parseYuanToFen('0')).toBe(0);
    expect(parseYuanToFen('-10')).toBeNull();
    expect(parseYuanToFen('12.345')).toBeNull();
    expect(parseYuanToFen('abc')).toBeNull();
    expect(formatFenToYuan(3990)).toBe('39.90');
    expect(formatFenToYuan(5)).toBe('0.05');
  });

  it('builds bottom-left watermark lines with time, customer name, phone, and garment detail', () => {
    const meta = {
      takenAtIso: '2026-12-29T07:30:00.000Z', // 15:30 Asia/Shanghai
      customerName: '王阿姨（演示）',
      phone: '13800138001',
      garmentDetail: '黑色外套，左袖油点，腰带顾客已带走',
    };
    const lines = buildWatermarkLines(meta);
    expect(lines).toHaveLength(3);
    expect(lines[0]).toBe('时间：2026-12-29 15:30');
    expect(lines[1]).toContain('取衣人：王阿姨（演示）');
    expect(lines[1]).toContain('联系方式：13800138001');
    expect(lines[2]).toContain('衣物详情：黑色外套，左袖油点，腰带顾客已带走');

    const snapshot = buildWatermarkSnapshotText(meta);
    expect(snapshot).toBe('2026-12-29 15:30 | 王阿姨（演示） | 13800138001 | 黑色外套，左袖油点，腰带顾客已带走');
  });
});
