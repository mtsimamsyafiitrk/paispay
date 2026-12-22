-- ════════════════════════════════════════════════════════════
-- SiPay · Akses petugas menambah calon santri SPMB
-- Jalankan di: Supabase Dashboard → SQL Editor. Aman dijalankan ulang.
-- Syarat: supabase_migration_peran.sql sudah pernah dijalankan.
-- ════════════════════════════════════════════════════════════
-- Dinyalakan/dimatikan admin lewat menu SPMB (settings.spmb_petugas).
-- Bawaannya MATI. Saat menyala, petugas hanya bisa MENAMBAH calon santri dan
-- tagihannya; mengubah atau menghapus data tetap khusus admin.

BEGIN;

CREATE OR REPLACE FUNCTION boleh_tambah_calon() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT is_admin_penuh() OR (is_admin() AND EXISTS (
    SELECT 1 FROM settings WHERE key = 'spmb_petugas' AND value = 'true'::jsonb));
$$;
REVOKE ALL ON FUNCTION boleh_tambah_calon() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION boleh_tambah_calon() TO authenticated;

DROP POLICY IF EXISTS "tambah_calon_petugas" ON students;
CREATE POLICY "tambah_calon_petugas" ON students FOR INSERT TO authenticated
  WITH CHECK (boleh_tambah_calon() AND status_kelulusan = 'calon');

DROP POLICY IF EXISTS "tambah_calon_petugas" ON tagihan;
CREATE POLICY "tambah_calon_petugas" ON tagihan FOR INSERT TO authenticated
  WITH CHECK (boleh_tambah_calon() AND paid_amount = 0 AND EXISTS (
    SELECT 1 FROM students s WHERE s.nama = tagihan.nama AND s.status_kelulusan = 'calon'));

COMMIT;

NOTIFY pgrst, 'reload schema';
