import { BloodGroup, BloodComponent, DonorProfile, BloodRequest, DonorMatch, MatchReason } from '../types';
import { findIndianCityCoords } from './indianGeoData';

export const RBC_COMPATIBILITY_MAP: Record<BloodGroup, BloodGroup[]> = {
  'O-': ['O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+'], // Universal RBC donor
  'O+': ['O+', 'A+', 'B+', 'AB+'],
  'A-': ['A-', 'A+', 'AB-', 'AB+'],
  'A+': ['A+', 'AB+'],
  'B-': ['B-', 'B+', 'AB-', 'AB+'],
  'B+': ['B+', 'AB+'],
  'AB-': ['AB-', 'AB+'],
  'AB+': ['AB+'], // Can only donate RBCs to AB+
};

export const PLASMA_COMPATIBILITY_MAP: Record<BloodGroup, BloodGroup[]> = {
  'AB+': ['AB+', 'AB-', 'A+', 'A-', 'B+', 'B-', 'O+', 'O-'], // Universal plasma donor
  'AB-': ['AB+', 'AB-', 'A+', 'A-', 'B+', 'B-', 'O+', 'O-'],
  'A+': ['A+', 'A-', 'O+', 'O-'],
  'A-': ['A+', 'A-', 'O+', 'O-'],
  'B+': ['B+', 'B-', 'O+', 'O-'],
  'B-': ['B+', 'B-', 'O+', 'O-'],
  'O+': ['O+', 'O-'],
  'O-': ['O+', 'O-'],
};

export const MIN_DONATION_INTERVAL_DAYS: Record<BloodComponent, number> = {
  'Whole Blood': 56,
  'Red Blood Cells': 112,
  Platelets: 7,
  'Fresh Frozen Plasma': 28,
  Cryoprecipitate: 28,
};

export function checkClinicalCompatibility(
  donorGroup: BloodGroup,
  recipientGroup: BloodGroup,
  component: BloodComponent = 'Whole Blood'
): boolean {
  if (component === 'Fresh Frozen Plasma') {
    const compatibleRecipients = PLASMA_COMPATIBILITY_MAP[donorGroup] || [];
    return compatibleRecipients.includes(recipientGroup);
  }
  // Default to RBC compatibility for Whole Blood, Platelets, Cryoprecipitate, Red Blood Cells
  const compatibleRecipients = RBC_COMPATIBILITY_MAP[donorGroup] || [];
  return compatibleRecipients.includes(recipientGroup);
}

export function checkDonorIntervalEligibility(
  lastDonationDate?: string | null,
  component: BloodComponent = 'Whole Blood'
): { eligible: boolean; daysSince: number; message: string } {
  if (!lastDonationDate) {
    return {
      eligible: true,
      daysSince: 999,
      message: 'First-time or eligible donor (no previous donation recorded within cooldown window)',
    };
  }

  const parsed = new Date(`${lastDonationDate}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) {
    return {
      eligible: false,
      daysSince: -1,
      message: 'Invalid last donation date format; manual clinical screening required',
    };
  }

  const today = new Date();
  const daysSince = Math.floor((today.getTime() - parsed.getTime()) / (1000 * 60 * 60 * 24));
  if (daysSince < 0) {
    return {
      eligible: false,
      daysSince,
      message: 'Last donation date is in the future; manual clinical screening required',
    };
  }

  const requiredInterval = MIN_DONATION_INTERVAL_DAYS[component] ?? 56;
  if (daysSince >= requiredInterval) {
    return {
      eligible: true,
      daysSince,
      message: `Eligible: ${daysSince} days since last donation (minimum interval: ${requiredInterval} days)`,
    };
  }

  return {
    eligible: false,
    daysSince,
    message: `Ineligible interval: ${requiredInterval - daysSince} days remaining (${requiredInterval} days required)`,
  };
}

export function calculateDistanceKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371; // Earth's radius in km
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
}

export function resolveRequestCoords(request: BloodRequest): [number, number] | null {
  if (typeof request.latitude === 'number' && typeof request.longitude === 'number') {
    return [request.latitude, request.longitude];
  }
  if (request.city) {
    return findIndianCityCoords(request.city);
  }
  return null;
}

export function rankCandidateDonorsLocally(
  request: BloodRequest,
  donors: DonorProfile[]
): DonorMatch[] {
  const matches: DonorMatch[] = [];
  const reqCoords = resolveRequestCoords(request);

  for (const donor of donors) {
    // 1. Hard clinical compatibility filter (Non-negotiable)
    if (!checkClinicalCompatibility(donor.blood_group, request.blood_group, request.blood_component)) {
      continue;
    }

    // 2. Availability and emergency alert consent filter
    if (!donor.is_available || !donor.consent_emergency_alerts) {
      continue;
    }

    // 3. Donation interval eligibility check (fails closed on invalid/future dates)
    const interval = checkDonorIntervalEligibility(donor.last_donation_date, request.blood_component);
    if (!interval.eligible) {
      continue;
    }

    // 4. Distance evaluation against donor's consented travel radius
    const radius = donor.travel_radius_km || 25;
    let distanceKm: number | undefined;
    if (
      reqCoords &&
      typeof donor.latitude === 'number' &&
      typeof donor.longitude === 'number'
    ) {
      distanceKm = calculateDistanceKm(reqCoords[0], reqCoords[1], donor.latitude, donor.longitude);
      if (distanceKm > radius) {
        continue;
      }
    }

    // 5. Unified explainable scoring (Compatibility 40%, Proximity 30%, Interval Eligibility 20%, History 10%)
    const isExactMatch = donor.blood_group === request.blood_group;
    const compScore = isExactMatch ? 40 : 35;
    const proxScore =
      distanceKm !== undefined
        ? Math.max(5, Math.round(30 * Math.max(0, 1 - distanceKm / Math.max(radius, 1)) * 10) / 10)
        : 15;
    const eligScore = 20;
    const totalDonations = donor.total_donations || 0;
    const histScore = Math.min(10, Math.round((2 + Math.min(totalDonations, 8)) * 10) / 10);
    const totalScore = Math.round((compScore + proxScore + eligScore + histScore) * 10) / 10;

    const reasons: MatchReason[] = [
      {
        factor: 'Clinical Compatibility',
        points: compScore,
        max: 40,
        details: isExactMatch
          ? `Exact blood group match (${donor.blood_group})`
          : `Clinically compatible group (${donor.blood_group} for ${request.blood_group} ${request.blood_component})`,
      },
      {
        factor: 'Proximity',
        points: proxScore,
        max: 30,
        details:
          distanceKm !== undefined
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
    ];

    matches.push({
      id: `match-${donor.id}-${request.id}`,
      request_id: request.id,
      donor_id: donor.id,
      donor_name: donor.donor_name || 'Volunteer Donor',
      donor_blood_group: donor.blood_group,
      donor_city: donor.city,
      match_score: totalScore,
      match_reasons: reasons,
      distance_km: distanceKm,
      outreach_status: 'queued',
      outreach_batch: 1,
      created_at: new Date().toISOString(),
    });
  }

  return matches.sort(
    (a, b) =>
      b.match_score - a.match_score ||
      (a.distance_km ?? 999) - (b.distance_km ?? 999)
  );
}
