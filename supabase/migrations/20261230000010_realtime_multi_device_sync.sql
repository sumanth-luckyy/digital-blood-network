-- ==============================================================================
-- BloodLink — Real-Time Multi-Device Blood Request Synchronization
-- Migration: 20261230000010_realtime_multi_device_sync.sql
--
-- Additive, idempotent, non-destructive migration (do NOT apply automatically).
-- Audited against 20261001000000_initial_schema.sql and BloodLink 2.0 schema:
--   1. REPLICA IDENTITY FULL & supabase_realtime publication on blood_requests,
--      donor_matches, notifications, and request_status_history (if present).
--   2. Medically reviewed blood compatibility helper & rule-based
--      match_and_notify_eligible_donors() SECURITY DEFINER function.
--   3. Hardened create_verified_blood_request() notifying Admins, assigned
--      verified Hospital staff, and eligible matching Donors.
--   4. Hardened transition_blood_request_status() synchronizing Patient,
--      Hospital, Admin, and Donors with status history & audit logs.
-- ==============================================================================

-- 1. Full row identity for authenticated RLS-scoped Realtime delivery
ALTER TABLE public.blood_requests REPLICA IDENTITY FULL;
ALTER TABLE public.donor_matches REPLICA IDENTITY FULL;
ALTER TABLE public.notifications REPLICA IDENTITY FULL;

DO $$
BEGIN
  IF to_regclass('public.request_status_history') IS NOT NULL THEN
    EXECUTE 'ALTER TABLE public.request_status_history REPLICA IDENTITY FULL';
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.blood_requests;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.donor_matches;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
    IF to_regclass('public.request_status_history') IS NOT NULL THEN
      BEGIN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.request_status_history;
      EXCEPTION WHEN duplicate_object THEN NULL;
      END;
    END IF;
  END IF;
END $$;

-- 2. Medically reviewed blood compatibility helper (RBC & Plasma)
CREATE OR REPLACE FUNCTION public.is_donor_blood_compatible(
  p_donor_group blood_group_type,
  p_recipient_group blood_group_type,
  p_component blood_component_type
)
RETURNS BOOLEAN AS $$
BEGIN
  IF p_component = 'Fresh Frozen Plasma' THEN
    RETURN CASE p_donor_group::text
      WHEN 'AB+' THEN p_recipient_group::text IN ('AB+', 'AB-', 'A+', 'A-', 'B+', 'B-', 'O+', 'O-')
      WHEN 'AB-' THEN p_recipient_group::text IN ('AB+', 'AB-', 'A+', 'A-', 'B+', 'B-', 'O+', 'O-')
      WHEN 'A+' THEN p_recipient_group::text IN ('A+', 'A-', 'O+', 'O-')
      WHEN 'A-' THEN p_recipient_group::text IN ('A+', 'A-', 'O+', 'O-')
      WHEN 'B+' THEN p_recipient_group::text IN ('B+', 'B-', 'O+', 'O-')
      WHEN 'B-' THEN p_recipient_group::text IN ('B+', 'B-', 'O+', 'O-')
      WHEN 'O+' THEN p_recipient_group::text IN ('O+', 'O-')
      WHEN 'O-' THEN p_recipient_group::text IN ('O+', 'O-')
      ELSE false
    END;
  END IF;

  RETURN CASE p_donor_group::text
    WHEN 'O-' THEN true
    WHEN 'O+' THEN p_recipient_group::text IN ('O+', 'A+', 'B+', 'AB+')
    WHEN 'A-' THEN p_recipient_group::text IN ('A-', 'A+', 'AB-', 'AB+')
    WHEN 'A+' THEN p_recipient_group::text IN ('A+', 'AB+')
    WHEN 'B-' THEN p_recipient_group::text IN ('B-', 'B+', 'AB-', 'AB+')
    WHEN 'B+' THEN p_recipient_group::text IN ('B+', 'AB+')
    WHEN 'AB-' THEN p_recipient_group::text IN ('AB-', 'AB+')
    WHEN 'AB+' THEN p_recipient_group::text IN ('AB+')
    ELSE false
  END;
END;
$$ LANGUAGE plpgsql IMMUTABLE SET search_path = public;

