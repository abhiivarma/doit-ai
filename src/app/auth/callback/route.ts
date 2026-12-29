import { NextResponse } from 'next/server';
import {
  createSupabaseAdminClient,
  createSupabaseServerClient,
  isSupabaseServerConfigured,
} from '@/lib/supabase/server';

const SAFE_NEXT_PATTERN = /^\/(?!\/|\\)[^\x00-\x1f\x7f]*$/;

function getCanonicalOrigin(request: Request): string {
  const url = new URL(request.url);
  const forwardedHost = request.headers.get('x-forwarded-host')?.split(',')[0]?.trim();
  const forwardedProto = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim();
  if (forwardedHost && /^[a-zA-Z0-9.:-]+$/.test(forwardedHost)) {
    const proto = forwardedProto === 'http' || forwardedProto === 'https' ? forwardedProto : url.protocol.replace(':', '');
    return `${proto}://${forwardedHost}`;
  }
  return url.origin;
}

function resolveSafeNext(rawNext: string | null, canonicalOrigin: string): string {
  if (!rawNext || !SAFE_NEXT_PATTERN.test(rawNext)) {
    return '/today';
  }
  try {
    const resolved = new URL(rawNext, canonicalOrigin);
    if (resolved.origin !== canonicalOrigin) {
      return '/today';
    }
    return `${resolved.pathname}${resolved.search}${resolved.hash}`;
  } catch {
    return '/today';
  }
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const canonicalOrigin = getCanonicalOrigin(request);
  const code = searchParams.get('code');
  const tokenHash = searchParams.get('token_hash');
  const otpType = searchParams.get('type');
  const authError = searchParams.get('error_description') || searchParams.get('error');
  const safeNext = resolveSafeNext(searchParams.get('next'), canonicalOrigin);

  if (authError) {
    return NextResponse.redirect(
      `${canonicalOrigin}/today?auth_error=${encodeURIComponent(authError.slice(0, 120))}`
    );
  }

  if (isSupabaseServerConfigured()) {
    const supabase = await createSupabaseServerClient();
    if (supabase) {
      let exchangeError: string | null = null;
      if (code) {
        const { error } = await supabase.auth.exchangeCodeForSession(code);
        if (error) exchangeError = error.message;
      } else if (tokenHash && otpType) {
        const allowedTypes = new Set(['magiclink', 'email', 'signup', 'recovery', 'email_change']);
        if (allowedTypes.has(otpType)) {
          const { error } = await supabase.auth.verifyOtp({
            token_hash: tokenHash,
            type: otpType as 'magiclink' | 'email' | 'signup' | 'recovery' | 'email_change',
          });
          if (error) exchangeError = error.message;
        }
      }

      if (!exchangeError && (code || (tokenHash && otpType))) {
        const user = (await supabase.auth.getUser()).data.user;
        if (user) {
          const fallbackName = user.email?.split('@')[0]?.trim() || 'Learner';
          const dbClient = createSupabaseAdminClient() ?? supabase;
          const { error: profileError } = await dbClient
            .from('profiles')
            .upsert(
              { id: user.id, display_name: fallbackName },
              { onConflict: 'id', ignoreDuplicates: true }
            );
          if (profileError) {
            console.warn('[auth/callback] profile upsert warning:', profileError.message);
          }
        }
        return NextResponse.redirect(`${canonicalOrigin}${safeNext}`);
      }

      if (exchangeError) {
        return NextResponse.redirect(
          `${canonicalOrigin}/today?auth_error=${encodeURIComponent(exchangeError.slice(0, 120))}`
        );
      }
    }
  }

  return NextResponse.redirect(`${canonicalOrigin}/today`);
}
