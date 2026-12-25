import 'server-only';
import { NextResponse } from 'next/server';
import type { ApiErrorCode } from '@/lib/contracts/api';

const buckets = new Map<string, { count: number; windowResetMs: number }>();

export function getRequestId(): string {
  return `req_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function apiSuccess<T>(data: T, requestId: string, status = 200) {
  return NextResponse.json({ ok: true, data, requestId }, { status });
}

export function apiFailure(
  code: ApiErrorCode,
  message: string,
  requestId: string,
  status = 400,
  retryable = false
) {
  return NextResponse.json(
    { ok: false, error: { code, message, retryable }, requestId },
    { status }
  );
}

/**
 * Rejects unauthorized cross-origin state-changing requests.
 */
export function verifySameOrigin(req: Request): boolean {
  const origin = req.headers.get('origin');
  if (!origin) return true; // direct server/curl/test invocation without Origin header
  const host = req.headers.get('host');
  if (!host) return false;
  try {
    const parsedOrigin = new URL(origin);
    return parsedOrigin.host === host;
  } catch {
    return false;
  }
}

/**
 * Lightweight sliding-window rate limiter per client key.
 */
export function checkRateLimit(actorKey: string, maxRequests = 30, windowMs = 60_000): boolean {
  const now = Date.now();
  const bucket = buckets.get(actorKey);
  if (!bucket || now > bucket.windowResetMs) {
    buckets.set(actorKey, { count: 1, windowResetMs: now + windowMs });
    return true;
  }
  if (bucket.count >= maxRequests) {
    return false;
  }
  bucket.count += 1;
  return true;
}

export function getActorKey(req: Request, scope?: string): string {
  const fwd = req.headers.get('x-forwarded-for');
  const ip = fwd ? fwd.split(',')[0].trim() : req.headers.get('x-real-ip') || 'local-guest';
  let routeScope = scope ?? '';
  if (!routeScope) {
    try {
      routeScope = `${req.method || 'GET'}:${new URL(req.url).pathname}`;
    } catch {
      routeScope = req.method || 'default';
    }
  }
  return `${ip}:${routeScope}`;
}
