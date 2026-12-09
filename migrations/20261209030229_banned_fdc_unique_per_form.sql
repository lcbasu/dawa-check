-- banned fdc unique per form
-- The same salt set can be banned in general and, separately, only as one dosage form.
alter table public.banned_fdc drop constraint banned_fdc_salt_key_key;
create unique index banned_fdc_salt_form_key on public.banned_fdc (salt_key, coalesce(dosage_form, ''));
