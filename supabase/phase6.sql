-- EJ GRPHX Orders & Sales System — Phase 6 (Private record attachments)
-- Run AFTER phase5.sql, once, in Supabase > SQL Editor.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'ej-grphx-private',
  'ej-grphx-private',
  false,
  10485760,
  array['application/pdf', 'application/postscript', 'application/illustrator', 'application/octet-stream',
        'image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create or replace function attachment_path_uuid(path text, segment integer)
returns uuid
  language sql immutable as $$
  select case
    when split_part(path, '/', segment) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then split_part(path, '/', segment)::uuid
    else null
  end
$$;
revoke all on function attachment_path_uuid(text, integer) from public, anon;
grant execute on function attachment_path_uuid(text, integer) to authenticated;

create table record_attachments (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references branches(id),
  job_order_id uuid references job_orders(id) on delete restrict,
  expense_id uuid references expenses(id) on delete restrict,
  bucket_id text not null default 'ej-grphx-private',
  object_path text not null unique,
  file_name text not null check (length(file_name) between 1 and 255),
  mime_type text not null,
  size_bytes bigint not null check (size_bytes between 1 and 10485760),
  uploaded_by uuid not null default auth.uid() references profiles(id),
  created_at timestamptz not null default now(),
  check ((job_order_id is null) <> (expense_id is null)),
  check (bucket_id = 'ej-grphx-private'),
  check (array_length(string_to_array(object_path, '/'), 1) = 5),
  check (attachment_path_uuid(object_path, 1) = branch_id),
  check (attachment_path_uuid(object_path, 3) = coalesce(job_order_id, expense_id)),
  check (attachment_path_uuid(object_path, 4) = uploaded_by),
  check (
    (split_part(object_path, '/', 2) = 'job-orders' and job_order_id is not null)
    or (split_part(object_path, '/', 2) = 'expenses' and expense_id is not null)
  ),
  check (
    (split_part(object_path, '/', 5) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$' and mime_type = 'application/pdf')
    or (split_part(object_path, '/', 5) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.png$' and mime_type = 'image/png')
    or (split_part(object_path, '/', 5) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|jpeg)$' and mime_type = 'image/jpeg')
    or (split_part(object_path, '/', 5) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$' and mime_type = 'image/webp')
    or (split_part(object_path, '/', 5) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(ai|eps)$' and mime_type = 'application/postscript')
    or (split_part(object_path, '/', 5) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.psd$' and mime_type = 'application/octet-stream')
  )
);
create index on record_attachments (job_order_id, created_at desc);
create index on record_attachments (expense_id, created_at desc);
create trigger activity_record_attachments after insert on record_attachments
  for each row execute function trg_activity();

alter table record_attachments enable row level security;

create policy record_attachments_read on record_attachments
  for select to authenticated
  using (can_see_branch(branch_id) and (expense_id is null or can_sell()));

create policy record_attachments_insert on record_attachments
  for insert to authenticated
  with check (
    uploaded_by = auth.uid()
    and can_see_branch(branch_id)
    and (
      (
        job_order_id is not null
        and (can_sell() or can_produce())
        and exists (
          select 1 from job_orders j
          where j.id = job_order_id and j.branch_id = record_attachments.branch_id
        )
      )
      or (
        expense_id is not null
        and can_sell()
        and exists (
          select 1 from expenses e
          where e.id = expense_id and e.branch_id = record_attachments.branch_id
        )
      )
    )
  );

grant select, insert on record_attachments to authenticated;

drop policy if exists ej_grphx_attachment_read on storage.objects;
create policy ej_grphx_attachment_read on storage.objects
  for select to authenticated
  using (
    bucket_id = 'ej-grphx-private'
    and exists (
      select 1 from record_attachments a
      where a.bucket_id = storage.objects.bucket_id
        and a.object_path = storage.objects.name
    )
  );

drop policy if exists ej_grphx_attachment_upload on storage.objects;
create policy ej_grphx_attachment_upload on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'ej-grphx-private'
    and attachment_path_uuid(name, 1) is not null
    and attachment_path_uuid(name, 3) is not null
    and attachment_path_uuid(name, 4) = auth.uid()
    and array_length(string_to_array(name, '/'), 1) = 5
    and split_part(name, '/', 5) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|png|jpg|jpeg|webp|ai|eps|psd)$'
    and (
      (
        split_part(name, '/', 2) = 'job-orders'
        and (can_sell() or can_produce())
        and can_see_branch(attachment_path_uuid(name, 1))
        and exists (
          select 1 from job_orders j
          where j.id = attachment_path_uuid(name, 3)
            and j.branch_id = attachment_path_uuid(name, 1)
        )
      )
      or (
        split_part(name, '/', 2) = 'expenses'
        and can_sell()
        and can_see_branch(attachment_path_uuid(name, 1))
        and exists (
          select 1 from expenses e
          where e.id = attachment_path_uuid(name, 3)
            and e.branch_id = attachment_path_uuid(name, 1)
        )
      )
    )
  );

drop policy if exists ej_grphx_attachment_remove_orphan on storage.objects;
create policy ej_grphx_attachment_remove_orphan on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'ej-grphx-private'
    and attachment_path_uuid(name, 4) = auth.uid()
    and not exists (
      select 1 from record_attachments a
      where a.bucket_id = storage.objects.bucket_id
        and a.object_path = storage.objects.name
    )
  );