-- 3. Rule-based eligible donor matching & notification dispatcher
CREATE OR REPLACE FUNCTION public.match_and_notify_eligible_donors(
  p_request_id UUID,
  p_limit INTEGER DEFAULT 20
)
RETURNS INTEGER AS $$
DECLARE
  v_req public.blood_requests%ROWTYPE;
  v_donor RECORD;
  v_dist_km NUMERIC(6,2);
  v_compat_score NUMERIC(5,2);
  v_prox_score NUMERIC(5,2);
  v_elig_score NUMERIC(5,2);
  v_hist_score NUMERIC(5,2);
  v_total_score NUMERIC(5,2);
  v_reasons JSONB;
  v_inserted_id UUID;
  v_count INTEGER := 0;
  v_safe_limit INTEGER := GREATEST(1, LEAST(50, COALESCE(p_limit, 20)));
BEGIN
  SELECT * INTO v_req
  FROM public.blood_requests
  WHERE id = p_request_id;

  IF NOT FOUND THEN
    RETURN 0;
  END IF;

  IF v_req.status::text IN ('fulfilled', 'cancelled', 'expired', 'rejected') OR v_req.needed_by < now() THEN
    RETURN 0;
  END IF;

  FOR v_donor IN
    SELECT
      dp.id AS donor_id,
      dp.user_id,
      dp.blood_group,
      dp.city,
      dp.latitude,
      dp.longitude,
      dp.travel_radius_km,
      dp.last_donation_date,
      dp.total_donations
    FROM public.donor_profiles dp
    JOIN public.profiles p ON p.id = dp.user_id
    WHERE p.is_active = true
      AND dp.is_available = true
      AND dp.consent_emergency_alerts = true
      AND (dp.next_eligible_date IS NULL OR dp.next_eligible_date <= CURRENT_DATE)
      AND (
        NULLIF(to_jsonb(dp)->>'medical_deferral_until', '') IS NULL
        OR (to_jsonb(dp)->>'medical_deferral_until')::date <= CURRENT_DATE
      )
      AND dp.user_id <> v_req.requester_id
      AND public.is_donor_blood_compatible(dp.blood_group, v_req.blood_group, v_req.blood_component)
    ORDER BY
      (dp.blood_group = v_req.blood_group) DESC,
      (lower(COALESCE(dp.city, '')) = lower(COALESCE(v_req.city, ''))) DESC,
      dp.total_donations DESC
    LIMIT v_safe_limit * 2
  LOOP
    EXIT WHEN v_count >= v_safe_limit;

    IF v_req.latitude IS NOT NULL AND v_req.longitude IS NOT NULL
       AND v_donor.latitude IS NOT NULL AND v_donor.longitude IS NOT NULL THEN
      v_dist_km := ROUND((
        6371.0 * 2.0 * asin(sqrt(
          power(sin(radians(v_donor.latitude - v_req.latitude) / 2.0), 2) +
          cos(radians(v_req.latitude)) * cos(radians(v_donor.latitude)) *
          power(sin(radians(v_donor.longitude - v_req.longitude) / 2.0), 2)
        ))
      )::numeric, 2);

      IF v_dist_km > COALESCE(v_donor.travel_radius_km, 25) THEN
        CONTINUE;
      END IF;
    ELSE
      v_dist_km := NULL;
    END IF;

    v_compat_score := CASE WHEN v_donor.blood_group = v_req.blood_group THEN 40 ELSE 32 END;
    v_prox_score := CASE
      WHEN v_dist_km IS NOT NULL THEN GREATEST(5, 30 - ROUND((v_dist_km / GREATEST(1, COALESCE(v_donor.travel_radius_km, 25))) * 25))
      WHEN lower(COALESCE(v_donor.city, '')) = lower(COALESCE(v_req.city, '')) THEN 22
      ELSE 12
    END;
    v_elig_score := 20;
    v_hist_score := LEAST(10, 4 + COALESCE(v_donor.total_donations, 0));
    v_total_score := LEAST(100, v_compat_score + v_prox_score + v_elig_score + v_hist_score);

    v_reasons := jsonb_build_array(
      jsonb_build_object(
        'factor', 'Blood Compatibility',
        'score', v_compat_score,
        'details', format('%s compatible with %s (%s)', v_donor.blood_group, v_req.blood_group, v_req.blood_component)
      ),
      jsonb_build_object(
        'factor', 'Proximity',
        'score', v_prox_score,
        'details', CASE
          WHEN v_dist_km IS NOT NULL THEN format('~%s km from %s', v_dist_km, v_req.hospital_name)
          WHEN lower(COALESCE(v_donor.city, '')) = lower(COALESCE(v_req.city, '')) THEN format('Same city (%s)', v_req.city)
          ELSE 'Regional availability'
        END
      ),
      jsonb_build_object(
        'factor', 'Interval Eligibility',
        'score', v_elig_score,
        'details', 'Eligible by donation interval & active status'
      )
    );

    INSERT INTO public.donor_matches (
      request_id, donor_id, match_score, match_reasons, distance_km,
      outreach_status, outreach_batch, sent_at
    )
    VALUES (
      v_req.id, v_donor.donor_id, v_total_score, v_reasons, v_dist_km,
      'sent', 1, timezone('utc'::text, now())
    )
    ON CONFLICT (request_id, donor_id) DO NOTHING
    RETURNING id INTO v_inserted_id;

    IF v_inserted_id IS NOT NULL THEN
      v_count := v_count + 1;

      INSERT INTO public.notifications (
        user_id, type, title, message, link, metadata
      )
      VALUES (
        v_donor.user_id,
        'match_invite',
        format('Emergency %s Request: %s', v_req.blood_group, v_req.hospital_name),
        format(
          '%s unit(s) of %s needed (%s urgency) at %s, %s. Ref: %s.',
          v_req.units_needed, v_req.blood_component, upper(v_req.urgency::text),
          v_req.hospital_name, v_req.city, v_req.request_code
        ),
        '/donor/invitations',
        jsonb_build_object('request_id', v_req.id, 'request_code', v_req.request_code, 'match_id', v_inserted_id)
      );
    END IF;
  END LOOP;

  RETURN v_count;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

