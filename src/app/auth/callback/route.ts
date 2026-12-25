import { NextResponse } from 'next/server';
import { createSupabaseServerClient, isSupabaseServerConfigured } from '@/lib/supabase/server';

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get('code');
  const next = searchParams.get('next') ?? '/today';
  const safeNext = next.startsWith('/') ? next : '/today';

  if (code && isSupabaseServerConfigured()) {
    const supabase = await createSupabaseServerClient();
    if (supabase) {
      const { error } = await supabase.auth.exchangeCodeForSession(code);
      if (!error) {
        const user = (await supabase.auth.getUser()).data.user;
        if (user) {
          const fallbackName = user.email?.split('@')[0]?.trim() || 'Learner';
          await Promise.resolve(
            supabase
              .from('profiles')
              .upsert(
                { id: user.id, display_name: fallbackName },
                { onConflict: 'id', ignoreDuplicates: true }
              )
          ).catch(() => undefined);
        }
        return NextResponse.redirect(`${origin}${safeNext}`);
      }
    }
  }

  return NextResponse.redirect(`${origin}/today`);
}
