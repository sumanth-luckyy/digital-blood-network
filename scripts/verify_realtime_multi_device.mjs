/**
 * BloodLink — Real-Time Multi-Device Synchronization Verification Script
 *
 * Simulates 4 independent authenticated devices (Patient, Admin, Hospital, Donor)
 * plus an optional Unauthorized User to verify RLS isolation:
 *   1. Patient on Device A creates a blood request
 *   2. Admin on Device B receives it automatically (Realtime INSERT)
 *   3. Relevant Hospital on Device C receives it automatically (Realtime INSERT)
 *   4. Eligible Donor on Device D receives matching notification (Realtime INSERT)
 *   5. Hospital updates the request status -> Patient Device A receives UPDATE
 *   6. Admin updates coordination status -> Patient Device A receives UPDATE
 *   7. Unauthorized user cannot read private request
 */

import { createRequire } from 'node:module';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const require = createRequire(resolve(process.cwd(), 'apps/web/package.json'));
const { createClient } = require('@supabase/supabase-js');

function loadEnvFile(relPath) {
  const envPath = resolve(process.cwd(), relPath);
  if (!existsSync(envPath)) return {};
  const out = {};
  for (const line of readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const m = trimmed.match(/^([A-Za-z0-9_]+)=(.*)$/);
    if (m) out[m[1]] = m[2].trim();
  }
  return out;
}

const webEnv = loadEnvFile('apps/web/.env');
const testLocalEnv = loadEnvFile('.env.test.local');
const getEnv = (key) => process.env[key] || testLocalEnv[key] || webEnv[key];

const SUPABASE_URL = getEnv('SUPABASE_URL') || getEnv('VITE_SUPABASE_URL');
const SUPABASE_ANON_KEY = getEnv('SUPABASE_ANON_KEY') || getEnv('VITE_SUPABASE_ANON_KEY');

if (process.env.NODE_ENV === 'production' || getEnv('ALLOW_E2E_WRITE') !== 'true') {
  console.error('Safety guard: set ALLOW_E2E_WRITE=true (and never NODE_ENV=production) in an isolated test environment to run E2E writes.');
  process.exit(2);
}

const required = [
  'TEST_PATIENT_EMAIL',
  'TEST_PATIENT_PASSWORD',
  'TEST_ADMIN_EMAIL',
  'TEST_ADMIN_PASSWORD',
  'TEST_HOSPITAL_EMAIL',
  'TEST_HOSPITAL_PASSWORD',
  'TEST_DONOR_EMAIL',
  'TEST_DONOR_PASSWORD',
  'TEST_HOSPITAL_ORG_ID',
];

const missing = required.filter((k) => !getEnv(k));
if (!SUPABASE_URL || !SUPABASE_ANON_KEY || missing.length > 0) {
  console.error('Missing required test environment variables:');
  if (!SUPABASE_URL) console.error(' - SUPABASE_URL / VITE_SUPABASE_URL');
  if (!SUPABASE_ANON_KEY) console.error(' - SUPABASE_ANON_KEY / VITE_SUPABASE_ANON_KEY');
  for (const k of missing) console.error(` - ${k}`);
  process.exit(2);
}

async function signInDevice(name, email, password) {
  const client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error || !data.session || !data.user) {
    throw new Error(`[${name}] Sign-in failed: ${error?.message || 'No session'}`);
  }
  await client.realtime.setAuth(data.session.access_token);
  return { client, user: data.user };
}

function subscribe(client, name, table, bucket) {
  return new Promise((resolvePromise, rejectPromise) => {
    const ch = client
      .channel(name)
      .on('postgres_changes', { event: '*', schema: 'public', table }, (p) => bucket.push(p))
      .subscribe((status, err) => {
        if (status === 'SUBSCRIBED') resolvePromise(ch);
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          rejectPromise(new Error(`Realtime ${name} error: ${status} ${err?.message || ''}`));
        }
      });
  });
}

function waitFor(events, predicate, label, timeoutMs = 15000) {
  return new Promise((resolvePromise, rejectPromise) => {
    const start = Date.now();
    const timer = setInterval(() => {
      const hit = events.find(predicate);
      if (hit) {
        clearInterval(timer);
        resolvePromise(hit);
      } else if (Date.now() - start > timeoutMs) {
        clearInterval(timer);
        rejectPromise(new Error(`Timed out waiting for ${label}`));
      }
    }, 100);
  });
}

