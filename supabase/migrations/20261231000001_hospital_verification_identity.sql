-- ==============================================================================
-- BloodLink 2.0 — Hospital Verification Identity Visibility
-- Migration: 20261231000001_hospital_verification_identity.sql
--
-- Additive, idempotent, non-destructive migration (do NOT apply automatically).
-- Ensures:
--   1. blood_requests stores verified_hospital_id, verified_hospital_name,
--      and verified_hospital_address with FK to public.organizations(id).
--   2. Server-side trigger prevents donors/patients/unauthorized users from
--      spoofing or modifying hospital verification columns.
--   3. transition_blood_request_status() captures the authenticated verified
--      hospital's actual organization ID, name, address, and timestamp.
-- ==============================================================================

-- 1. Add hospital verification identity columns to blood_requests
ALTER TABLE public.blood_requests
  ADD COLUMN IF NOT EXISTS verified_hospital_id UUID REFERENCES public.organizations(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS verified_hospital_name TEXT,
  ADD COLUMN IF NOT EXISTS verified_hospital_address TEXT;

CREATE INDEX IF NOT EXISTS idx_blood_requests_verified_hospital_id
  ON public.blood_requests(verified_hospital_id);

-- 2. Column-level guard trigger preventing hospital verification spoofing by non-authorized callers
CREATE OR REPLACE FUNCTION public.guard_blood_request_verification_identity()
RETURNS TRIGGER AS $$
DECLARE
  v_is_admin BOOLEAN := false;
  v_is_verified_hospital BOOLEAN := false;
BEGIN
  -- Allow privileged SECURITY DEFINER / service_role execution
  IF current_setting('role', true) = 'service_role' OR auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT (role = 'admin') INTO v_is_admin
  FROM public.profiles
  WHERE id = auth.uid();

  SELECT EXISTS (
    SELECT 1
    FROM public.organization_members om
    JOIN public.organizations o ON o.id = om.organization_id
    WHERE om.user_id = auth.uid()
      AND om.is_active = true
      AND o.type = 'hospital'
      AND o.verification_status = 'verified'
      AND (NEW.hospital_id IS NULL OR o.id = NEW.hospital_id)
  ) INTO v_is_verified_hospital;

  IF TG_OP = 'INSERT' THEN
    IF NOT COALESCE(v_is_admin, false) THEN
      NEW.verification_status := 'pending';
      NEW.verified_by := NULL;
      NEW.verified_at := NULL;
      NEW.verified_hospital_id := NULL;
      NEW.verified_hospital_name := NULL;
      NEW.verified_hospital_address := NULL;
    END IF;
    RETURN NEW;
  END IF;

  -- On UPDATE: only admins or verified hospital members of the assigned hospital may alter verification fields
  IF NOT COALESCE(v_is_admin, false) AND NOT COALESCE(v_is_verified_hospital, false) THEN
    IF NEW.verification_status IS DISTINCT FROM OLD.verification_status
       OR NEW.verified_by IS DISTINCT FROM OLD.verified_by
       OR NEW.verified_at IS DISTINCT FROM OLD.verified_at
       OR NEW.verified_hospital_id IS DISTINCT FROM OLD.verified_hospital_id
       OR NEW.verified_hospital_name IS DISTINCT FROM OLD.verified_hospital_name
       OR NEW.verified_hospital_address IS DISTINCT FROM OLD.verified_hospital_address THEN
      RAISE EXCEPTION 'Forbidden: only authorized verified hospitals or administrators may modify hospital verification identity';
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS trg_guard_blood_request_verification_identity ON public.blood_requests;
CREATE TRIGGER trg_guard_blood_request_verification_identity
  BEFORE INSERT OR UPDATE ON public.blood_requests
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_blood_request_verification_identity();

-- 3. Upgrade transition_blood_request_status to capture verified hospital identity server-side
CREATE OR REPLACE FUNCTION public.transition_blood_request_status(
  p_request_id UUID,
  p_new_status request_status,
  p_reason TEXT DEFAULT NULL,
  p_units_fulfilled INTEGER DEFAULT NULL
)
RETURNS JSONB AS $$
DECLARE
  v_req public.blood_requests%ROWTYPE;
  v_caller_role user_role;
  v_is_admin BOOLEAN;
  v_is_hospital_member BOOLEAN := false;
  v_is_requester BOOLEAN := false;
  v_allowed BOOLEAN := false;
  v_member RECORD;
  v_admin RECORD;
  v_newly_matched INTEGER := 0;
  v_verifying_org public.organizations%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Authentication required');
  END IF;

  SELECT role INTO v_caller_role FROM public.profiles WHERE id = auth.uid();
  v_is_admin := (v_caller_role = 'admin');

  SELECT * INTO v_req
  FROM public.blood_requests
  WHERE id = p_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Blood request not found');
  END IF;

  v_is_requester := (v_req.requester_id = auth.uid());

  -- Identify the caller's verified hospital organization (prevents hospital ID spoofing)
  SELECT o.* INTO v_verifying_org
  FROM public.organization_members om
  JOIN public.organizations o ON o.id = om.organization_id
  WHERE om.user_id = auth.uid()
    AND om.is_active = true
    AND o.type = 'hospital'
    AND o.verification_status = 'verified'
    AND (v_req.hospital_id IS NULL OR o.id = v_req.hospital_id)
  ORDER BY om.created_at ASC
  LIMIT 1;

  v_is_hospital_member := FOUND;

  -- If admin is verifying a request that already has an assigned verified hospital, resolve it
  IF NOT v_is_hospital_member AND v_is_admin AND v_req.hospital_id IS NOT NULL THEN
    SELECT * INTO v_verifying_org
    FROM public.organizations
    WHERE id = v_req.hospital_id
      AND type = 'hospital'
      AND verification_status = 'verified';
  END IF;

  IF NOT (v_is_admin OR v_is_hospital_member OR v_is_requester) THEN
    RETURN jsonb_build_object('success', false, 'error', 'Forbidden: unauthorized for this blood request');
  END IF;

  IF v_req.status::text IN ('fulfilled', 'cancelled', 'expired', 'rejected') THEN
    RETURN jsonb_build_object('success', false, 'error', format('Request is already in terminal state: %s', v_req.status));
  END IF;

  IF NOT v_is_admin AND NOT v_is_hospital_member THEN
    IF p_new_status <> 'cancelled' THEN
      RETURN jsonb_build_object('success', false, 'error', 'Requesters may only cancel their own request');
    END IF;
    v_allowed := true;
  ELSE
    v_allowed := CASE v_req.status::text
      WHEN 'submitted' THEN p_new_status::text IN ('pending_verification', 'hospital_review', 'matching', 'open', 'rejected', 'cancelled', 'expired')
      WHEN 'pending_verification' THEN p_new_status::text IN ('hospital_review', 'matching', 'open', 'rejected', 'cancelled', 'expired')
      WHEN 'hospital_review' THEN p_new_status::text IN ('matching', 'open', 'rejected', 'cancelled', 'expired')
      WHEN 'open' THEN p_new_status::text IN ('matching', 'donor_response_received', 'donor_responses', 'hospital_coordination', 'fulfilled', 'cancelled', 'expired')
      WHEN 'matching' THEN p_new_status::text IN ('donor_response_received', 'donor_responses', 'hospital_coordination', 'fulfilled', 'cancelled', 'expired')
      WHEN 'donor_response_received' THEN p_new_status::text IN ('donor_responses', 'hospital_coordination', 'matching', 'fulfilled', 'cancelled', 'expired')
      WHEN 'donor_responses' THEN p_new_status::text IN ('hospital_coordination', 'matching', 'fulfilled', 'cancelled', 'expired')
      WHEN 'hospital_coordination' THEN p_new_status::text IN ('fulfilled', 'matching', 'cancelled', 'expired')
      ELSE false
    END;
  END IF;

  IF NOT v_allowed THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', format('Invalid lifecycle transition from %s to %s', v_req.status, p_new_status)
    );
  END IF;

  UPDATE public.blood_requests
  SET status = p_new_status,
      verification_status = CASE
        WHEN p_new_status::text IN ('matching', 'open', 'hospital_coordination', 'fulfilled') AND (v_is_admin OR v_is_hospital_member) THEN 'verified'
        WHEN p_new_status::text = 'rejected' THEN 'rejected'
        ELSE verification_status
      END,
      verified_by = CASE
        WHEN p_new_status::text IN ('matching', 'open', 'rejected') AND verified_by IS NULL AND (v_is_admin OR v_is_hospital_member) THEN auth.uid()
        ELSE verified_by
      END,
      verified_at = CASE
        WHEN p_new_status::text IN ('matching', 'open', 'rejected') AND verified_at IS NULL AND (v_is_admin OR v_is_hospital_member) THEN timezone('utc'::text, now())
        ELSE verified_at
      END,
      verified_hospital_id = CASE
        WHEN p_new_status::text IN ('matching', 'open', 'hospital_coordination', 'fulfilled')
             AND verified_hospital_id IS NULL
             AND (v_is_admin OR v_is_hospital_member)
             AND v_verifying_org.id IS NOT NULL
          THEN v_verifying_org.id
        ELSE verified_hospital_id
      END,
      verified_hospital_name = CASE
        WHEN p_new_status::text IN ('matching', 'open', 'hospital_coordination', 'fulfilled')
             AND verified_hospital_name IS NULL
             AND (v_is_admin OR v_is_hospital_member)
             AND v_verifying_org.id IS NOT NULL
          THEN v_verifying_org.name
        ELSE verified_hospital_name
      END,
      verified_hospital_address = CASE
        WHEN p_new_status::text IN ('matching', 'open', 'hospital_coordination', 'fulfilled')
             AND verified_hospital_address IS NULL
             AND (v_is_admin OR v_is_hospital_member)
             AND v_verifying_org.id IS NOT NULL
          THEN concat_ws(', ', NULLIF(v_verifying_org.address, ''), NULLIF(v_verifying_org.city, ''), NULLIF(v_verifying_org.state, ''))
        ELSE verified_hospital_address
      END,
      hospital_id = COALESCE(hospital_id, v_verifying_org.id),
      units_fulfilled = COALESCE(p_units_fulfilled, units_fulfilled),
      updated_at = timezone('utc'::text, now())
  WHERE id = p_request_id;

  IF to_regclass('public.request_status_history') IS NOT NULL THEN
    INSERT INTO public.request_status_history (
      request_id, from_status, to_status, changed_by, changed_by_role, reason
    )
    VALUES (
      p_request_id, v_req.status, p_new_status, auth.uid(), v_caller_role, p_reason
    );
  END IF;

  IF v_req.requester_id <> auth.uid() THEN
    INSERT INTO public.notifications (user_id, type, title, message, link, metadata)
    VALUES (
      v_req.requester_id,
      'request_update',
      format('Request %s Updated: %s', v_req.request_code, replace(p_new_status::text, '_', ' ')),
      COALESCE(NULLIF(trim(COALESCE(p_reason, '')), ''), format('Status changed from %s to %s.', v_req.status, p_new_status)),
      format('/patient/requests/%s', v_req.id),
      jsonb_build_object(
        'request_id', v_req.id,
        'from', v_req.status,
        'to', p_new_status,
        'verified_hospital_id', v_verifying_org.id,
        'verified_hospital_name', v_verifying_org.name
      )
    );
  END IF;

  IF NOT v_is_hospital_member AND v_req.hospital_id IS NOT NULL THEN
    FOR v_member IN
      SELECT om.user_id FROM public.organization_members om
      WHERE om.organization_id = v_req.hospital_id AND om.is_active = true AND om.user_id <> auth.uid()
    LOOP
      INSERT INTO public.notifications (user_id, type, title, message, link, metadata)
      VALUES (
        v_member.user_id,
        'request_update',
        format('Request %s Updated: %s', v_req.request_code, replace(p_new_status::text, '_', ' ')),
        COALESCE(NULLIF(trim(COALESCE(p_reason, '')), ''), format('Status changed from %s to %s.', v_req.status, p_new_status)),
        format('/hospital/requests/%s', v_req.id),
        jsonb_build_object('request_id', v_req.id, 'from', v_req.status, 'to', p_new_status)
      );
    END LOOP;
  END IF;

  IF NOT v_is_admin THEN
    FOR v_admin IN
      SELECT id FROM public.profiles WHERE role = 'admin' AND is_active = true AND id <> auth.uid()
    LOOP
      INSERT INTO public.notifications (user_id, type, title, message, link, metadata)
      VALUES (
        v_admin.id,
        'request_update',
        format('Request %s -> %s', v_req.request_code, replace(p_new_status::text, '_', ' ')),
        COALESCE(NULLIF(trim(COALESCE(p_reason, '')), ''), format('Status updated from %s to %s.', v_req.status, p_new_status)),
        '/admin/dashboard',
        jsonb_build_object('request_id', v_req.id, 'from', v_req.status, 'to', p_new_status)
      );
    END LOOP;
  END IF;

  IF p_new_status::text IN ('matching', 'open') AND (v_is_admin OR v_is_hospital_member) THEN
    v_newly_matched := public.match_and_notify_eligible_donors(p_request_id, 20);
  END IF;

  INSERT INTO public.audit_logs (actor_id, action, resource_type, resource_id, details)
  VALUES (
    auth.uid(),
    'REQUEST_STATUS_TRANSITIONED',
    'blood_request',
    p_request_id,
    jsonb_build_object(
      'from', v_req.status,
      'to', p_new_status,
      'reason', p_reason,
      'verified_hospital_id', v_verifying_org.id,
      'verified_hospital_name', v_verifying_org.name,
      'newly_matched_donors', v_newly_matched
    )
  );

  RETURN jsonb_build_object(
    'success', true,
    'request_id', p_request_id,
    'status', p_new_status,
    'verified_hospital_id', v_verifying_org.id,
    'verified_hospital_name', v_verifying_org.name,
    'newly_matched_donors', v_newly_matched
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

REVOKE EXECUTE ON FUNCTION public.transition_blood_request_status(UUID, request_status, TEXT, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.transition_blood_request_status(UUID, request_status, TEXT, INTEGER) TO authenticated;
