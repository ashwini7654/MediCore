/**
 * Parameterized PostgreSQL queries for dashboard aggregates and auth persistence.
 * Matches V1__clinical_core.sql and V3__auth_accounts.sql schemas.
 */

export const SQL_QUERIES = {
  findUserByEmail: `
    SELECT id, tenant_id, email, full_name, role, department, phone, patient_id, password_hash
    FROM user_accounts
    WHERE lower(email) = lower($1)
    LIMIT 1
  `,
  insertUser: `
    INSERT INTO user_accounts (tenant_id, email, full_name, role, department, phone, patient_id, password_hash)
    VALUES ($1, lower($2), $3, $4, $5, $6, $7, $8)
    RETURNING id, tenant_id, email, full_name, role, department, phone, patient_id
  `,
  updateUserProfile: `
    UPDATE user_accounts
    SET full_name = COALESCE($2, full_name),
        phone = COALESCE($3, phone),
        updated_at = now()
    WHERE id = $1
    RETURNING id, tenant_id, email, full_name, role, department, phone, patient_id
  `,
  dashboardSummaryCounts: `
    SELECT
      (SELECT count(*)::int FROM appointments WHERE tenant_id = $1 AND status <> 'cancelled') AS total_appointments,
      (SELECT count(*)::int FROM patients WHERE tenant_id = $1 AND consent_status <> 'revoked') AS active_patients,
      (SELECT count(*)::int FROM lab_orders WHERE tenant_id = $1 AND specimen_status <> 'final') AS pending_labs,
      (SELECT COALESCE(sum(amount_cents), 0)::bigint FROM invoices WHERE tenant_id = $1 AND status IN ('issued', 'overdue')) AS unpaid_amount_cents
  `,
} as const;
