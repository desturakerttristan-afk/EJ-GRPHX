-- Store editable receipt branding for each branch and allow admin logo uploads.
-- Run in Supabase SQL Editor for existing databases.

alter table public.branches
  add column if not exists business_name text not null default '',
  add column if not exists receipt_heading text not null default 'OFFICIAL PAYMENT RECEIPT',
  add column if not exists receipt_logo_url text;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('branch-branding', 'branch-branding', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists branch_branding_public_read on storage.objects;
create policy branch_branding_public_read on storage.objects
  for select to public
  using (bucket_id = 'branch-branding');

drop policy if exists branch_branding_admin_upload on storage.objects;
create policy branch_branding_admin_upload on storage.objects
  for insert to authenticated
  with check (bucket_id = 'branch-branding' and public.my_role() = 'owner');

drop policy if exists branch_branding_admin_delete on storage.objects;
create policy branch_branding_admin_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'branch-branding' and public.my_role() = 'owner');
