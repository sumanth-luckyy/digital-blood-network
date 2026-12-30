import { supabase, isSupabaseConfigured as rawConfigured } from './supabase';
import { appStorage } from './storage';
import {
  BloodRequest,
  DonorMatch,
  BloodStockBatch,
  BloodStockTransaction,
  NotificationItem,
  AuditLogItem,
  DonorProfile,
  Organization,
  VerificationStatus,
  UserProfile,
} from '../types';
import { requestDonorRanking } from './aiServiceClient';

const isSupabaseConfigured = rawConfigured && import.meta.env.MODE !== 'test';
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (value?: string): value is string => Boolean(value && UUID_REGEX.test(value));

/**
 * Event emitter for real-time reactivity across components
 */
type Listener = () => void;
const listeners: Set<Listener> = new Set();

export function subscribeToDataChanges(callback: Listener): () => void {
  listeners.add(callback);
  return () => {
    listeners.delete(callback);
  };
}

function notifyDataChanged() {
  listeners.forEach((fn) => {
    try {
      fn();
    } catch (e) {
      console.error('Error in data change listener', e);
    }
  });
}

export type RealtimeConnectionStatus = 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'error';

let activeChannel: ReturnType<typeof supabase.channel> | null = null;
let lastSyncedUser: UserProfile | null = null;
let realtimeStatus: RealtimeConnectionStatus = 'idle';
let reconnectAttempt = 0;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let syncDebounceTimer: ReturnType<typeof setTimeout> | null = null;
let syncInFlight: Promise<void> | null = null;
let resyncQueued = false;
let wasDisconnected = false;
let lifecycleListenersBound = false;
const recentEventKeys: Map<string, number> = new Map();
const realtimeStatusListeners: Set<(status: RealtimeConnectionStatus) => void> = new Set();

function setRealtimeStatus(next: RealtimeConnectionStatus) {
  if (realtimeStatus === next) return;
  realtimeStatus = next;
  realtimeStatusListeners.forEach((fn) => {
    try {
      fn(next);
    } catch (e) {
      console.error('Error in realtime status listener', e);
    }
  });
}

export function getRealtimeStatus(): RealtimeConnectionStatus {
  return realtimeStatus;
}

export function subscribeToRealtimeStatus(cb: (status: RealtimeConnectionStatus) => void): () => void {
  realtimeStatusListeners.add(cb);
  cb(realtimeStatus);
  return () => {
    realtimeStatusListeners.delete(cb);
  };
}

function scheduleRealtimeSync(payload?: {
  table?: string;
  eventType?: string;
  commit_timestamp?: string;
  new?: { id?: string };
  old?: { id?: string };
}) {
  const recordId = payload?.new?.id ?? payload?.old?.id ?? 'unknown';
  const eventKey = `${payload?.table ?? 'any'}:${payload?.eventType ?? 'any'}:${recordId}:${payload?.commit_timestamp ?? ''}`;
  const now = Date.now();
  const prevTs = recentEventKeys.get(eventKey);
  if (prevTs && now - prevTs < 500) {
    return;
  }
  recentEventKeys.set(eventKey, now);
  if (recentEventKeys.size > 100) {
    for (const [k, ts] of recentEventKeys.entries()) {
      if (now - ts > 5000) recentEventKeys.delete(k);
    }
  }

  if (syncDebounceTimer) clearTimeout(syncDebounceTimer);
  syncDebounceTimer = setTimeout(() => {
    syncDebounceTimer = null;
    void dataService.syncFromSupabase(lastSyncedUser);
  }, 120);
}

function clearReconnectTimer() {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
}

function teardownRealtimeChannel() {
  clearReconnectTimer();
  if (activeChannel) {
    const ch = activeChannel;
    activeChannel = null;
    void supabase.removeChannel(ch);
  }
}

