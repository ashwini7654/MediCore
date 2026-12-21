-- MediCore core clinical relational schema
-- Requires PostgreSQL 15+

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- Multi-tenant isolation root
CREATE TABLE tenants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Organizational departments
CREATE TABLE departments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, code),
  UNIQUE (tenant_id, id)
);

-- Hospital staff accounts (least-privilege roles)
CREATE TABLE staff (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  department_id UUID NOT NULL,
  employee_number TEXT NOT NULL,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL,
  role TEXT NOT NULL CHECK (
    role IN (
      'receptionist',
      'doctor',
      'nurse',
      'lab_technician',
      'billing_officer',
      'admin'
    )
  ),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'on_leave', 'inactive')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, employee_number),
  UNIQUE (tenant_id, email),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, department_id) REFERENCES departments(tenant_id, id) ON DELETE RESTRICT
);

-- Clinical providers (subset of staff authorized for schedules/encounters)
CREATE TABLE providers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  staff_id UUID NOT NULL,
  license_number TEXT NOT NULL,
  specialty TEXT NOT NULL,
  time_zone TEXT NOT NULL DEFAULT 'UTC',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, license_number),
  UNIQUE (tenant_id, staff_id),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, staff_id) REFERENCES staff(tenant_id, id) ON DELETE RESTRICT
);

-- Patients
CREATE TABLE patients (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  mrn TEXT NOT NULL,
  full_name TEXT NOT NULL,
  date_of_birth DATE NOT NULL CHECK (date_of_birth <= CURRENT_DATE),
  phone TEXT NOT NULL,
  primary_provider_id UUID,
  department_id UUID,
  consent_status TEXT NOT NULL DEFAULT 'granted' CHECK (
    consent_status IN ('granted', 'restricted', 'revoked')
  ),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, mrn),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, primary_provider_id) REFERENCES providers(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, department_id) REFERENCES departments(tenant_id, id) ON DELETE RESTRICT
);

CREATE INDEX idx_patients_tenant_dept ON patients(tenant_id, department_id);
CREATE INDEX idx_patients_tenant_provider ON patients(tenant_id, primary_provider_id);

-- Provider availability windows (prevents overlapping schedules per provider)
CREATE TABLE provider_schedules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  provider_id UUID NOT NULL,
  start_time TIMESTAMPTZ NOT NULL,
  end_time TIMESTAMPTZ NOT NULL,
  time_zone TEXT NOT NULL DEFAULT 'UTC',
  available BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (end_time > start_time),
  FOREIGN KEY (tenant_id, provider_id) REFERENCES providers(tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT ex_provider_schedule_no_overlap
    EXCLUDE USING gist (
      tenant_id WITH =,
      provider_id WITH =,
      tstzrange(start_time, end_time, '[)') WITH &&
    )
);

-- Appointments (database-level exclusion constraint blocks double-booked active slots)
CREATE TABLE appointments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  patient_id UUID NOT NULL,
  provider_id UUID NOT NULL,
  department_id UUID NOT NULL,
  start_time TIMESTAMPTZ NOT NULL,
  end_time TIMESTAMPTZ NOT NULL,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (
    status IN (
      'scheduled',
      'checked_in',
      'in_progress',
      'completed',
      'cancelled',
      'waitlisted'
    )
  ),
  idempotency_key TEXT,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (end_time > start_time),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, idempotency_key),
  FOREIGN KEY (tenant_id, patient_id) REFERENCES patients(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, provider_id) REFERENCES providers(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, department_id) REFERENCES departments(tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT ex_appointments_no_double_booking
    EXCLUDE USING gist (
      tenant_id WITH =,
      provider_id WITH =,
      tstzrange(start_time, end_time, '[)') WITH &&
    )
    WHERE (status NOT IN ('cancelled', 'waitlisted'))
);

CREATE INDEX idx_appointments_patient_time ON appointments(tenant_id, patient_id, start_time DESC);
CREATE INDEX idx_appointments_provider_time ON appointments(tenant_id, provider_id, start_time);

-- Clinical encounters (immutable once signed)
CREATE TABLE encounters (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  patient_id UUID NOT NULL,
  provider_id UUID NOT NULL,
  appointment_id UUID,
  department_id UUID NOT NULL,
  encounter_date DATE NOT NULL,
  clinical_note TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'signed')),
  signed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((status = 'signed' AND signed_at IS NOT NULL) OR (status = 'open' AND signed_at IS NULL)),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, patient_id) REFERENCES patients(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, provider_id) REFERENCES providers(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, appointment_id) REFERENCES appointments(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, department_id) REFERENCES departments(tenant_id, id) ON DELETE RESTRICT
);

CREATE INDEX idx_encounters_patient_date ON encounters(tenant_id, patient_id, encounter_date DESC);

-- Structured diagnoses linked to encounters
CREATE TABLE diagnoses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  encounter_id UUID NOT NULL,
  code TEXT NOT NULL,
  code_system TEXT NOT NULL DEFAULT 'ICD-10-CM',
  summary TEXT NOT NULL,
  is_primary BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, encounter_id) REFERENCES encounters(tenant_id, id) ON DELETE RESTRICT
);

