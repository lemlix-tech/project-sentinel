-- Project Sentinel, Phase 2, Plan 4.
-- Masking functions + read-only compliance views.
-- Masking rules (frozen): email = first char + ***@ + domain;
-- phone = +63****** + last 4 digits; PhilSys = XXX-XX- + last 4;
-- TIN = ***-***- + last 4. NULL stays NULL. Any value that does
-- not parse stays masked, never raw. No other column is altered.
-- Views expose masked PII under the same column names, so a
-- reporting query changes only the table name.
-- vw_staff_compliance omits salary entirely: no legitimate
-- dashboard use for app_readwrite / audit_readonly.
-- Views are read-only: no INSTEAD OF triggers. Writes go through
-- the base tables with the role that is granted them.
-- Idempotent: re-running drops and recreates the views and
-- replaces the functions, then re-applies the grants below.
-- Rollback is in docs/phase2/masking-evidence.md: drop the
-- views and functions, then re-grant SELECT exactly as in
-- sql/01_schema_rbac.sql before the REVOKE statements below.

CREATE OR REPLACE FUNCTION public.mask_email(p_email text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO pg_catalog, public
AS $func$
  SELECT CASE
    WHEN p_email IS NULL THEN NULL
    WHEN position('@' IN p_email) = 0 THEN '***'
    ELSE left(p_email, 1) || '***@' || split_part(p_email, '@', 2)
  END;
$func$;

CREATE OR REPLACE FUNCTION public.mask_phone(p_phone text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO pg_catalog, public
AS $func$
  SELECT CASE
    WHEN p_phone IS NULL THEN NULL
    WHEN p_phone ~ '^\+?[0-9]{4,}$' THEN '+63******' || right(p_phone, 4)
    ELSE '+63**********'
  END;
$func$;

CREATE OR REPLACE FUNCTION public.mask_philsys(p_id text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO pg_catalog, public
AS $func$
  SELECT CASE
    WHEN p_id IS NULL THEN NULL
    WHEN length(p_id) >= 4 THEN 'XXX-XX-' || right(p_id, 4)
    ELSE 'XXX-XX-****'
  END;
$func$;

CREATE OR REPLACE FUNCTION public.mask_tin(p_tin text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO pg_catalog, public
AS $func$
  SELECT CASE
    WHEN p_tin IS NULL THEN NULL
    WHEN length(p_tin) >= 4 THEN '***-***-' || right(p_tin, 4)
    ELSE '***-***-****'
  END;
$func$;

ALTER FUNCTION public.mask_email(text) OWNER TO dba_admin;
ALTER FUNCTION public.mask_phone(text) OWNER TO dba_admin;
ALTER FUNCTION public.mask_philsys(text) OWNER TO dba_admin;
ALTER FUNCTION public.mask_tin(text) OWNER TO dba_admin;
REVOKE ALL ON FUNCTION public.mask_email(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.mask_phone(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.mask_philsys(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.mask_tin(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.mask_email(text) TO dba_admin, app_readwrite, audit_readonly;
GRANT EXECUTE ON FUNCTION public.mask_phone(text) TO dba_admin, app_readwrite, audit_readonly;
GRANT EXECUTE ON FUNCTION public.mask_philsys(text) TO dba_admin, app_readwrite, audit_readonly;
GRANT EXECUTE ON FUNCTION public.mask_tin(text) TO dba_admin, app_readwrite, audit_readonly;

DROP VIEW IF EXISTS public.vw_citizens_compliance;
CREATE VIEW public.vw_citizens_compliance AS
SELECT citizen_id, public.mask_philsys(philsys_id) AS philsys_id,
  first_name, middle_name, last_name, date_of_birth, gender,
  civil_status, address_street, barangay, city_municipality, province,
  public.mask_phone(contact_number) AS contact_number,
  public.mask_email(email) AS email,
  is_registered_voter, created_at, updated_at
FROM public.citizens;

DROP VIEW IF EXISTS public.vw_businesses_compliance;
CREATE VIEW public.vw_businesses_compliance AS
SELECT business_id, citizen_id, business_name, trade_name,
  registration_number, public.mask_tin(tin_number) AS tin_number,
  business_type, address_street, barangay, capital_investment,
  created_at, updated_at
FROM public.businesses;

DROP VIEW IF EXISTS public.vw_staff_compliance;
CREATE VIEW public.vw_staff_compliance AS
SELECT staff_id, department_id, employee_number, first_name, last_name,
  public.mask_email(email) AS email,
  public.mask_phone(phone) AS phone,
  job_title, role_level, is_active, created_at, updated_at
FROM public.staff;

ALTER VIEW public.vw_citizens_compliance OWNER TO dba_admin;
ALTER VIEW public.vw_businesses_compliance OWNER TO dba_admin;
ALTER VIEW public.vw_staff_compliance OWNER TO dba_admin;

GRANT SELECT ON public.vw_citizens_compliance TO app_readwrite, audit_readonly;
GRANT SELECT ON public.vw_businesses_compliance TO app_readwrite, audit_readonly;
GRANT SELECT ON public.vw_staff_compliance TO app_readwrite, audit_readonly;

-- The point of this plan: non-admin roles lose raw base-table reads.
-- INSERT and UPDATE on the base tables stay granted to
-- app_readwrite. SELECT through the views above is the read path.
REVOKE SELECT ON public.citizens FROM app_readwrite;
REVOKE SELECT ON public.businesses FROM app_readwrite;
REVOKE SELECT ON public.staff FROM app_readwrite;