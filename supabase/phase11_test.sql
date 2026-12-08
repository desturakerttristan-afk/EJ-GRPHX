-- Self-check for phase11.sql product totals. Safe to run in Supabase SQL Editor.
begin;

create temporary table phase11_price_precision_test (
  quantity integer not null,
  unit_price numeric(16,6) not null,
  line_total numeric(12,2) generated always as (quantity * unit_price) stored
) on commit drop;

insert into phase11_price_precision_test (quantity, unit_price)
values
  (3, round(1000.00::numeric / 3, 6)),
  (7, round(1000.01::numeric / 7, 6)),
  (100, round(1234.57::numeric / 100, 6));

do $$
begin
  if (select line_total from phase11_price_precision_test where quantity = 3) <> 1000.00
    or (select line_total from phase11_price_precision_test where quantity = 7) <> 1000.01
    or (select line_total from phase11_price_precision_test where quantity = 100) <> 1234.57 then
    raise exception 'Product-level totals did not round to the entered cent amount.';
  end if;
end $$;

rollback;
