-- Project Sentinel, Phase 2, Plan 3.
-- Generic audit trigger: one row in system_audit_logs for every
-- INSERT, UPDATE, DELETE on the five citizen-facing tables.
-- Scope: citizens, businesses, business_permits, complaints,
-- service_requests only. Staff, departments, facilities and assets
-- are out of scope for this plan.
-- The function is NOT SECURITY DEFINER. It writes as the user who
-- made the change, so a change that is denied never leaves an audit
-- row, and app_readwrite can write only because of the Plan 0 grant:
-- GRANT INSERT ON public.system_audit_logs TO app_readwrite, plus
-- USAGE on the audit_id sequence. No new privilege escalation here.
-- An UPDATE that changes no column still fires the trigger and still
-- writes one audit row: that is PostgreSQL behaviour, recorded here
-- as the chosen behaviour, not hidden.
-- AFTER triggers run after the BEFORE timestamp triggers, so the
-- audited NEW row already carries the trigger-updated updated_at.
-- Idempotent: re-running this file replaces the function and drops
-- and recreates each trigger.

CREATE OR REPLACE FUNCTION public.audit_row_changes()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path TO pg_catalog, public
AS $func$
DECLARE
    pk_col text := TG_ARGV[0];
    record_id_val text;
BEGIN
    IF TG_OP = 'DELETE' THEN
        record_id_val := (to_jsonb(OLD) ->> pk_col);
        INSERT INTO public.system_audit_logs
            (table_name, record_id, action_type, old_values, new_values, database_user, status)
        VALUES (TG_TABLE_NAME, record_id_val, 'DELETE', to_jsonb(OLD), NULL, CURRENT_USER, 'SUCCESS');
        RETURN OLD;
    ELSIF TG_OP = 'UPDATE' THEN
        record_id_val := (to_jsonb(NEW) ->> pk_col);
        INSERT INTO public.system_audit_logs
            (table_name, record_id, action_type, old_values, new_values, database_user, status)
        VALUES (TG_TABLE_NAME, record_id_val, 'UPDATE', to_jsonb(OLD), to_jsonb(NEW), CURRENT_USER, 'SUCCESS');
        RETURN NEW;
    ELSE
        record_id_val := (to_jsonb(NEW) ->> pk_col);
        INSERT INTO public.system_audit_logs
            (table_name, record_id, action_type, old_values, new_values, database_user, status)
        VALUES (TG_TABLE_NAME, record_id_val, 'INSERT', NULL, to_jsonb(NEW), CURRENT_USER, 'SUCCESS');
        RETURN NEW;
    END IF;
END;
$func$;

ALTER FUNCTION public.audit_row_changes() OWNER TO dba_admin;
REVOKE ALL ON FUNCTION public.audit_row_changes() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.audit_row_changes() TO dba_admin, app_readwrite;

DROP TRIGGER IF EXISTS trg_audit_citizens ON public.citizens;
CREATE TRIGGER trg_audit_citizens
    AFTER INSERT OR UPDATE OR DELETE ON public.citizens
    FOR EACH ROW EXECUTE FUNCTION public.audit_row_changes('citizen_id');

DROP TRIGGER IF EXISTS trg_audit_businesses ON public.businesses;
CREATE TRIGGER trg_audit_businesses
    AFTER INSERT OR UPDATE OR DELETE ON public.businesses
    FOR EACH ROW EXECUTE FUNCTION public.audit_row_changes('business_id');

DROP TRIGGER IF EXISTS trg_audit_business_permits ON public.business_permits;
CREATE TRIGGER trg_audit_business_permits
    AFTER INSERT OR UPDATE OR DELETE ON public.business_permits
    FOR EACH ROW EXECUTE FUNCTION public.audit_row_changes('permit_id');

DROP TRIGGER IF EXISTS trg_audit_complaints ON public.complaints;
CREATE TRIGGER trg_audit_complaints
    AFTER INSERT OR UPDATE OR DELETE ON public.complaints
    FOR EACH ROW EXECUTE FUNCTION public.audit_row_changes('complaint_id');

DROP TRIGGER IF EXISTS trg_audit_service_requests ON public.service_requests;
CREATE TRIGGER trg_audit_service_requests
    AFTER INSERT OR UPDATE OR DELETE ON public.service_requests
    FOR EACH ROW EXECUTE FUNCTION public.audit_row_changes('request_id');