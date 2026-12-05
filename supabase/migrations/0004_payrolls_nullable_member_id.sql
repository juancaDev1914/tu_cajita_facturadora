-- Allow payrolls synced from offline/local state without a linked business_member UUID
ALTER TABLE public.payrolls
  ALTER COLUMN member_id DROP NOT NULL;
