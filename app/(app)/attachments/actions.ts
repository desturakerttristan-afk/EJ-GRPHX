'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { getProfile, PRODUCTION_ROLES } from '@/lib/auth';
import { fail, SELL_ROLES } from '@/lib/format';

const BUCKET = 'ej-grphx-private';
const MAX_FILE_SIZE = 10 * 1024 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MIME_BY_EXTENSION: Record<string, string> = {
  '.ai': 'application/postscript',
  '.eps': 'application/postscript',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.psd': 'application/octet-stream',
  '.webp': 'image/webp',
};

const str = (value: FormDataEntryValue | null) => String(value ?? '').trim();

export async function uploadRecordAttachment(formData: FormData) {
  const recordId = str(formData.get('id'));
  const recordType = str(formData.get('record_type'));
  const back = recordType === 'expense' ? `/expenses/${recordId}` : `/job-orders/${recordId}`;

  if (!UUID.test(recordId) || !['expense', 'job-order'].includes(recordType)) {
    fail('/job-orders', 'Choose a valid record for this attachment.');
  }

  const file = formData.get('file');
  if (typeof File === 'undefined' || !(file instanceof File) || file.size === 0) {
    fail(back, 'Choose a file to upload.');
  }
  if (file.size > MAX_FILE_SIZE) fail(back, 'Files must be 10 MB or smaller.');

  const fileName = file.name.replace(/[\u0000-\u001f\u007f/\\]/g, '_').trim();
  const extension = fileName.slice(fileName.lastIndexOf('.')).toLowerCase();
  const mimeType = MIME_BY_EXTENSION[extension];
  if (!mimeType || fileName.length > 255) {
    fail(back, 'Use a PDF, PNG, JPG, WEBP, AI, EPS, or PSD file with a name under 256 characters.');
  }

  const profile = await getProfile();
  if (recordType === 'expense' && !SELL_ROLES.includes(profile.role)) {
    fail(back, 'You do not have permission to attach expense receipts.');
  }
  if (recordType === 'job-order' && !PRODUCTION_ROLES.includes(profile.role)) {
    fail(back, 'You do not have permission to attach Job Order files.');
  }

  const supabase = await createClient();
  let branchId: string;
  if (recordType === 'job-order') {
    const { data: jobOrder, error } = await supabase.from('job_orders').select('branch_id').eq('id', recordId).maybeSingle();
    if (error) fail(back, error.message);
    if (!jobOrder) fail(back, 'Job Order not found.');
    branchId = jobOrder.branch_id;
  } else {
    const { data: expense, error } = await supabase.from('expenses').select('branch_id').eq('id', recordId).maybeSingle();
    if (error) fail(back, error.message);
    if (!expense) fail(back, 'Expense not found.');
    branchId = expense.branch_id;
  }

  const folder = recordType === 'job-order' ? 'job-orders' : 'expenses';
  const objectPath = `${branchId}/${folder}/${recordId}/${profile.id}/${crypto.randomUUID()}${extension}`;
  const { error: uploadError } = await supabase.storage.from(BUCKET).upload(objectPath, file, {
    contentType: mimeType,
    upsert: false,
  });
  if (uploadError) fail(back, `Could not upload the file: ${uploadError.message}`);

  const { error: metadataError } = await supabase.from('record_attachments').insert({
    branch_id: branchId,
    job_order_id: recordType === 'job-order' ? recordId : null,
    expense_id: recordType === 'expense' ? recordId : null,
    bucket_id: BUCKET,
    object_path: objectPath,
    file_name: fileName,
    mime_type: mimeType,
    size_bytes: file.size,
  });
  if (metadataError) {
    const { error: cleanupError } = await supabase.storage.from(BUCKET).remove([objectPath]);
    const cleanupMessage = cleanupError ? ` Cleanup also failed: ${cleanupError.message}` : '';
    fail(back, `File uploaded but its record could not be saved: ${metadataError.message}.${cleanupMessage}`);
  }

  revalidatePath(back);
  revalidatePath('/expenses');
  revalidatePath('/job-orders');
  redirect(`${back}?ok=${encodeURIComponent('Attachment uploaded privately.')}`);
}
