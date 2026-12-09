-- banned fdc dosage form
-- Some prohibitions name one dosage form ("... injection", "... dispersible tablets").
-- Keep it, so a tablet isn't reported as banned under an injection-only notification.
alter table public.banned_fdc add column dosage_form text;
