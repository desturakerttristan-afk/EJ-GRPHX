import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { fetchWithTimeout } from '@/lib/supabase/fetch';

// The auth callback must exchange its one-time code before a session exists.
export async function middleware(request: NextRequest) {
  let response = NextResponse.next({ request });
  if (request.nextUrl.pathname === '/auth/confirm') return response;

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      global: { fetch: fetchWithTimeout },
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(list) {
          list.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          list.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        },
      },
    }
  );
  const { data, error } = await supabase.auth.getClaims();
  if (error && (error.status === 0 || (error.status ?? 0) >= 500)) {
    console.error('Supabase auth check failed:', error.message);
    return new NextResponse('Sign-in check timed out or failed. Please try again shortly.', { status: 503 });
  }

  const userId = typeof data?.claims?.sub === 'string' ? data.claims.sub : null;

  if ((error || !userId) && !request.nextUrl.pathname.startsWith('/login')) {
    const url = request.nextUrl.clone();
    url.pathname = '/login';
    url.search = '';
    return NextResponse.redirect(url);
  }
  return response;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|ej-grphx-logo\\.jpg).*)'],
};
