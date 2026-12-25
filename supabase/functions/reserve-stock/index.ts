// Supabase Edge Function: reserve-stock
// Executes atomic blood stock reservation with caller authorization and row-level locking

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const ALLOWED_ROLES = new Set([
  'hospital',
  'hospital_staff',
  'blood_bank',
  'blood_bank_staff',
  'admin',
]);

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

    const { data: callerProfile, error: profileErr } = await supabaseClient
      .from('profiles')
      .select('role')
      .eq('id', userData.user.id)
      .single();

    if (profileErr || !callerProfile || !ALLOWED_ROLES.has(callerProfile.role)) {
      return new Response(JSON.stringify({ error: 'Forbidden: staff or admin role required' }), {
        status: 403,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const { batchId, units, requestId } = await req.json();
    const numericUnits = Number(units);

    if (!batchId || !Number.isInteger(numericUnits) || numericUnits <= 0) {
      return new Response(JSON.stringify({ error: 'Valid batchId and positive integer units required' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Verify organization membership unless admin
    if (callerProfile.role !== 'admin') {
      const { data: batch, error: batchErr } = await supabaseClient
        .from('blood_stock')
        .select('organization_id')
        .eq('id', batchId)
        .single();

      if (batchErr || !batch) {
        return new Response(JSON.stringify({ error: 'Stock batch not found' }), {
          status: 404,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }

      const { data: membership } = await supabaseClient
        .from('organization_members')
        .select('id')
        .eq('organization_id', batch.organization_id)
        .eq('user_id', userData.user.id)
        .eq('is_active', true)
        .maybeSingle();

      if (!membership) {
        return new Response(JSON.stringify({ error: 'Forbidden: not a member of the owning organization' }), {
          status: 403,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
    }

    // Call atomic stored procedure with authenticated caller ID
    const { data, error } = await supabaseClient.rpc('reserve_stock_atomic', {
      p_batch_id: batchId,
      p_units: numericUnits,
      p_request_id: requestId || null,
      p_user_id: userData.user.id,
    });

    if (error) throw error;

    const statusCode = data?.success === false ? 409 : 200;
    return new Response(JSON.stringify(data), {
      status: statusCode,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (error) {
    return new Response(JSON.stringify({ error: (error as Error).message }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
