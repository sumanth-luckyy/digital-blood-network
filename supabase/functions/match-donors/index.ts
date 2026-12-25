// Supabase Edge Function: match-donors
// Dispatches explainable donor matching with clinical compatibility, consent,
// cooldown interval, and distance filtering.

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const RBC_COMPATIBILITY: Record<string, string[]> = {
  'O-': ['O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+'],
  'O+': ['O+', 'A+', 'B+', 'AB+'],
  'A-': ['A-', 'A+', 'AB-', 'AB+'],
  'A+': ['A+', 'AB+'],
  'B-': ['B-', 'B+', 'AB-', 'AB+'],
  'B+': ['B+', 'AB+'],
  'AB-': ['AB-', 'AB+'],
  'AB+': ['AB+'],
};

const PLASMA_COMPATIBILITY: Record<string, string[]> = {
  'AB+': ['AB+', 'AB-', 'A+', 'A-', 'B+', 'B-', 'O+', 'O-'],
  'AB-': ['AB+', 'AB-', 'A+', 'A-', 'B+', 'B-', 'O+', 'O-'],
  'A+': ['A+', 'A-', 'O+', 'O-'],
  'A-': ['A+', 'A-', 'O+', 'O-'],
  'B+': ['B+', 'B-', 'O+', 'O-'],
  'B-': ['B+', 'B-', 'O+', 'O-'],
  'O+': ['O+', 'O-'],
  'O-': ['O+', 'O-'],
};

const MIN_DONATION_INTERVAL_DAYS: Record<string, number> = {
  'Whole Blood': 56,
  'Red Blood Cells': 112,
  'Platelets': 7,
  'Fresh Frozen Plasma': 28,
  'Cryoprecipitate': 28,
};

const ALLOWED_STAFF_ROLES = new Set([
  'hospital',
  'hospital_staff',
  'blood_bank',
  'blood_bank_staff',
  'admin',
]);

function isClinicallyCompatible(donorGroup: string, recipientGroup: string, component: string): boolean {
  if (component === 'Fresh Frozen Plasma') {
    return (PLASMA_COMPATIBILITY[donorGroup] ?? []).includes(recipientGroup);
  }
  return (RBC_COMPATIBILITY[donorGroup] ?? []).includes(recipientGroup);
}

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371.0;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 100) / 100;
}

