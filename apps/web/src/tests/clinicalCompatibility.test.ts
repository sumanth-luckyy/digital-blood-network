import { describe, it, expect } from 'vitest';
import {
  checkClinicalCompatibility,
  checkDonorIntervalEligibility,
  calculateDistanceKm,
  rankCandidateDonorsLocally,
} from '../lib/clinicalCompatibility';
import { BloodRequest, DonorProfile } from '../types';

describe('Clinical Transfusion Compatibility Rules', () => {
  it('correctly validates Universal O- Red Blood Cell donor', () => {
    expect(checkClinicalCompatibility('O-', 'AB+', 'Red Blood Cells')).toBe(true);
    expect(checkClinicalCompatibility('O-', 'O-', 'Red Blood Cells')).toBe(true);
    expect(checkClinicalCompatibility('O-', 'A+', 'Whole Blood')).toBe(true);
    expect(checkClinicalCompatibility('O-', 'B-', 'Red Blood Cells')).toBe(true);
  });

  it('correctly forbids incompatible Red Blood Cell transfusions', () => {
    expect(checkClinicalCompatibility('A+', 'O-', 'Red Blood Cells')).toBe(false);
    expect(checkClinicalCompatibility('A+', 'B+', 'Red Blood Cells')).toBe(false);
    expect(checkClinicalCompatibility('AB+', 'A+', 'Red Blood Cells')).toBe(false);
    expect(checkClinicalCompatibility('AB+', 'AB+', 'Red Blood Cells')).toBe(true);
  });

  it('correctly validates reverse ABO rules for Fresh Frozen Plasma', () => {
    expect(checkClinicalCompatibility('AB+', 'O+', 'Fresh Frozen Plasma')).toBe(true);
    expect(checkClinicalCompatibility('AB+', 'A-', 'Fresh Frozen Plasma')).toBe(true);
    expect(checkClinicalCompatibility('O+', 'AB+', 'Fresh Frozen Plasma')).toBe(false);
  });

  it('fails closed on invalid or future donation dates', () => {
    expect(checkDonorIntervalEligibility(null, 'Whole Blood').eligible).toBe(true);
    expect(checkDonorIntervalEligibility('not-a-date', 'Whole Blood').eligible).toBe(false);
    const future = new Date(Date.now() + 5 * 86400 * 1000).toISOString().slice(0, 10);
    expect(checkDonorIntervalEligibility(future, 'Whole Blood').eligible).toBe(false);
  });
});

describe('Geographic Distance Calculation', () => {
  it('accurately computes Haversine distance in kilometers', () => {
    const dist = calculateDistanceKm(17.4225, 78.4527, 17.418, 78.435);
    expect(dist).toBeGreaterThan(0.5);
    expect(dist).toBeLessThan(5.0);
  });
});

describe('Unified Donor Matching (40% Compatibility, 30% Proximity, 20% Eligibility, 10% History)', () => {
  it('filters out incompatible, unavailable, non-consented, and ineligible donors', () => {
    const mockRequest: BloodRequest = {
      id: 'req-test',
      request_code: 'REQ-TEST-001',
      requester_id: 'user-1',
      patient_name: 'Test Patient',
      hospital_name: 'NIMS Hyderabad',
      blood_group: 'A+',
      blood_component: 'Red Blood Cells',
      units_needed: 2,
      units_fulfilled: 0,
      urgency: 'high',
      needed_by: '2026-10-02T12:00:00Z',
      city: 'Hyderabad',
      latitude: 17.4225,
      longitude: 78.4527,
      contact_phone: '+91-98480-00000',
      verification_status: 'verified',
      status: 'matching',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    const recentDate = new Date(Date.now() - 10 * 86400 * 1000).toISOString().slice(0, 10);

    const mockDonors: DonorProfile[] = [
      {
        id: 'donor-incompatible',
        user_id: 'user-d1',
        donor_name: 'Incompatible B+ Donor',
        blood_group: 'B+',
        city: 'Hyderabad',
        latitude: 17.423,
        longitude: 78.453,
        travel_radius_km: 25,
        is_available: true,
        consent_emergency_alerts: true,
        consent_share_approx_location: true,
        total_donations: 10,
        reward_points: 1000,
        badges: [],
      },
      {
        id: 'donor-compatible',
        user_id: 'user-d2',
        donor_name: 'Compatible A+ Donor',
        blood_group: 'A+',
        city: 'Hyderabad',
        latitude: 17.4235,
        longitude: 78.451,
        travel_radius_km: 25,
        is_available: true,
        consent_emergency_alerts: true,
        consent_share_approx_location: true,
        total_donations: 8,
        reward_points: 800,
        badges: [],
      },
      {
        id: 'donor-unavailable',
        user_id: 'user-d3',
        donor_name: 'Unavailable Donor',
        blood_group: 'A+',
        city: 'Hyderabad',
        latitude: 17.423,
        longitude: 78.453,
        travel_radius_km: 25,
        is_available: false,
        consent_emergency_alerts: true,
        consent_share_approx_location: true,
        total_donations: 5,
        reward_points: 500,
        badges: [],
      },
      {
        id: 'donor-no-consent',
        user_id: 'user-d4',
        donor_name: 'No Consent Donor',
        blood_group: 'A+',
        city: 'Hyderabad',
        latitude: 17.423,
        longitude: 78.453,
        travel_radius_km: 25,
        is_available: true,
        consent_emergency_alerts: false,
        consent_share_approx_location: true,
        total_donations: 4,
        reward_points: 400,
        badges: [],
      },
      {
        id: 'donor-cooldown',
        user_id: 'user-d5',
        donor_name: 'Recent Donor in Cooldown',
        blood_group: 'A+',
        city: 'Hyderabad',
        latitude: 17.423,
        longitude: 78.453,
        travel_radius_km: 25,
        is_available: true,
        consent_emergency_alerts: true,
        consent_share_approx_location: true,
        last_donation_date: recentDate,
        total_donations: 3,
        reward_points: 300,
        badges: [],
      },
    ];

    const ranked = rankCandidateDonorsLocally(mockRequest, mockDonors);

    expect(ranked.length).toBe(1);
    expect(ranked[0].donor_id).toBe('donor-compatible');
    expect(ranked[0].match_score).toBeGreaterThan(80);
    expect(ranked[0].match_reasons.length).toBe(4);
    expect(ranked[0].match_reasons[0].factor).toBe('Clinical Compatibility');
  });
});
