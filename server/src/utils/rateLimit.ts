import { Errors } from '../errors.js';

interface Bucket {
  timestamps: number[];
  cooldownUntil: number;
}

export class RateLimiter {
  private readonly buckets = new Map<string, Bucket>();

  constructor(
    private readonly maxAttempts: number,
    private readonly windowMs: number,
    private readonly cooldownMs: number,
  ) {}

  public check(key: string, nowMs = Date.now()): void {
    const bucket = this.buckets.get(key);
    if (!bucket) return;
    if (bucket.cooldownUntil > nowMs) {
      throw Errors.rateLimited();
    }
    bucket.timestamps = bucket.timestamps.filter((t) => nowMs - t < this.windowMs);
    if (bucket.timestamps.length >= this.maxAttempts) {
      bucket.cooldownUntil = nowMs + this.cooldownMs;
      throw Errors.rateLimited();
    }
  }

  public recordFailure(key: string, nowMs = Date.now()): void {
    let bucket = this.buckets.get(key);
    if (!bucket) {
      bucket = { timestamps: [], cooldownUntil: 0 };
      this.buckets.set(key, bucket);
    }
    bucket.timestamps = bucket.timestamps.filter((t) => nowMs - t < this.windowMs);
    bucket.timestamps.push(nowMs);
    if (bucket.timestamps.length >= this.maxAttempts) {
      bucket.cooldownUntil = nowMs + this.cooldownMs;
    }
  }

  public reset(key: string): void {
    this.buckets.delete(key);
  }
}
