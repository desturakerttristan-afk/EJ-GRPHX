-- EJ GRPHX Orders & Sales System — Phase 24 (Manager approval production stage)
-- Run AFTER phase23.sql, once, in Supabase > SQL Editor.
-- Apply this file and let it commit before running phase25.sql.

alter type production_stage add value if not exists 'Manager Approval' after 'Design';

-- Sublimation Printing is folded into the Printing stage in the new workflow.
-- Keep active jobs at Printing so staff can advance them when the print work is ready.
update job_orders
set stage = 'Printing'
where stage = 'Sublimation Printing';
