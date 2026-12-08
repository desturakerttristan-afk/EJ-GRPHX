import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';

const BUCKET = 'ej-grphx-private';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) return new NextResponse('Attachment not found.', { status: 404 });

  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError) return new NextResponse('Could not verify the current session.', { status: 500 });
  if (!user) return new NextResponse('Sign in first.', { status: 401 });

  const { data: attachment, error } = await supabase
    .from('record_attachments')
    .select('bucket_id, object_path, file_name, mime_type')
    .eq('id', id)
    .maybeSingle();
  if (error) return new NextResponse(`Could not load attachment: ${error.message}`, { status: 500 });
  if (!attachment || attachment.bucket_id !== BUCKET) return new NextResponse('Attachment not found.', { status: 404 });

  const inline = request.nextUrl.searchParams.get('inline') === '1';
  if (inline && !attachment.mime_type?.startsWith('image/')) {
    return new NextResponse('Inline preview is only available for images.', { status: 415 });
  }

  const { data, error: signedUrlError } = await supabase.storage
    .from(BUCKET)
    .createSignedUrl(attachment.object_path, 60, inline ? { download: false } : { download: attachment.file_name });
  if (signedUrlError) return new NextResponse(`Could not open attachment: ${signedUrlError.message}`, { status: 500 });

  return NextResponse.redirect(data.signedUrl);
}