CREATE UNIQUE INDEX idx_diagnoses_one_primary_per_encounter
  ON diagnoses(tenant_id, encounter_id)
  WHERE is_primary = true;

-- Medication orders / prescriptions
CREATE TABLE prescriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  patient_id UUID NOT NULL,
  provider_id UUID NOT NULL,
  encounter_id UUID,
  medication TEXT NOT NULL,
  dosage TEXT NOT NULL,
  frequency TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'hold', 'cancelled')),
  prescribed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, patient_id) REFERENCES patients(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, provider_id) REFERENCES providers(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, encounter_id) REFERENCES encounters(tenant_id, id) ON DELETE RESTRICT
);

CREATE INDEX idx_prescriptions_patient_status ON prescriptions(tenant_id, patient_id, status);

-- Laboratory orders
CREATE TABLE lab_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  patient_id UUID NOT NULL,
  ordered_by_provider_id UUID NOT NULL,
  test_name TEXT NOT NULL,
  specimen_status TEXT NOT NULL DEFAULT 'ordered' CHECK (
    specimen_status IN ('ordered', 'collected', 'processing', 'final', 'cancelled')
  ),
  ordered_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, patient_id) REFERENCES patients(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, ordered_by_provider_id) REFERENCES providers(tenant_id, id) ON DELETE RESTRICT
);

CREATE INDEX idx_lab_orders_status ON lab_orders(tenant_id, specimen_status, ordered_at);

-- Laboratory results (one finalized value record per order with required units/range)
CREATE TABLE lab_results (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  lab_order_id UUID NOT NULL,
  verified_by_staff_id UUID NOT NULL,
  result_value TEXT NOT NULL,
  unit TEXT NOT NULL,
  reference_range TEXT NOT NULL,
  abnormal_flag TEXT CHECK (abnormal_flag IN ('normal', 'low', 'high', 'critical')),
  verified_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, lab_order_id),
  FOREIGN KEY (tenant_id, lab_order_id) REFERENCES lab_orders(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, verified_by_staff_id) REFERENCES staff(tenant_id, id) ON DELETE RESTRICT
);

-- Invoices / billing records
CREATE TABLE invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  patient_id UUID NOT NULL,
  service_category TEXT NOT NULL,
  amount_cents BIGINT NOT NULL CHECK (amount_cents > 0),
  currency TEXT NOT NULL DEFAULT 'USD' CHECK (char_length(currency) = 3),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'issued', 'paid', 'overdue', 'void')),
  due_date DATE NOT NULL,
  idempotency_key TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, idempotency_key),
  FOREIGN KEY (tenant_id, patient_id) REFERENCES patients(tenant_id, id) ON DELETE RESTRICT
);

CREATE INDEX idx_invoices_patient_status ON invoices(tenant_id, patient_id, status);
CREATE INDEX idx_invoices_due_date ON invoices(tenant_id, due_date) WHERE status IN ('issued', 'overdue');

-- Patient consents (tracks granular access scope & update provenance)
CREATE TABLE patient_consents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  patient_id UUID NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('granted', 'restricted', 'revoked')),
  scopes TEXT[] NOT NULL DEFAULT '{}',
  updated_by TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, patient_id),
  FOREIGN KEY (tenant_id, patient_id) REFERENCES patients(tenant_id, id) ON DELETE RESTRICT
);

-- Immutable append-only audit log
CREATE TABLE audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  request_id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  action TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id TEXT NOT NULL,
  outcome TEXT NOT NULL CHECK (outcome IN ('allowed', 'denied')),
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_audit_logs_tenant_created ON audit_logs(tenant_id, created_at DESC);
CREATE INDEX idx_audit_logs_request_id ON audit_logs(request_id);

-- Metadata-only LLM request log (never stores raw prompts, notes, or API secrets)
CREATE TABLE llm_request_metadata (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  correlation_id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  prompt_key TEXT NOT NULL,
  prompt_version TEXT NOT NULL,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('succeeded', 'failed', 'disabled')),
  attempts INTEGER NOT NULL CHECK (attempts >= 0),
  latency_ms INTEGER NOT NULL CHECK (latency_ms >= 0),
  prompt_tokens INTEGER NOT NULL DEFAULT 0 CHECK (prompt_tokens >= 0),
  completion_tokens INTEGER NOT NULL DEFAULT 0 CHECK (completion_tokens >= 0),
  error_code TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_llm_meta_tenant_created ON llm_request_metadata(tenant_id, created_at DESC);

-- Trigger: audit_logs rows are strictly append-only
CREATE OR REPLACE FUNCTION prevent_audit_log_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only and cannot be modified or deleted';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION prevent_audit_log_mutation();

-- Trigger: signed encounters cannot be edited or deleted
CREATE OR REPLACE FUNCTION prevent_signed_encounter_mutation()
RETURNS TRIGGER AS $$
BEGIN
  IF OLD.status = 'signed' THEN
    RAISE EXCEPTION 'signed encounters are immutable';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_encounters_signed_immutable
  BEFORE UPDATE OR DELETE ON encounters
  FOR EACH ROW EXECUTE FUNCTION prevent_signed_encounter_mutation();