function scheduleReconnect() {
  if (!isSupabaseConfigured || reconnectTimer) return;
  wasDisconnected = true;
  setRealtimeStatus('reconnecting');
  const delayMs = Math.min(15000, 1000 * Math.pow(2, Math.min(reconnectAttempt, 4)));
  reconnectAttempt += 1;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    teardownRealtimeChannel();
    ensureRealtimeSubscription();
  }, delayMs);
}

function bindLifecycleListeners() {
  if (lifecycleListenersBound || typeof window === 'undefined') return;
  lifecycleListenersBound = true;

  window.addEventListener('online', () => {
    if (!isSupabaseConfigured) return;
    teardownRealtimeChannel();
    ensureRealtimeSubscription();
    void dataService.syncFromSupabase(lastSyncedUser);
  });

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && isSupabaseConfigured) {
        if (realtimeStatus !== 'connected') {
          teardownRealtimeChannel();
          ensureRealtimeSubscription();
        }
        void dataService.syncFromSupabase(lastSyncedUser);
      }
    });
  }
}

function ensureRealtimeSubscription() {
  if (!isSupabaseConfigured || activeChannel) return;
  bindLifecycleListeners();
  setRealtimeStatus(reconnectAttempt > 0 ? 'reconnecting' : 'connecting');

  try {
    activeChannel = supabase
      .channel(`bloodlink-realtime-sync-${Date.now()}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'blood_requests' }, (payload) => {
        scheduleRealtimeSync(payload as any);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'blood_stock' }, (payload) => {
        scheduleRealtimeSync(payload as any);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'donor_matches' }, (payload) => {
        scheduleRealtimeSync(payload as any);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications' }, (payload) => {
        scheduleRealtimeSync(payload as any);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'request_status_history' }, (payload) => {
        scheduleRealtimeSync(payload as any);
      })
      .subscribe((status, err) => {
        if (status === 'SUBSCRIBED') {
          reconnectAttempt = 0;
          clearReconnectTimer();
          setRealtimeStatus('connected');
          if (wasDisconnected) {
            wasDisconnected = false;
            void dataService.syncFromSupabase(lastSyncedUser);
          }
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          console.warn('[Supabase Realtime] Channel issue:', status, err?.message);
          scheduleReconnect();
        } else if (status === 'CLOSED') {
          if (activeChannel) {
            scheduleReconnect();
          }
        }
      });
  } catch (err) {
    console.warn('[Supabase Realtime] Could not subscribe:', err);
    setRealtimeStatus('error');
    scheduleReconnect();
  }
}

export const dataService = {
  /**
   * Bind the authenticated user's JWT to Supabase Realtime and re-subscribe
   * so RLS-scoped realtime events reflect the active session immediately.
   */
  setRealtimeAuth(accessToken: string | null): void {
    if (!isSupabaseConfigured) return;
    try {
      if (accessToken) {
        void supabase.realtime.setAuth(accessToken);
      }
      teardownRealtimeChannel();
      ensureRealtimeSubscription();
    } catch (err) {
      console.warn('[Supabase Realtime] Failed to set auth:', err);
    }
  },

  /**
   * Sync initial data from Supabase if online (serialized to prevent concurrent races)
   */
  async syncFromSupabase(currentUser?: UserProfile | null): Promise<void> {
    if (currentUser !== undefined) {
      lastSyncedUser = currentUser;
    }
    if (!isSupabaseConfigured) return;

    if (syncInFlight) {
      resyncQueued = true;
      return syncInFlight;
    }

    syncInFlight = this._executeSyncFromSupabase(lastSyncedUser).finally(() => {
      syncInFlight = null;
      if (resyncQueued) {
        resyncQueued = false;
        void this.syncFromSupabase(lastSyncedUser);
      }
    });

    return syncInFlight;
  },

  async _executeSyncFromSupabase(currentUser?: UserProfile | null): Promise<void> {
    lastSyncedUser = currentUser !== undefined ? currentUser : lastSyncedUser;
    ensureRealtimeSubscription();

    // If running in local Dev Sandbox (non-UUID user or no Supabase session), do not clobber local sandbox fixtures
    if (import.meta.env.DEV && !isUuid(lastSyncedUser?.id)) {
      notifyDataChanged();
      return;
    }

    try {
      // 1. Fetch Blood Requests
      const { data: requests, error: reqErr } = await supabase
        .from('blood_requests')
        .select('*')
        .order('created_at', { ascending: false });

      if (!reqErr && requests) {
        appStorage.setRequests(requests as BloodRequest[]);
      }

      // 2. Fetch Blood Stock
      const { data: stock, error: stockErr } = await supabase
        .from('blood_stock')
        .select('*')
        .order('last_updated', { ascending: false });

      if (!stockErr && stock) {
        const mappedStock: BloodStockBatch[] = stock.map((s: any) => ({
          id: s.id,
          organization_id: s.organization_id,
          organization_name: s.organization_name,
          batch_number: s.batch_number,
          blood_group: s.blood_group,
          blood_component: s.blood_component,
          units_available: s.units_available,
          units_reserved: s.units_reserved,
          collected_date: s.collected_date,
          expiry_date: s.expiry_date,
          status: s.status,
          storage_location: s.storage_location,
          is_sample_data: s.is_sample_data ?? true,
          created_at: s.created_at,
          updated_at: s.last_updated || s.created_at,
        }));
        appStorage.setStock(mappedStock);
      }

      // 3. Fetch Matches
      const { data: matches, error: matchErr } = await supabase
        .from('donor_matches')
        .select('*')
        .order('created_at', { ascending: false });

      if (!matchErr && matches) {
        appStorage.setMatches(matches as DonorMatch[]);
      }

      // 4. Fetch Notifications
      const { data: notifs, error: notifErr } = await supabase
        .from('notifications')
        .select('*')
        .order('created_at', { ascending: false });

      if (!notifErr && notifs) {
        appStorage.setNotifications(notifs as NotificationItem[]);
      }

      // 5. Fetch Audit Logs
      const { data: logs, error: logErr } = await supabase
        .from('audit_logs')
        .select('*')
        .order('created_at', { ascending: false });

      if (!logErr && logs) {
        const mappedLogs: AuditLogItem[] = logs.map((l: any) => ({
          id: l.id,
          actor_name: l.details?.actor_name || l.actor_id || 'System User',
          action: l.action,
          resource_type: l.resource_type,
          resource_id: l.resource_id,
          details: l.details || {},
          created_at: l.created_at,
        }));
        appStorage.setAuditLogs(mappedLogs);
      }

      // 6. Fetch Organizations (Hospitals & Blood Banks)
      const { data: orgs, error: orgErr } = await supabase
        .from('organizations')
        .select('*');

      if (!orgErr && orgs) {
        appStorage.setOrganizations(orgs as Organization[]);
      }

      // 7. Fetch Donor Profiles
      const { data: donors, error: donorErr } = await supabase
        .from('donor_profiles')
        .select('*');

      if (!donorErr && donors) {
        const mappedDonors: DonorProfile[] = donors.map((d: any) => ({
          id: d.id,
          user_id: d.user_id,
          donor_name: 'Consented Donor',
          blood_group: d.blood_group,
          date_of_birth: d.date_of_birth,
          gender: d.gender,
          city: d.city,
          area: d.area,
          latitude: d.latitude,
          longitude: d.longitude,
          travel_radius_km: d.travel_radius_km || 25,
          is_available: d.is_available ?? true,
          consent_emergency_alerts: d.consent_emergency_alerts ?? true,
          consent_share_approx_location: d.consent_share_approx_location ?? true,
          last_donation_date: d.last_donation_date,
          next_eligible_date: d.next_eligible_date,
          total_donations: d.total_donations || 0,
          reward_points: d.reward_points || 0,
          badges: d.badges || [],
        }));
        appStorage.setDonors(mappedDonors);
      }
    } catch (err) {
      console.warn('[Supabase Sync Notice] Using local memory store:', err);
    } finally {
      notifyDataChanged();
    }
  },

  // ==========================================
  // BLOOD REQUESTS
  // ==========================================
  getRequests(): BloodRequest[] {
    return appStorage.getRequests();
  },

  getRequestById(id: string): BloodRequest | undefined {
    return appStorage.getRequests().find((r) => r.id === id);
  },

  async createBloodRequest(newReq: BloodRequest, actorName: string = 'Caregiver / Requester'): Promise<BloodRequest> {
    // 1. Save to local storage cache immediately
    const existing = appStorage.getRequests();
    const updated = [newReq, ...existing];
    appStorage.setRequests(updated);

    // 2. Persist to Supabase if configured and IDs are valid UUIDs
    let persistedRequestId = newReq.id;
    let persistedRequest = newReq;
    if (isSupabaseConfigured && isUuid(newReq.requester_id)) {
      try {
        if (isUuid(newReq.hospital_id)) {
          const { data: rpcRes, error: rpcErr } = await supabase.rpc('create_verified_blood_request', {
            p_patient_name: newReq.patient_name,
            p_hospital_id: newReq.hospital_id,
            p_blood_group: newReq.blood_group,
            p_blood_component: newReq.blood_component,
            p_units_needed: newReq.units_needed,
            p_urgency: newReq.urgency,
            p_needed_by: new Date(newReq.needed_by).toISOString(),
            p_city: newReq.city,
            p_state: 'Telangana',
            p_contact_phone: newReq.contact_phone,
            p_area: newReq.area || null,
            p_hospital_room_or_doctor: newReq.hospital_room_or_doctor || null,
            p_medical_notes: newReq.medical_notes || null,
          });

          if (!rpcErr && rpcRes?.success && rpcRes.request_id) {
            persistedRequestId = rpcRes.request_id;
            await this.syncFromSupabase(lastSyncedUser);
            const synced = this.getRequestById(persistedRequestId);
            if (synced) return synced;
            persistedRequest = {
              ...newReq,
              id: rpcRes.request_id,
              request_code: rpcRes.request_code || newReq.request_code,
            };
            return persistedRequest;
          }
        }

        const { data: insertedReq } = await supabase
          .from('blood_requests')
          .insert({
            id: isUuid(newReq.id) ? newReq.id : undefined,
            request_code: newReq.request_code,
            requester_id: newReq.requester_id,
            patient_name: newReq.patient_name,
            hospital_id: isUuid(newReq.hospital_id) ? newReq.hospital_id : null,
            hospital_name: newReq.hospital_name,
            blood_group: newReq.blood_group,
            blood_component: newReq.blood_component,
            units_needed: newReq.units_needed,
            units_fulfilled: 0,
            urgency: newReq.urgency,
            needed_by: newReq.needed_by,
            city: newReq.city,
            area: newReq.area,
            latitude: newReq.latitude ?? null,
            longitude: newReq.longitude ?? null,
            hospital_room_or_doctor: newReq.hospital_room_or_doctor,
            contact_phone: newReq.contact_phone,
            medical_notes: newReq.medical_notes,
            verification_status: 'pending',
            status: 'submitted',
          })
          .select('id')
          .maybeSingle();

        if (insertedReq?.id) {
          persistedRequestId = insertedReq.id;
          persistedRequest = { ...newReq, id: insertedReq.id };
        }
      } catch (err) {
        console.warn('Supabase request insert fallback:', err);
      }
    }

    // 3. Automatically trigger Smart Donor Matching
    const donors = appStorage.getDonors();
    try {
      const matchResult = await requestDonorRanking(newReq, donors);
      if (matchResult.matches.length > 0) {
        const existingMatches = appStorage.getMatches();
        const mergedMatches = [...matchResult.matches, ...existingMatches.filter((m) => m.request_id !== newReq.id)];
        appStorage.setMatches(mergedMatches);

        if (isSupabaseConfigured && isUuid(persistedRequestId)) {
          try {
            const rowsToInsert = matchResult.matches
              .slice(0, 5)
              .filter((m) => isUuid(m.donor_id))
              .map((m) => ({
                request_id: persistedRequestId,
                donor_id: m.donor_id,
                match_score: m.match_score,
                match_reasons: m.match_reasons,
                distance_km: m.distance_km ?? null,
                outreach_status: 'queued',
              }));
            if (rowsToInsert.length > 0) {
              await supabase.from('donor_matches').upsert(rowsToInsert, {
                onConflict: 'request_id,donor_id',
              });
            }
          } catch (e) {
            console.warn('Supabase match insert fallback:', e);
          }
        }
      }
    } catch (e) {
      console.warn('Auto donor matching notice:', e);
    }

    // 4. Log Audit Event
    await this.logAudit({
      actor_name: actorName,
      action: 'EMERGENCY_REQUEST_CREATED',
      resource_type: 'blood_request',
      resource_id: newReq.id,
      details: {
        code: newReq.request_code,
        group: newReq.blood_group,
        units: newReq.units_needed,
        urgency: newReq.urgency,
      },
    });

    notifyDataChanged();
    return persistedRequest;
  },

  async updateRequest(
    requestId: string,
    updates: Partial<BloodRequest>,
    actorName: string = 'Medical Coordinator'
  ): Promise<void> {
    const all = appStorage.getRequests();
    const updated = all.map((r) => (r.id === requestId ? { ...r, ...updates, updated_at: new Date().toISOString() } : r));
    appStorage.setRequests(updated);

    if (isSupabaseConfigured && isUuid(requestId)) {
      try {
        if (updates.status) {
          const { data: rpcRes, error: rpcErr } = await supabase.rpc('transition_blood_request_status', {
            p_request_id: requestId,
            p_new_status: updates.status,
            p_reason: `Updated by ${actorName}`,
            p_units_fulfilled: updates.units_fulfilled ?? null,
          });
          if (!rpcErr && rpcRes?.success) {
            await this.syncFromSupabase(lastSyncedUser);
            return;
          }
        }
        await supabase
          .from('blood_requests')
          .update(updates)
          .eq('id', requestId);
      } catch (err) {
        console.warn('Supabase request update fallback:', err);
      }
    }

    await this.logAudit({
      actor_name: actorName,
      action: 'BLOOD_REQUEST_UPDATED',
      resource_type: 'blood_request',
      resource_id: requestId,
      details: updates,
    });

    notifyDataChanged();
  },

  // ==========================================
  // SMART DONOR MATCHING
  // ==========================================
  getMatches(): DonorMatch[] {
    return appStorage.getMatches();
  },

  getMatchesForRequest(requestId: string): DonorMatch[] {
    return appStorage.getMatches().filter((m) => m.request_id === requestId);
  },

  async saveMatches(matches: DonorMatch[]): Promise<void> {
    const all = appStorage.getMatches();
    const reqIds = new Set(matches.map((m) => m.request_id));
    const merged = [...matches, ...all.filter((m) => !reqIds.has(m.request_id))];
    appStorage.setMatches(merged);

    if (isSupabaseConfigured) {
      try {
        const rows = matches
          .filter((m) => isUuid(m.request_id) && isUuid(m.donor_id))
          .map((m) => ({
            request_id: m.request_id,
            donor_id: m.donor_id,
            match_score: m.match_score,
            match_reasons: m.match_reasons,
            distance_km: m.distance_km ?? null,
            outreach_status: m.outreach_status,
          }));
        if (rows.length > 0) {
          await supabase.from('donor_matches').upsert(rows, {
            onConflict: 'request_id,donor_id',
          });
        }
      } catch (e) {
        console.warn('Supabase match upsert fallback:', e);
      }
    }

    notifyDataChanged();
  },

  async respondToMatch(
    matchId: string,
    response: 'accepted' | 'declined',
    donorName: string = 'Marcus Chen'
  ): Promise<void> {
    const allMatches = appStorage.getMatches();
    const targetMatch = allMatches.find((m) => m.id === matchId);

    const updated = allMatches.map((m) =>
      m.id === matchId
        ? {
            ...m,
            outreach_status: response,
            responded_at: new Date().toISOString(),
          }
        : m
    );
    appStorage.setMatches(updated);

    if (isSupabaseConfigured && isUuid(matchId)) {
      try {
        const { data: rpcRes, error: rpcErr } = await supabase.rpc('respond_to_donor_match_atomic', {
          p_match_id: matchId,
          p_response: response,
          p_notes: null,
        });
        if (!rpcErr && rpcRes?.success) {
          await this.syncFromSupabase(lastSyncedUser);
          return;
        }
        await supabase
          .from('donor_matches')
          .update({
            outreach_status: response,
            responded_at: new Date().toISOString(),
          })
          .eq('id', matchId);
      } catch (e) {
        console.warn('Supabase match response update fallback:', e);
      }
    }

    if (targetMatch) {
      const requests = appStorage.getRequests();
      const req = requests.find((r) => r.id === targetMatch.request_id);

      if (req) {
        if (response === 'accepted') {
          await this.updateRequest(req.id, {
            status: 'donor_response_received',
          }, donorName);

          await this.createNotification({
            user_id: 'user-hospital',
            type: 'invite_accepted',
            title: `Donor Accepted: ${req.request_code}`,
            message: `${donorName} has accepted emergency outreach for ${req.blood_group} (${req.blood_component}). Triage informed.`,
            link: `/hospital/requests/${req.id}`,
          });
        } else {
          await this.createNotification({
            user_id: 'user-hospital',
            type: 'invite_declined',
            title: `Donor Declined: ${req.request_code}`,
            message: `Donor declined outreach invitation. Matching engine will expand outreach queue.`,
            link: `/hospital/requests/${req.id}`,
          });
        }
      }
    }

    await this.logAudit({
      actor_name: donorName,
      action: response === 'accepted' ? 'DONOR_ACCEPTED_OUTREACH' : 'DONOR_DECLINED_OUTREACH',
      resource_type: 'donor_match',
      resource_id: matchId,
      details: { response },
    });

    notifyDataChanged();
  },

  // ==========================================
  // BLOOD STOCK INVENTORY
  // ==========================================
  getStock(): BloodStockBatch[] {
    return appStorage.getStock();
  },

  async addStockBatch(batch: BloodStockBatch, actorName: string = 'Blood Bank Director'): Promise<void> {
    const existing = appStorage.getStock();
    const updated = [batch, ...existing];
    appStorage.setStock(updated);

    if (isSupabaseConfigured && isUuid(batch.organization_id)) {
      try {
        await supabase.from('blood_stock').insert({
          organization_id: batch.organization_id,
          organization_name: batch.organization_name || 'Metro Health Blood Bank Center',
          batch_number: batch.batch_number,
          blood_group: batch.blood_group,
          blood_component: batch.blood_component,
          units_available: batch.units_available,
          units_reserved: batch.units_reserved,
          low_stock_threshold: 5,
          critical_stock_threshold: 2,
          collected_date: batch.collected_date,
          expiry_date: batch.expiry_date,
          storage_location: batch.storage_location,
          status: batch.status,
          is_sample_data: true,
          last_updated: new Date().toISOString(),
        });
      } catch (err) {
        console.warn('Supabase stock insert fallback:', err);
      }
    }

    const txs = appStorage.getTransactions();
    const tx: BloodStockTransaction = {
      id: `tx-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      batch_id: batch.id,
      organization_id: batch.organization_id,
      organization_name: batch.organization_name,
      batch_number: batch.batch_number,
      blood_group: batch.blood_group,
      blood_component: batch.blood_component,
      performed_by_name: actorName,
      transaction_type: 'receipt',
      units: batch.units_available,
      previous_available: 0,
      new_available: batch.units_available,
      reason: 'New batch received into inventory',
      created_at: new Date().toISOString(),
    };
    appStorage.setTransactions([tx, ...txs]);

    await this.logAudit({
      actor_name: actorName,
      action: 'STOCK_BATCH_ADDED',
      resource_type: 'blood_stock',
      resource_id: batch.id,
      details: {
        batch: batch.batch_number,
        group: batch.blood_group,
        units: batch.units_available,
      },
    });

    notifyDataChanged();
  },

  async updateStockBatchUnits(
    batchId: string,
    newAvailable: number,
    newReserved: number = 0,
    actorName: string = 'Transfusion Lead'
  ): Promise<void> {
    const existing = appStorage.getStock();
    const previousBatch = existing.find((b) => b.id === batchId);
    const clampedAvailable = Math.max(0, newAvailable);
    const clampedReserved = Math.max(0, newReserved);
    const updated = existing.map((b) =>
      b.id === batchId
        ? {
            ...b,
            units_available: clampedAvailable,
            units_reserved: clampedReserved,
            updated_at: new Date().toISOString(),
          }
        : b
    );
    appStorage.setStock(updated);

    if (previousBatch) {
      const deltaAvailable = clampedAvailable - previousBatch.units_available;
      const deltaReserved = clampedReserved - previousBatch.units_reserved;
      const txType =
        deltaReserved > 0 && deltaAvailable < 0
          ? 'reservation'
          : deltaReserved < 0 && deltaAvailable > 0
          ? 'release'
          : 'adjustment';
      const txUnits = Math.max(1, Math.abs(deltaAvailable || deltaReserved));
      const txs = appStorage.getTransactions();
      appStorage.setTransactions([
        {
          id: `tx-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          batch_id: previousBatch.id,
          organization_id: previousBatch.organization_id,
          organization_name: previousBatch.organization_name,
          batch_number: previousBatch.batch_number,
          blood_group: previousBatch.blood_group,
          blood_component: previousBatch.blood_component,
          performed_by_name: actorName,
          transaction_type: txType,
          units: txUnits,
          previous_available: previousBatch.units_available,
          new_available: clampedAvailable,
          reason: `Inventory ${txType} recorded`,
          created_at: new Date().toISOString(),
        },
        ...txs,
      ]);
    }

    if (isSupabaseConfigured && isUuid(batchId)) {
      try {
        const deltaReserved = previousBatch ? clampedReserved - previousBatch.units_reserved : 0;
        if (deltaReserved > 0 && previousBatch && clampedAvailable === previousBatch.units_available - deltaReserved) {
          await supabase.rpc('reserve_stock_atomic', {
            p_batch_id: batchId,
            p_units: deltaReserved,
            p_request_id: null,
            p_user_id: null,
          });
        } else if (deltaReserved < 0 && previousBatch && clampedAvailable === previousBatch.units_available - deltaReserved) {
          await supabase.rpc('release_stock_atomic', {
            p_batch_id: batchId,
            p_units: Math.abs(deltaReserved),
            p_request_id: null,
            p_user_id: null,
            p_reason: 'Reservation released',
          });
        } else {
          await supabase
            .from('blood_stock')
            .update({
              units_available: clampedAvailable,
              units_reserved: clampedReserved,
              last_updated: new Date().toISOString(),
            })
            .eq('id', batchId);
        }
      } catch (e) {
        console.warn('Supabase stock unit update fallback:', e);
      }
    }

    await this.logAudit({
      actor_name: actorName,
      action: 'STOCK_UNITS_UPDATED',
      resource_type: 'blood_stock',
      resource_id: batchId,
      details: { newAvailable, newReserved },
    });

    notifyDataChanged();
  },

  // ==========================================
  // NOTIFICATIONS
  // ==========================================
  getNotifications(): NotificationItem[] {
    return appStorage.getNotifications();
  },

  async createNotification(notif: Omit<NotificationItem, 'id' | 'created_at' | 'is_read'>): Promise<void> {
    const item: NotificationItem = {
      ...notif,
      id: `notif-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      is_read: false,
      created_at: new Date().toISOString(),
    };

    const existing = appStorage.getNotifications();
    appStorage.setNotifications([item, ...existing]);

    if (isSupabaseConfigured && isUuid(notif.user_id)) {
      try {
        await supabase.from('notifications').insert({
          user_id: notif.user_id,
          type: notif.type,
          title: notif.title,
          message: notif.message,
          link: notif.link,
          is_read: false,
        });
      } catch (e) {
        console.warn('Supabase notification insert fallback:', e);
      }
    }

    notifyDataChanged();
  },

  // ==========================================
  // AUDIT LOGS
  // ==========================================
  getAuditLogs(): AuditLogItem[] {
    return appStorage.getAuditLogs();
  },

  async logAudit(log: Omit<AuditLogItem, 'id' | 'created_at'>): Promise<void> {
    const newLog: AuditLogItem = {
      ...log,
      id: `audit-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      created_at: new Date().toISOString(),
    };

    const existing = appStorage.getAuditLogs();
    appStorage.setAuditLogs([newLog, ...existing]);

    if (isSupabaseConfigured) {
      try {
        const { data: authData } = await supabase.auth.getUser();
        if (authData?.user?.id) {
          await supabase.from('audit_logs').insert({
            actor_id: authData.user.id,
            action: log.action,
            resource_type: log.resource_type,
            resource_id: isUuid(log.resource_id) ? log.resource_id : undefined,
            details: { ...(log.details || {}), actor_name: log.actor_name },
          });
        }
      } catch (e) {
        console.warn('Supabase audit log fallback:', e);
      }
    }

    notifyDataChanged();
  },

  // ==========================================
  // ORGANIZATIONS & DONOR PROFILES
  // ==========================================
  getOrganizations(): Organization[] {
    return appStorage.getOrganizations();
  },

  async updateOrganizationVerification(
    orgId: string,
    status: VerificationStatus,
    reason: string,
    actorName: string = 'Platform Admin'
  ): Promise<void> {
    const existing = appStorage.getOrganizations();
    const targetOrg = existing.find((o) => o.id === orgId);
    const updated = existing.map((o) =>
      o.id === orgId
        ? {
            ...o,
            verification_status: status,
            verified_at: status === 'verified' ? new Date().toISOString() : undefined,
            rejection_reason: status !== 'verified' ? reason : undefined,
            is_public_directory: status === 'verified',
          }
        : o
    );
    appStorage.setOrganizations(updated);

    if (isSupabaseConfigured && isUuid(orgId)) {
      try {
        const { data: authData } = await supabase.auth.getUser();
        await supabase
          .from('organizations')
          .update({
            verification_status: status,
            verified_at: status === 'verified' ? new Date().toISOString() : null,
            verified_by: status === 'verified' ? authData?.user?.id ?? null : null,
            rejection_reason: status !== 'verified' ? reason : null,
            is_public_directory: status === 'verified',
          })
          .eq('id', orgId);
      } catch (e) {
        console.warn('Supabase org verification update fallback:', e);
      }
    }

    await this.logAudit({
      actor_name: actorName,
      action: `ORGANIZATION_${status.toUpperCase()}`,
      resource_type: 'organization',
      resource_id: orgId,
      details: {
        organization_name: targetOrg?.name,
        license_number: targetOrg?.license_number,
        reason,
      },
    });

    notifyDataChanged();
  },

  getDonors(): DonorProfile[] {
    return appStorage.getDonors();
  },
};
