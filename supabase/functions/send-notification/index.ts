// Supabase Edge Function: send-notification
// Logs in-app notification with caller authentication and role verification

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const ALLOWED_STAFF_ROLES = new Set([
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

    const { userId, type, title, message, link, metadata } = await req.json();

    if (!userId || !title || !message) {
      return new Response(JSON.stringify({ error: 'userId, title, and message are required' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Users can only notify themselves unless they are staff or admin
    if (userId !== userData.user.id) {
      const { data: callerProfile, error: profileErr } = await supabaseClient
        .from('profiles')
        .select('role')
        .eq('id', userData.user.id)
        .single();

      if (profileErr || !callerProfile || !ALLOWED_STAFF_ROLES.has(callerProfile.role)) {
        return new Response(JSON.stringify({ error: 'Forbidden: cannot send notifications to other users' }), {
          status: 403,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
    }

    const { data, error } = await supabaseClient
      .from('notifications')
      .insert({
        user_id: userId,
        type: type || 'system',
        title,
        message,
        link: link || null,
        metadata: metadata || {},
        is_read: false,
      })
      .select()
      .single();

    if (error) throw error;

    return new Response(JSON.stringify({ success: true, notification: data }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (error) {
    return new Response(JSON.stringify({ error: (error as Error).message }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
