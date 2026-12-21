-- Synthetic seed data for local development and automated integration verification

INSERT INTO tenants (id, slug, name)
VALUES ('11111111-1111-1111-1111-111111111111', 'medicore-central', 'MediCore Central Clinic')
ON CONFLICT (slug) DO NOTHING;

INSERT INTO departments (id, tenant_id, code, name)
VALUES
  ('22222222-2222-2222-2222-222222222201', '11111111-1111-1111-1111-111111111111', 'CARD', 'Cardiology'),
  ('22222222-2222-2222-2222-222222222202', '11111111-1111-1111-1111-111111111111', 'IMED', 'Internal Medicine'),
  ('22222222-2222-2222-2222-222222222203', '11111111-1111-1111-1111-111111111111', 'CLAB', 'Clinical Laboratory'),
  ('22222222-2222-2222-2222-222222222204', '11111111-1111-1111-1111-111111111111', 'REVP', 'Revenue Operations')
ON CONFLICT (tenant_id, code) DO NOTHING;

INSERT INTO staff (id, tenant_id, department_id, employee_number, full_name, email, role)
VALUES
  ('33333333-3333-3333-3333-333333333301', '11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222201', 'EMP-3001', 'Dr. Elena Carter', 'elena.carter@medicore.local', 'doctor'),
  ('33333333-3333-3333-3333-333333333302', '11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222201', 'EMP-4001', 'Samira Khan', 'samira.khan@medicore.local', 'nurse'),
  ('33333333-3333-3333-3333-333333333303', '11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222203', 'EMP-5001', 'David Okafor', 'david.okafor@medicore.local', 'lab_technician'),
  ('33333333-3333-3333-3333-333333333304', '11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222204', 'EMP-6001', 'Hannah Brooks', 'hannah.brooks@medicore.local', 'billing_officer')
ON CONFLICT (tenant_id, employee_number) DO NOTHING;

INSERT INTO providers (id, tenant_id, staff_id, license_number, specialty, time_zone)
VALUES
  ('44444444-4444-4444-4444-444444444401', '11111111-1111-1111-1111-111111111111', '33333333-3333-3333-3333-333333333301', 'LIC-CARD-1001', 'Cardiology', 'UTC')
ON CONFLICT (tenant_id, license_number) DO NOTHING;

INSERT INTO patients (id, tenant_id, mrn, full_name, date_of_birth, phone, primary_provider_id, department_id, consent_status)
VALUES
  ('55555555-5555-5555-5555-555555555501', '11111111-1111-1111-1111-111111111111', 'MRN-40281', 'Aarav Nair', '1989-04-12', '+1-555-0101', '44444444-4444-4444-4444-444444444401', '22222222-2222-2222-2222-222222222201', 'granted'),
  ('55555555-5555-5555-5555-555555555502', '11111111-1111-1111-1111-111111111111', 'MRN-40282', 'Maya Patel', '1974-09-23', '+1-555-0102', '44444444-4444-4444-4444-444444444401', '22222222-2222-2222-2222-222222222201', 'granted')
ON CONFLICT (tenant_id, mrn) DO NOTHING;

INSERT INTO patient_consents (tenant_id, patient_id, status, scopes, updated_by)
VALUES
  ('11111111-1111-1111-1111-111111111111', '55555555-5555-5555-5555-555555555501', 'granted', ARRAY['clinical_care','laboratory','billing'], '55555555-5555-5555-5555-555555555501'),
  ('11111111-1111-1111-1111-111111111111', '55555555-5555-5555-5555-555555555502', 'granted', ARRAY['clinical_care','laboratory','billing'], '55555555-5555-5555-5555-555555555502')
ON CONFLICT (tenant_id, patient_id) DO NOTHING;