function checkIntervalEligibility(lastDonationDate: string | null, component: string): { eligible: boolean; message: string } {
  if (!lastDonationDate) {
    return { eligible: true, message: 'No previous donation recorded within cooldown window' };
  }
  const parsed = new Date(`${lastDonationDate}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) {
    return { eligible: false, message: 'Invalid last donation date; requires manual clinical screening' };
  }
  const today = new Date();
  const daysSince = Math.floor((today.getTime() - parsed.getTime()) / (1000 * 60 * 60 * 24));
  const required = MIN_DONATION_INTERVAL_DAYS[component] ?? 56;
  if (daysSince < required) {
    return { eligible: false, message: `Ineligible: ${required - daysSince} days remaining` };
  }
  return { eligible: true, message: `Eligible: ${daysSince} days since last donation (min ${required})` };
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return new Response(JSON.stringify({ error: 'Missing Authorization header' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

    // Verify caller identity using the caller's JWT
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: userData, error: authError } = await userClient.auth.getUser();
    if (authError || !userData?.user) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const supabaseClient = createClient(supabaseUrl, serviceRoleKey);

    // Ensure caller has staff or admin privileges
    const { data: callerProfile, error: profileErr } = await supabaseClient
      .from('profiles')
      .select('role')
      .eq('id', userData.user.id)
      .single();

    if (profileErr || !callerProfile || !ALLOWED_STAFF_ROLES.has(callerProfile.role)) {
      return new Response(JSON.stringify({ error: 'Forbidden: staff or admin role required' }), {
        status: 403,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const { requestId, batchLimit = 5 } = await req.json();

    if (!requestId) {
      return new Response(JSON.stringify({ error: 'requestId is required' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const limit = Math.max(1, Math.min(50, Number(batchLimit) || 5));

    // 1. Fetch Request
    const { data: request, error: reqError } = await supabaseClient
      .from('blood_requests')
      .select('*')
      .eq('id', requestId)
      .single();

    if (reqError || !request) {
      return new Response(JSON.stringify({ error: 'Request not found' }), {
        status: 404,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (request.verification_status !== 'verified') {
      return new Response(
        JSON.stringify({ error: 'Request must be clinically verified before outreach' }),
        { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // 2. Fetch available consented donors
    const { data: donors, error: donorError } = await supabaseClient
      .from('donor_profiles')
      .select('id, user_id, blood_group, city, latitude, longitude, travel_radius_km, is_available, consent_emergency_alerts, total_donations, last_donation_date')
      .eq('is_available', true)
      .eq('consent_emergency_alerts', true);

    if (donorError) throw donorError;

    // 3. Hard clinical filter + 40/30/20/10 explainable scoring
    const rankedMatches = [];
    for (const d of donors || []) {
      if (!isClinicallyCompatible(d.blood_group, request.blood_group, request.blood_component)) {
        continue;
      }

      const interval = checkIntervalEligibility(d.last_donation_date, request.blood_component);
      if (!interval.eligible) {
        continue;
      }

      const radius = Number(d.travel_radius_km) || 25;
      let distanceKm: number | null = null;
      if (
        request.latitude != null &&
        request.longitude != null &&
        d.latitude != null &&
        d.longitude != null
      ) {
        distanceKm = haversineKm(request.latitude, request.longitude, d.latitude, d.longitude);
        if (distanceKm > radius) {
          continue;
        }
      }

      const compScore = d.blood_group === request.blood_group ? 40.0 : 35.0;
      const proxScore =
        distanceKm !== null
          ? Math.max(5.0, Math.round(30.0 * Math.max(0, 1 - distanceKm / Math.max(radius, 1)) * 10) / 10)
          : 15.0;
      const eligScore = 20.0;
      const totalDonations = Number(d.total_donations) || 0;
      const histScore = Math.min(10.0, Math.round((2.0 + Math.min(totalDonations, 8)) * 10) / 10);
      const totalScore = Math.round((compScore + proxScore + eligScore + histScore) * 10) / 10;

      rankedMatches.push({
        request_id: requestId,
        donor_id: d.id,
        match_score: totalScore,
        match_reasons: [
          {
            factor: 'Clinical Compatibility',
            points: compScore,
            max: 40,
            details:
              d.blood_group === request.blood_group
                ? `Exact blood group match (${d.blood_group})`
                : `Clinically compatible (${d.blood_group} for ${request.blood_group} ${request.blood_component})`,
          },
          {
            factor: 'Proximity',
            points: proxScore,
            max: 30,
            details:
              distanceKm !== null
                ? `Distance ~${distanceKm} km (within ${radius} km limit)`
                : 'City match without exact GPS coordinates',
          },
          {
            factor: 'Interval Eligibility',
            points: eligScore,
            max: 20,
            details: interval.message,
          },
          {
            factor: 'History & Experience',
            points: histScore,
            max: 10,
            details: `${totalDonations} verified successful prior donations`,
          },
        ],
        distance_km: distanceKm,
        outreach_status: 'sent',
        outreach_batch: 1,
        sent_at: new Date().toISOString(),
      });
    }

    rankedMatches.sort(
      (a, b) =>
        b.match_score - a.match_score ||
        (a.distance_km ?? 999) - (b.distance_km ?? 999)
    );

    const matches = rankedMatches.slice(0, limit);

    if (matches.length > 0) {
      const { error: upsertErr } = await supabaseClient
        .from('donor_matches')
        .upsert(matches, { onConflict: 'request_id,donor_id' });
      if (upsertErr) throw upsertErr;

      await supabaseClient
        .from('blood_requests')
        .update({ status: 'matching', updated_at: new Date().toISOString() })
        .eq('id', requestId);
    }

    return new Response(
      JSON.stringify({
        success: true,
        evaluatedCount: (donors || []).length,
        matchedCount: matches.length,
      }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (error) {
    return new Response(JSON.stringify({ error: (error as Error).message }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
