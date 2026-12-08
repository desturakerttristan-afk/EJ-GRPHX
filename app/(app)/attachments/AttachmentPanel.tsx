import Link from 'next/link';
import { dateTimeFmt } from '@/lib/format';
import { uploadRecordAttachment } from './actions';
import SubmitButton from '@/app/SubmitButton';

type Attachment = {
  id: string;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  created_at: string;
  profiles?: { full_name: string } | { full_name: string }[] | null;
};

export default function AttachmentPanel({
  attachments,
  recordId,
  recordType,
  canUpload,
}: {
  attachments: Attachment[];
  recordId: string;
  recordType: 'expense' | 'job-order';
  canUpload: boolean;
}) {
  return (
    <div className="card">
      <h2>{recordType === 'expense' ? 'Receipt files' : 'Design files'}</h2>
      <ul className="timeline">
        {attachments.map((attachment) => {
          const uploader = Array.isArray(attachment.profiles) ? attachment.profiles[0] : attachment.profiles;
          return (
            <li key={attachment.id}>
              <Link href={`/attachments/${attachment.id}`} target="_blank" rel="noopener noreferrer">
                {attachment.file_name}
              </Link>
              <span className="muted">
                {' '}· {(attachment.size_bytes / 1024 / 1024).toFixed(2)} MB · {dateTimeFmt(attachment.created_at)}
                {uploader?.full_name ? ` · ${uploader.full_name}` : ''}
              </span>
            </li>
          );
        })}
        {!attachments.length && <li className="muted">No files yet.</li>}
      </ul>
      {canUpload && (
        <form action={uploadRecordAttachment} className="row">
          <input type="hidden" name="id" value={recordId} />
          <input type="hidden" name="record_type" value={recordType} />
          <div className="grow">
            <label htmlFor={`${recordType}-attachment`}>File (PDF, image, AI, EPS, or PSD; max 10 MB)</label>
            <input id={`${recordType}-attachment`} type="file" name="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.ai,.eps,.psd" required />
          </div>
          <SubmitButton className="btn secondary" pendingText="Uploading…">Upload file</SubmitButton>
        </form>
      )}
      <p className="muted">Private to authorized staff at this branch.</p>
    </div>
  );
}