async function main() {
  const patient = await signInDevice('Device A (Patient)', getEnv('TEST_PATIENT_EMAIL'), getEnv('TEST_PATIENT_PASSWORD'));
  const admin = await signInDevice('Device B (Admin)', getEnv('TEST_ADMIN_EMAIL'), getEnv('TEST_ADMIN_PASSWORD'));
  const hospital = await signInDevice('Device C (Hospital)', getEnv('TEST_HOSPITAL_EMAIL'), getEnv('TEST_HOSPITAL_PASSWORD'));
  const donor = await signInDevice('Device D (Donor)', getEnv('TEST_DONOR_EMAIL'), getEnv('TEST_DONOR_PASSWORD'));

  const adminReqs = [];
  const hospReqs = [];
  const donorMatches = [];
  const donorNotifs = [];
  const patientReqs = [];

  const channels = await Promise.all([
    subscribe(admin.client, 'md-admin-req', 'blood_requests', adminReqs),
    subscribe(hospital.client, 'md-hosp-req', 'blood_requests', hospReqs),
    subscribe(donor.client, 'md-donor-match', 'donor_matches', donorMatches),
    subscribe(donor.client, 'md-donor-notif', 'notifications', donorNotifs),
    subscribe(patient.client, 'md-patient-req', 'blood_requests', patientReqs),
  ]);

  let createdReqId = null;

  try {
    const { data: createRes, error: createErr } = await patient.client.rpc('create_verified_blood_request', {
      p_patient_name: 'Multi-Device E2E Patient',
      p_hospital_id: getEnv('TEST_HOSPITAL_ORG_ID'),
      p_blood_group: 'O+',
      p_blood_component: 'Whole Blood',
      p_units_needed: 1,
      p_urgency: 'critical',
      p_needed_by: new Date(Date.now() + 12 * 3600 * 1000).toISOString(),
      p_city: 'Hyderabad',
      p_state: 'Telangana',
      p_contact_phone: '+91-9000000000',
      p_hospital_room_or_doctor: 'ICU-2 / Dr. Test',
      p_medical_notes: 'Controlled multi-device realtime test',
    });

    if (createErr || !createRes?.success) {
      throw new Error(`Patient request creation failed: ${createErr?.message || createRes?.error}`);
    }
    const reqId = createRes.request_id;
    createdReqId = reqId;
    console.log(`1. PASS: Device A (Patient) created ${createRes.request_code} (${reqId})`);

    await waitFor(adminReqs, (e) => e.eventType === 'INSERT' && e.new?.id === reqId, 'Device B Admin INSERT');
    console.log('2. PASS: Device B (Admin) received request automatically');

    await waitFor(hospReqs, (e) => e.eventType === 'INSERT' && e.new?.id === reqId, 'Device C Hospital INSERT');
    console.log('3. PASS: Device C (Hospital) received request automatically');

    await waitFor(donorMatches, (e) => e.eventType === 'INSERT' && e.new?.request_id === reqId, 'Device D Donor match');
    await waitFor(donorNotifs, (e) => e.eventType === 'INSERT' && e.new?.type === 'match_invite', 'Device D Donor notification');
    console.log('4. PASS: Device D (Donor) received matching notification');

    const { data: hospRes, error: hospErr } = await hospital.client.rpc('transition_blood_request_status', {
      p_request_id: reqId,
      p_new_status: 'matching',
      p_reason: 'Hospital clinical review approved',
    });
    if (hospErr || !hospRes?.success) throw new Error(hospErr?.message || hospRes?.error);
    await waitFor(patientReqs, (e) => e.eventType === 'UPDATE' && e.new?.id === reqId && e.new?.status === 'matching', 'Patient UPDATE (matching)');
    console.log('5-6. PASS: Hospital status update received on Device A (Patient)');

    const { data: adminRes, error: adminErr } = await admin.client.rpc('transition_blood_request_status', {
      p_request_id: reqId,
      p_new_status: 'hospital_coordination',
      p_reason: 'Admin coordination update',
    });
    if (adminErr || !adminRes?.success) throw new Error(adminErr?.message || adminRes?.error);
    await waitFor(patientReqs, (e) => e.eventType === 'UPDATE' && e.new?.id === reqId && e.new?.status === 'hospital_coordination', 'Patient UPDATE (coordination)');
    console.log('7-8. PASS: Admin coordination update received on Device A (Patient)');

    const { data: historyRows, error: histErr } = await admin.client
      .from('request_status_history')
      .select('from_status, to_status')
      .eq('request_id', reqId);
    if (histErr) {
      console.warn(`9. WARN: request_status_history query returned: ${histErr.message}`);
    } else if (!historyRows || historyRows.length < 2) {
      throw new Error(`Expected >= 2 request_status_history entries, got ${historyRows?.length ?? 0}`);
    } else {
      console.log(`9. PASS: Request status history recorded (${historyRows.length} entries)`);
    }

    if (getEnv('TEST_UNAUTH_EMAIL') && getEnv('TEST_UNAUTH_PASSWORD')) {
      const unauth = await signInDevice('Unauthorized Device', getEnv('TEST_UNAUTH_EMAIL'), getEnv('TEST_UNAUTH_PASSWORD'));
      const { data: leak } = await unauth.client.from('blood_requests').select('id').eq('id', reqId);
      if (leak && leak.length > 0) throw new Error('RLS violation: unauthorized user read private request');
      console.log('10. PASS: Unauthorized user blocked by RLS');
    }
  } finally {
    if (createdReqId) {
      try {
        await patient.client.rpc('transition_blood_request_status', {
          p_request_id: createdReqId,
          p_new_status: 'cancelled',
          p_reason: 'Automated E2E test cleanup',
        });
      } catch {
        // Ignore cleanup errors if already terminal
      }
    }
    for (const ch of channels) await ch.unsubscribe();
  }
}

main().catch((err) => {
  console.error('Multi-device E2E failed:', err.message);
  process.exit(1);
});
