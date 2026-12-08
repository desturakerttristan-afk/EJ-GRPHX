-- EJ GRPHX Orders & Sales System — Phase 8 (Expense categories)
-- Run AFTER phase7.sql, once, in Supabase > SQL Editor.

alter type expense_category add value if not exists 'Electricity';
alter type expense_category add value if not exists 'Water';
alter type expense_category add value if not exists 'Internet';
alter type expense_category add value if not exists 'Materials';
alter type expense_category add value if not exists 'Supplies';
alter type expense_category add value if not exists 'Machine Maintenance';
alter type expense_category add value if not exists 'Office Expenses';
alter type expense_category add value if not exists 'Other Expenses';