REVOKE EXECUTE ON FUNCTION public.match_and_notify_eligible_donors(UUID, INTEGER) FROM PUBLIC, anon, authenticated;

-- 4. Verified blood request creation RPC (notifies Admin, Hospital, and eligible Donors)
CREATE OR REPLACE FUNCTION public.create_verified_blood_request(
  p_patient_name TEXT,
  p_hospital_id UUID,
  p_blood_group blood_group_type,
  p_blood_component blood_component_type,
  p_units_needed INTEGER,
  p_urgency request_urgency,
  p_needed_by TIMESTAMPTZ,
  p_city TEXT,
  p_state TEXT,
  p_contact_phone TEXT,
  p_area TEXT DEFAULT NULL,
  p_hospital_room_or_doctor TEXT DEFAULT NULL,
  p_medical_notes TEXT DEFAULT NULL
)
RETURNS JSONB AS $$
DECLARE
  v_hospital public.organizations%ROWTYPE;
  v_request_id UUID;
  v_request_code TEXT;
  v_profile_active BOOLEAN;
  v_admin RECORD;
  v_member RECORD;
  v_matched_count INTEGER := 0;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Authentication required');
  END IF;

  SELECT is_active INTO v_profile_active FROM public.profiles WHERE id = auth.uid();
  IF COALESCE(v_profile_active, false) = false THEN
    RETURN jsonb_build_object('success', false, 'error', 'Account is suspended or inactive');
  END IF;

  IF p_units_needed IS NULL OR p_units_needed <= 0 OR p_units_needed > 50 THEN
    RETURN jsonb_build_object('success', false, 'error', 'Units needed must be between 1 and 50');
  END IF;

  IF p_needed_by IS NULL OR p_needed_by <= now() THEN
    RETURN jsonb_build_object('success', false, 'error', 'Required-by timestamp must be in the future');
  END IF;

  SELECT * INTO v_hospital
  FROM public.organizations
  WHERE id = p_hospital_id
    AND type = 'hospital'
    AND verification_status = 'verified';

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Selected hospital is not verified or does not exist');
  END IF;

  v_request_code := 'BL-' || to_char(timezone('utc'::text, now()), 'YYYYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));

  INSERT INTO public.blood_requests (
    request_code, requester_id, patient_name, hospital_id, hospital_name,
    blood_group, blood_component, units_needed, units_fulfilled, urgency, needed_by,
    city, state, area, latitude, longitude,
    hospital_room_or_doctor, contact_phone, medical_notes,
    verification_status, status, is_demo_data
  )
  VALUES (
    v_request_code, auth.uid(), trim(p_patient_name), v_hospital.id, v_hospital.name,
    p_blood_group, p_blood_component, p_units_needed, 0, p_urgency, p_needed_by,
    trim(p_city), trim(p_state), NULLIF(trim(COALESCE(p_area, '')), ''), v_hospital.latitude, v_hospital.longitude,
    NULLIF(trim(COALESCE(p_hospital_room_or_doctor, '')), ''), trim(p_contact_phone), NULLIF(trim(COALESCE(p_medical_notes, '')), ''),
    'pending', 'submitted', false
  )
  RETURNING id INTO v_request_id;

  -- Notify active administrators
  FOR v_admin IN
    SELECT id FROM public.profiles
    WHERE role = 'admin' AND is_active = true AND id <> auth.uid()
  LOOP
    INSERT INTO public.notifications (user_id, type, title, message, link, metadata)
    VALUES (
      v_admin.id,
      'emergency_request',
      format('New %s Blood Request: %s', p_blood_group, v_request_code),
      format('%s unit(s) of %s (%s) requested at %s, %s.', p_units_needed, p_blood_component, upper(p_urgency::text), v_hospital.name, trim(p_city)),
      '/admin/dashboard',
      jsonb_build_object('request_id', v_request_id, 'request_code', v_request_code, 'hospital_id', v_hospital.id)
    );
  END LOOP;

  -- Notify active members of the assigned verified hospital
  FOR v_member IN
    SELECT om.user_id
    FROM public.organization_members om
    JOIN public.profiles p ON p.id = om.user_id
    WHERE om.organization_id = v_hospital.id
      AND om.is_active = true
      AND p.is_active = true
      AND om.user_id <> auth.uid()
  LOOP
    INSERT INTO public.notifications (user_id, type, title, message, link, metadata)
    VALUES (
      v_member.user_id,
      'emergency_request',
      format('Incoming %s Request: %s', p_blood_group, v_request_code),
      format('Patient %s needs %s unit(s) of %s (%s urgency). Clinical review required.', trim(p_patient_name), p_units_needed, p_blood_component, upper(p_urgency::text)),
      format('/hospital/requests/%s', v_request_id),
      jsonb_build_object('request_id', v_request_id, 'request_code', v_request_code, 'hospital_id', v_hospital.id)
    );
  END LOOP;

  -- Match and notify compatible eligible donors
  v_matched_count := public.match_and_notify_eligible_donors(v_request_id, 20);

  INSERT INTO public.audit_logs (actor_id, action, resource_type, resource_id, details)
  VALUES (
    auth.uid(),
    'BLOOD_REQUEST_CREATED',
    'blood_request',
    v_request_id,
    jsonb_build_object(
      'request_code', v_request_code,
      'hospital_id', v_hospital.id,
      'blood_group', p_blood_group,
      'units_needed', p_units_needed,
      'matched_donors_notified', v_matched_count
    )
  );

  RETURN jsonb_build_object(
    'success', true,
    'request_id', v_request_id,
    'request_code', v_request_code,
    'status', 'submitted',
    'matched_donors_notified', v_matched_count
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- 5. Enforced blood request status transition RPC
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
  SELECT EXISTS (
    SELECT 1
    FROM public.organization_members om
    JOIN public.organizations o ON o.id = om.organization_id
    WHERE om.organization_id = v_req.hospital_id
      AND om.user_id = auth.uid()
      AND om.is_active = true
      AND o.verification_status = 'verified'
  ) INTO v_is_hospital_member;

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

  -- Notify requester (Patient)
  IF v_req.requester_id <> auth.uid() THEN
    INSERT INTO public.notifications (user_id, type, title, message, link, metadata)
    VALUES (
      v_req.requester_id,
      'request_update',
      format('Request %s Updated: %s', v_req.request_code, replace(p_new_status::text, '_', ' ')),
      COALESCE(NULLIF(trim(COALESCE(p_reason, '')), ''), format('Status changed from %s to %s.', v_req.status, p_new_status)),
      format('/patient/requests/%s', v_req.id),
      jsonb_build_object('request_id', v_req.id, 'from', v_req.status, 'to', p_new_status)
    );
  END IF;

  -- Notify Hospital members if changed by Admin or Patient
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

  -- Notify Admins if changed by Hospital or Patient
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
    jsonb_build_object('from', v_req.status, 'to', p_new_status, 'reason', p_reason, 'newly_matched_donors', v_newly_matched)
  );

  RETURN jsonb_build_object('success', true, 'request_id', p_request_id, 'status', p_new_status, 'newly_matched_donors', v_newly_matched);
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

REVOKE EXECUTE ON FUNCTION public.create_verified_blood_request(TEXT, UUID, blood_group_type, blood_component_type, INTEGER, request_urgency, TIMESTAMPTZ, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_verified_blood_request(TEXT, UUID, blood_group_type, blood_component_type, INTEGER, request_urgency, TIMESTAMPTZ, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.transition_blood_request_status(UUID, request_status, TEXT, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.transition_blood_request_status(UUID, request_status, TEXT, INTEGER) TO authenticated;
