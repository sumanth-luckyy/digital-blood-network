import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import * as maplibregl from 'maplibre-gl';
import type { Map as MapLibreMap, GeoJSONSource } from 'maplibre-gl';
import type * as GeoJSON from 'geojson';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';

maplibregl.setWorkerUrl(maplibreWorkerUrl);
import {
  Search,
  Layers,
  Navigation,
  Sun,
  Moon,
  SlidersHorizontal,
  X,
  Building2,
  Droplet,
  AlertCircle,
  Heart,
  ShieldCheck,
  Route,
  RotateCcw,
  Phone,
  MapPin,
  Clock,
  RefreshCw,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import type { BloodGroup, BloodRequest, DonorProfile, Organization, BloodStockBatch } from '../../types';
import { dataService, subscribeToDataChanges } from '../../lib/dataService';
import { calculateDistanceKm, checkClinicalCompatibility } from '../../lib/clinicalCompatibility';
import {
  INDIA_DEFAULT_CENTER,
  INDIA_DEFAULT_ZOOM,
  INDIAN_CITIES,
  findIndianCityCoords,
} from '../../lib/indianGeoData';
import { useTheme } from '../../context/ThemeContext';
import { useToast } from '../../context/ToastContext';

const MAP_STYLES = {
  light: 'https://tiles.openfreemap.org/styles/positron',
  dark: 'https://tiles.openfreemap.org/styles/dark',
} as const;

type MapAppearance = keyof typeof MAP_STYLES;

interface SelectedFeature {
  kind: 'hospital' | 'blood_bank' | 'request' | 'donor';
  id: string;
  lng: number;
  lat: number;
  title: string;
  subtitle?: string;
  data: Organization | BloodRequest | DonorProfile;
  distanceKm?: number | null;
}

interface RouteInfo {
  distanceKm: number;
  durationMin: number;
  destinationName: string;
  geometry: GeoJSON.LineString;
}

export interface MapLibreCommandMapProps {
  className?: string;
  compact?: boolean;
  defaultShowDonors?: boolean;
}

const BLOOD_GROUPS: Array<BloodGroup | 'ALL'> = [
  'ALL',
  'O-',
  'O+',
  'A-',
  'A+',
  'B-',
  'B+',
  'AB-',
  'AB+',
];

/** Deterministic privacy jitter (~0.8–1.4 km) so donor homes are never pinpointed */
function getApproxDonorLngLat(d: DonorProfile): [number, number] {
  if (typeof d.latitude === 'number' && typeof d.longitude === 'number') {
    const hash = d.id.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
    const angle = ((hash * 47) % 360) * (Math.PI / 180);
    const offsetDeg = 0.008 + ((hash % 5) * 0.0012);
    return [
      d.longitude + Math.cos(angle) * offsetDeg,
      d.latitude + Math.sin(angle) * offsetDeg,
    ];
  }
  const city = findIndianCityCoords(d.city);
  return city ? [city[1], city[0]] : [78.4867, 17.385];
}

function getRequestLngLat(req: BloodRequest, orgs: Organization[]): [number, number] {
  if (typeof req.longitude === 'number' && typeof req.latitude === 'number') {
    return [req.longitude, req.latitude];
  }
  if (req.hospital_id) {
    const hosp = orgs.find((o) => o.id === req.hospital_id);
    if (hosp && hosp.longitude && hosp.latitude) {
      return [hosp.longitude, hosp.latitude];
    }
  }
  const city = findIndianCityCoords(req.city);
  return city ? [city[1], city[0]] : [78.4867, 17.385];
}

/** Build a geodesic polygon approximating a radius circle in km */
function createCircleGeoJson(centerLng: number, centerLat: number, radiusKm: number): GeoJSON.FeatureCollection {
  const steps = 64;
  const coords: [number, number][] = [];
  const earthKm = 6371;
  const latRad = (centerLat * Math.PI) / 180;
  const lngRad = (centerLng * Math.PI) / 180;
  const angDist = radiusKm / earthKm;

  for (let i = 0; i <= steps; i++) {
    const bearing = (i * 2 * Math.PI) / steps;
    const sinLat =
      Math.sin(latRad) * Math.cos(angDist) +
      Math.cos(latRad) * Math.sin(angDist) * Math.cos(bearing);
    const pLat = Math.asin(sinLat);
    const pLng =
      lngRad +
      Math.atan2(
        Math.sin(bearing) * Math.sin(angDist) * Math.cos(latRad),
        Math.cos(angDist) - Math.sin(latRad) * Math.sin(pLat)
      );
    coords.push([(pLng * 180) / Math.PI, (pLat * 180) / Math.PI]);
  }

  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: {},
        geometry: { type: 'Polygon', coordinates: [coords] },
      },
    ],
  };
}

const EMPTY_FC: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };

export const MapLibreCommandMap: React.FC<MapLibreCommandMapProps> = ({
  className = 'h-[640px] w-full',
  compact = false,
  defaultShowDonors = true,
}) => {
  const { isDark } = useTheme();
  const { showToast } = useToast();

  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const savedCameraRef = useRef<{
    center: [number, number];
    zoom: number;
    bearing: number;
    pitch: number;
  } | null>(null);
  const layersReadyRef = useRef(false);
  const userMarkerRef = useRef<maplibregl.Marker | null>(null);

  const [mapAppearance, setMapAppearance] = useState<MapAppearance>(isDark ? 'dark' : 'light');
  const [mapError, setMapError] = useState<string | null>(null);
  const [mapLoaded, setMapLoaded] = useState(false);

  // Live data
  const [organizations, setOrganizations] = useState<Organization[]>(() => dataService.getOrganizations());
  const [requests, setRequests] = useState<BloodRequest[]>(() => dataService.getRequests());
  const [donors, setDonors] = useState<DonorProfile[]>(() => dataService.getDonors());
  const [stock, setStock] = useState<BloodStockBatch[]>(() => dataService.getStock());

  // Filters
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [bloodGroup, setBloodGroup] = useState<BloodGroup | 'ALL'>('ALL');
  const [showHospitals, setShowHospitals] = useState(true);
  const [showBloodBanks, setShowBloodBanks] = useState(true);
  const [showRequests, setShowRequests] = useState(true);
  const [showDonors, setShowDonors] = useState(defaultShowDonors);
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [radiusKm, setRadiusKm] = useState<number>(0); // 0 = no radius limit
  const [customRadius, setCustomRadius] = useState('15');
  const [filtersOpen, setFiltersOpen] = useState(!compact);
  const [legendOpen, setLegendOpen] = useState(false);

  // User location & selection & routing
  const [userLocation, setUserLocation] = useState<[number, number] | null>(null); // [lng, lat]
  const [locating, setLocating] = useState(false);
  const [selected, setSelected] = useState<SelectedFeature | null>(null);
  const [routeInfo, setRouteInfo] = useState<RouteInfo | null>(null);
  const [routing, setRouting] = useState(false);

  // Sync live data changes
  useEffect(() => {
    const sync = () => {
      setOrganizations(dataService.getOrganizations());
      setRequests(dataService.getRequests());
      setDonors(dataService.getDonors());
      setStock(dataService.getStock());
    };
    return subscribeToDataChanges(sync);
  }, []);

  // Debounce search input
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(searchInput.trim().toLowerCase()), 250);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  // Keep map appearance synced when global theme toggles
  useEffect(() => {
    setMapAppearance(isDark ? 'dark' : 'light');
  }, [isDark]);

  // Build filtered GeoJSON collections
  const filteredGeoJson = useMemo(() => {
    const matchesSearch = (...fields: (string | undefined)[]) =>
      !debouncedSearch || fields.some((f) => f?.toLowerCase().includes(debouncedSearch));

    const withinRadius = (lng: number, lat: number): boolean => {
      if (!radiusKm || !userLocation) return true;
      return calculateDistanceKm(userLocation[1], userLocation[0], lat, lng) <= radiusKm;
    };

    const hospitalFeatures: GeoJSON.Feature[] = showHospitals
      ? organizations
          .filter((o) => o.type === 'hospital')
          .filter((o) => !verifiedOnly || o.verification_status === 'verified')
          .filter((o) => matchesSearch(o.name, o.city, o.state, o.address))
          .filter((o) => withinRadius(o.longitude, o.latitude))
          .map((o) => ({
            type: 'Feature',
            properties: {
              id: o.id,
              kind: 'hospital',
              title: o.name,
              subtitle: `${o.city}, ${o.state}`,
              verified: o.verification_status === 'verified',
              label: 'H',
            },
            geometry: { type: 'Point', coordinates: [o.longitude, o.latitude] },
          }))
      : [];

    const bloodBankFeatures: GeoJSON.Feature[] = showBloodBanks
      ? organizations
          .filter((o) => o.type === 'blood_bank')
          .filter((o) => !verifiedOnly || o.verification_status === 'verified')
          .filter((o) => {
            if (bloodGroup === 'ALL') return true;
            return stock.some(
              (b) =>
                b.organization_id === o.id &&
                b.blood_group === bloodGroup &&
                b.status === 'available' &&
                b.units_available > 0
            );
          })
          .filter((o) => matchesSearch(o.name, o.city, o.state, o.address))
          .filter((o) => withinRadius(o.longitude, o.latitude))
          .map((o) => ({
            type: 'Feature',
            properties: {
              id: o.id,
              kind: 'blood_bank',
              title: o.name,
              subtitle: `${o.city}, ${o.state}`,
              verified: o.verification_status === 'verified',
              label: 'BB',
            },
            geometry: { type: 'Point', coordinates: [o.longitude, o.latitude] },
          }))
      : [];

    const requestFeatures: GeoJSON.Feature[] = showRequests
      ? requests
          .filter((r) => !['fulfilled', 'cancelled', 'expired'].includes(r.status))
          .filter((r) => bloodGroup === 'ALL' || r.blood_group === bloodGroup)
          .filter((r) => !verifiedOnly || r.verification_status === 'verified')
          .filter((r) => matchesSearch(r.hospital_name, r.city, r.request_code, r.blood_group))
          .map((r) => {
            const [lng, lat] = getRequestLngLat(r, organizations);
            return { r, lng, lat };
          })
          .filter(({ lng, lat }) => withinRadius(lng, lat))
          .map(({ r, lng, lat }) => ({
            type: 'Feature',
            properties: {
              id: r.id,
              kind: 'request',
              title: `${r.blood_group} ${r.blood_component}`,
              subtitle: `${r.hospital_name} • ${r.city}`,
              urgency: r.urgency,
              critical: r.urgency === 'critical',
              label: r.blood_group,
            },
            geometry: { type: 'Point', coordinates: [lng, lat] },
          }))
      : [];

    const donorFeatures: GeoJSON.Feature[] = showDonors
      ? donors
          .filter((d) => d.is_available && d.consent_share_approx_location)
          .filter((d) => bloodGroup === 'ALL' || d.blood_group === bloodGroup)
          .filter((d) => matchesSearch(d.city, d.state, d.blood_group))
          .map((d) => {
            const [lng, lat] = getApproxDonorLngLat(d);
            return { d, lng, lat };
          })
          .filter(({ lng, lat }) => withinRadius(lng, lat))
          .map(({ d, lng, lat }) => ({
            type: 'Feature',
            properties: {
              id: d.id,
              kind: 'donor',
              title: `${d.blood_group} Donor (Approx.)`,
              subtitle: `${d.city}${d.state ? `, ${d.state}` : ''}`,
              label: d.blood_group,
            },
            geometry: { type: 'Point', coordinates: [lng, lat] },
          }))
      : [];

    return {
      hospitals: { type: 'FeatureCollection', features: hospitalFeatures } as GeoJSON.FeatureCollection,
      bloodBanks: { type: 'FeatureCollection', features: bloodBankFeatures } as GeoJSON.FeatureCollection,
      requests: { type: 'FeatureCollection', features: requestFeatures } as GeoJSON.FeatureCollection,
      donors: { type: 'FeatureCollection', features: donorFeatures } as GeoJSON.FeatureCollection,
    };
  }, [
    organizations,
    requests,
    donors,
    stock,
    showHospitals,
    showBloodBanks,
    showRequests,
    showDonors,
    verifiedOnly,
    bloodGroup,
    debouncedSearch,
    radiusKm,
    userLocation,
  ]);

  const latestDataRef = useRef({
    filteredGeoJson,
    organizations,
    requests,
    donors,
    userLocation,
    radiusKm,
    routeInfo,
  });
  latestDataRef.current = {
    filteredGeoJson,
    organizations,
    requests,
    donors,
    userLocation,
    radiusKm,
    routeInfo,
  };

  const syncSourcesToMap = useCallback((map: MapLibreMap) => {
    if (!layersReadyRef.current) return;
    const { filteredGeoJson: fg, userLocation: uLoc, radiusKm: rad, routeInfo: rInfo } =
      latestDataRef.current;

    (map.getSource('bl-hospitals') as GeoJSONSource | undefined)?.setData(fg.hospitals);
    (map.getSource('bl-bloodbanks') as GeoJSONSource | undefined)?.setData(fg.bloodBanks);
    (map.getSource('bl-requests') as GeoJSONSource | undefined)?.setData(fg.requests);
    (map.getSource('bl-donors') as GeoJSONSource | undefined)?.setData(fg.donors);

    const radiusFc =
      uLoc && rad > 0 ? createCircleGeoJson(uLoc[0], uLoc[1], rad) : EMPTY_FC;
    (map.getSource('bl-radius') as GeoJSONSource | undefined)?.setData(radiusFc);

    const routeFc: GeoJSON.FeatureCollection = rInfo
      ? {
          type: 'FeatureCollection',
          features: [
            { type: 'Feature', properties: {}, geometry: rInfo.geometry },
          ],
        }
      : EMPTY_FC;
    (map.getSource('bl-route') as GeoJSONSource | undefined)?.setData(routeFc);
  }, []);

  const installLayers = useCallback(
    (map: MapLibreMap) => {
      const { filteredGeoJson: fg, userLocation: uLoc, radiusKm: rad, routeInfo: rInfo } =
        latestDataRef.current;

      const addClusteredSourceAndLayers = (
        sourceId: string,
        data: GeoJSON.FeatureCollection,
        color: string,
        clusterColor: string,
        kind: SelectedFeature['kind']
      ) => {
        if (!map.getSource(sourceId)) {
          map.addSource(sourceId, {
            type: 'geojson',
            data,
            cluster: true,
            clusterMaxZoom: 12,
            clusterRadius: 48,
          });
        }

        const clusterLayerId = `${sourceId}-clusters`;
        const clusterCountId = `${sourceId}-cluster-count`;
        const pointLayerId = `${sourceId}-points`;
        const labelLayerId = `${sourceId}-labels`;

        if (!map.getLayer(clusterLayerId)) {
          map.addLayer({
            id: clusterLayerId,
            type: 'circle',
            source: sourceId,
            filter: ['has', 'point_count'],
            paint: {
              'circle-color': clusterColor,
              'circle-radius': ['step', ['get', 'point_count'], 18, 10, 22, 25, 28],
              'circle-stroke-width': 2.5,
              'circle-stroke-color': '#ffffff',
              'circle-opacity': 0.92,
            },
          });
        }

        if (!map.getLayer(clusterCountId)) {
          map.addLayer({
            id: clusterCountId,
            type: 'symbol',
            source: sourceId,
            filter: ['has', 'point_count'],
            layout: {
              'text-field': ['get', 'point_count_abbreviated'],
              'text-size': 12,
              'text-font': ['Noto Sans Bold', 'Open Sans Bold', 'Arial Unicode MS Bold'],
            },
            paint: { 'text-color': '#ffffff' },
          });
        }

        if (!map.getLayer(pointLayerId)) {
          map.addLayer({
            id: pointLayerId,
            type: 'circle',
            source: sourceId,
            filter: ['!', ['has', 'point_count']],
            paint: {
              'circle-color': color,
              'circle-radius': kind === 'request' ? 14 : 12,
              'circle-stroke-width': kind === 'request' ? 3 : 2,
              'circle-stroke-color': '#ffffff',
            },
          });
        }

        if (!map.getLayer(labelLayerId)) {
          map.addLayer({
            id: labelLayerId,
            type: 'symbol',
            source: sourceId,
            filter: ['!', ['has', 'point_count']],
            layout: {
              'text-field': ['get', 'label'],
              'text-size': 9,
              'text-allow-overlap': true,
              'text-font': ['Noto Sans Bold', 'Open Sans Bold', 'Arial Unicode MS Bold'],
            },
            paint: { 'text-color': '#ffffff' },
          });
        }

        // Expand cluster on click
        map.on('click', clusterLayerId, (e) => {
          const feature = e.features?.[0];
          if (!feature) return;
          const clusterId = feature.properties?.cluster_id;
          const src = map.getSource(sourceId) as GeoJSONSource;
          src.getClusterExpansionZoom(clusterId).then((zoom) => {
            const geom = feature.geometry as GeoJSON.Point;
            map.easeTo({ center: geom.coordinates as [number, number], zoom });
          }).catch(() => {});
        });

        // Select individual marker on click
        map.on('click', pointLayerId, (e) => {
          const feature = e.features?.[0];
          if (!feature) return;
          const geom = feature.geometry as GeoJSON.Point;
          const [lng, lat] = geom.coordinates;
          const id = feature.properties?.id as string;
          const { organizations: orgs, requests: reqs, donors: dns, userLocation: loc } =
            latestDataRef.current;

          let dataObj: Organization | BloodRequest | DonorProfile | undefined;
          if (kind === 'hospital' || kind === 'blood_bank') {
            dataObj = orgs.find((o) => o.id === id);
          } else if (kind === 'request') {
            dataObj = reqs.find((r) => r.id === id);
          } else {
            dataObj = dns.find((d) => d.id === id);
          }
          if (!dataObj) return;

          const dist = loc ? calculateDistanceKm(loc[1], loc[0], lat, lng) : null;
          setSelected({
            kind,
            id,
            lng,
            lat,
            title: String(feature.properties?.title || ''),
            subtitle: String(feature.properties?.subtitle || ''),
            data: dataObj,
            distanceKm: dist,
          });
        });

        map.on('mouseenter', pointLayerId, () => {
          map.getCanvas().style.cursor = 'pointer';
        });
        map.on('mouseleave', pointLayerId, () => {
          map.getCanvas().style.cursor = '';
        });
        map.on('mouseenter', clusterLayerId, () => {
          map.getCanvas().style.cursor = 'pointer';
        });
        map.on('mouseleave', clusterLayerId, () => {
          map.getCanvas().style.cursor = '';
        });
      };

      // Radius overlay
      if (!map.getSource('bl-radius')) {
        map.addSource('bl-radius', {
          type: 'geojson',
          data: uLoc && rad > 0 ? createCircleGeoJson(uLoc[0], uLoc[1], rad) : EMPTY_FC,
        });
      }
      if (!map.getLayer('bl-radius-fill')) {
        map.addLayer({
          id: 'bl-radius-fill',
          type: 'fill',
          source: 'bl-radius',
          paint: { 'fill-color': '#3B82F6', 'fill-opacity': 0.1 },
        });
      }
      if (!map.getLayer('bl-radius-line')) {
        map.addLayer({
          id: 'bl-radius-line',
          type: 'line',
          source: 'bl-radius',
          paint: { 'line-color': '#2563EB', 'line-width': 2, 'line-dasharray': [3, 2] },
        });
      }

      // Driving route overlay (real OSRM road geometry)
      if (!map.getSource('bl-route')) {
        map.addSource('bl-route', {
          type: 'geojson',
          data: rInfo
            ? {
                type: 'FeatureCollection',
                features: [{ type: 'Feature', properties: {}, geometry: rInfo.geometry }],
              }
            : EMPTY_FC,
        });
      }
      if (!map.getLayer('bl-route-line')) {
        map.addLayer({
          id: 'bl-route-line',
          type: 'line',
          source: 'bl-route',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': '#DC2626', 'line-width': 4.5, 'line-opacity': 0.9 },
        });
      }

      // Clustered layers
      addClusteredSourceAndLayers('bl-donors', fg.donors, '#059669', '#047857', 'donor');
      addClusteredSourceAndLayers('bl-bloodbanks', fg.bloodBanks, '#7C3AED', '#6D28D9', 'blood_bank');
      addClusteredSourceAndLayers('bl-hospitals', fg.hospitals, '#2563EB', '#1D4ED8', 'hospital');
      addClusteredSourceAndLayers('bl-requests', fg.requests, '#DC2626', '#991B1B', 'request');

      layersReadyRef.current = true;
    },
    []
  );

  // Initialize MapLibre once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    try {
      const map = new maplibregl.Map({
        container: containerRef.current,
        style: MAP_STYLES[mapAppearance],
        center: [INDIA_DEFAULT_CENTER[1], INDIA_DEFAULT_CENTER[0]],
        zoom: INDIA_DEFAULT_ZOOM,
        attributionControl: { compact: false },
      });

      map.addControl(new maplibregl.NavigationControl({ showCompass: true }), 'top-right');
      map.addControl(new maplibregl.ScaleControl({ maxWidth: 100, unit: 'metric' }), 'bottom-left');

      map.on('load', () => {
        setMapError(null);
        setMapLoaded(true);
        installLayers(map);
      });

      map.on('style.load', () => {
        layersReadyRef.current = false;
        installLayers(map);
        if (savedCameraRef.current) {
          map.jumpTo(savedCameraRef.current);
          savedCameraRef.current = null;
        }
      });

      map.on('error', (evt: { error?: { message?: string } }) => {
        const msg = evt?.error?.message || '';
        if (msg.includes('Failed to fetch') || msg.includes('style')) {
          setMapError('Unable to reach the map tile provider (OpenFreeMap). Check your internet connection.');
        }
      });

      mapRef.current = map;

      return () => {
        layersReadyRef.current = false;
        userMarkerRef.current?.remove();
        userMarkerRef.current = null;
        map.remove();
        mapRef.current = null;
      };
    } catch (err) {
      setMapError((err as Error).message || 'WebGL map initialization failed.');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Switch light/dark map style while preserving viewport, filters, and selection
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded) return;

    const c = map.getCenter();
    savedCameraRef.current = {
      center: [c.lng, c.lat],
      zoom: map.getZoom(),
      bearing: map.getBearing(),
      pitch: map.getPitch(),
    };
    layersReadyRef.current = false;
    map.setStyle(MAP_STYLES[mapAppearance]);
  }, [mapAppearance, mapLoaded]);

  // Push filter/data updates to GeoJSON sources
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !layersReadyRef.current) return;
    syncSourcesToMap(map);
  }, [filteredGeoJson, userLocation, radiusKm, routeInfo, syncSourcesToMap]);

  // Render user location pin
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    userMarkerRef.current?.remove();
    userMarkerRef.current = null;
    if (!userLocation) return;

    const el = document.createElement('div');
    el.className = 'relative flex items-center justify-center w-5 h-5';
    el.innerHTML =
      '<span class="ops-marker-pulse absolute w-5 h-5 rounded-full bg-blue-500"></span>' +
      '<span class="relative w-3 h-3 rounded-full bg-blue-600 border-2 border-white shadow"></span>';
    userMarkerRef.current = new maplibregl.Marker({ element: el }).setLngLat(userLocation).addTo(map);
  }, [userLocation]);

  // Geolocation
  const handleLocate = () => {
    if (!navigator.geolocation) {
      showToast('error', 'Geolocation unavailable', 'Your browser does not support location detection.');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lngLat: [number, number] = [pos.coords.longitude, pos.coords.latitude];
        setUserLocation(lngLat);
        mapRef.current?.flyTo({ center: lngLat, zoom: 12, duration: 900 });
        setLocating(false);
        showToast('success', 'Location detected', 'Showing distances from your current position.');
      },
      (err) => {
        setLocating(false);
        showToast('warning', 'Location permission denied', err.message);
      },
      { enableHighAccuracy: false, timeout: 8000 }
    );
  };

  // Real road route from nearest stocked blood bank to an emergency request
  const handleRouteFromNearestBloodBank = async (target: SelectedFeature) => {
    if (target.kind !== 'request') return;
    const req = target.data as BloodRequest;

    const candidates = organizations
      .filter((o) => o.type === 'blood_bank' && o.verification_status === 'verified')
      .map((bb) => {
        const compatibleUnits = stock
          .filter(
            (b) =>
              b.organization_id === bb.id &&
              b.status === 'available' &&
              b.units_available > 0 &&
              checkClinicalCompatibility(b.blood_group, req.blood_group, req.blood_component)
          )
          .reduce((s, b) => s + b.units_available, 0);
        const distKm = calculateDistanceKm(bb.latitude, bb.longitude, target.lat, target.lng);
        return { bb, compatibleUnits, distKm };
      })
      .filter((c) => c.compatibleUnits > 0)
      .sort((a, b) => a.distKm - b.distKm);

    if (candidates.length === 0) {
      showToast(
        'warning',
        'No compatible stock found',
        `No verified blood bank has available stock compatible with ${req.blood_group} ${req.blood_component}.`
      );
      return;
    }

    const nearest = candidates[0];
    setRouting(true);
    try {
      const url = `https://router.project-osrm.org/route/v1/driving/${nearest.bb.longitude},${nearest.bb.latitude};${target.lng},${target.lat}?overview=full&geometries=geojson`;
      const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) throw new Error(`Routing service responded with ${res.status}`);
      const json = await res.json();
      const route = json?.routes?.[0];
      if (!route?.geometry) throw new Error('No road route found between blood bank and hospital.');

      const distanceKm = Math.round((route.distance / 1000) * 10) / 10;
      const durationMin = Math.max(1, Math.round(route.duration / 60));

      setRouteInfo({
        distanceKm,
        durationMin,
        destinationName: `${nearest.bb.name} → ${req.hospital_name}`,
        geometry: route.geometry as GeoJSON.LineString,
      });

      const bounds = new maplibregl.LngLatBounds();
      (route.geometry.coordinates as [number, number][]).forEach((pt) => bounds.extend(pt));
      mapRef.current?.fitBounds(bounds, { padding: 70, maxZoom: 14 });
      showToast(
        'success',
        'Dispatch route calculated',
        `${nearest.bb.name} (${nearest.compatibleUnits} compatible units) • ${distanceKm} km, ~${durationMin} min.`
      );
    } catch (err) {
      showToast('error', 'Dispatch routing unavailable', (err as Error).message);
    } finally {
      setRouting(false);
    }
  };

  // Real road route via OSRM
  const handleShowRoute = async (target: SelectedFeature) => {
    if (!userLocation) {
      showToast('info', 'Set your location first', 'Click the GPS button to enable driving directions.');
      return;
    }
    setRouting(true);
    try {
      const url = `https://router.project-osrm.org/route/v1/driving/${userLocation[0]},${userLocation[1]};${target.lng},${target.lat}?overview=full&geometries=geojson`;
      const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) throw new Error(`Routing service responded with ${res.status}`);
      const json = await res.json();
      const route = json?.routes?.[0];
      if (!route?.geometry) throw new Error('No road route found between these coordinates.');

      const distanceKm = Math.round((route.distance / 1000) * 10) / 10;
      const durationMin = Math.max(1, Math.round(route.duration / 60));

      setRouteInfo({
        distanceKm,
        durationMin,
        destinationName: target.title,
        geometry: route.geometry as GeoJSON.LineString,
      });

      const bounds = new maplibregl.LngLatBounds();
      (route.geometry.coordinates as [number, number][]).forEach((pt) => bounds.extend(pt));
      mapRef.current?.fitBounds(bounds, { padding: 70, maxZoom: 14 });
      showToast('success', 'Driving route calculated', `${distanceKm} km • ~${durationMin} min via OSRM.`);
    } catch (err) {
      showToast(
        'error',
        'Driving route unavailable',
        (err as Error).message || 'OSRM routing failed. Straight-line distances are not substituted.'
      );
    } finally {
      setRouting(false);
    }
  };

  const handleCityJump = (cityName: string) => {
    const city = INDIAN_CITIES.find((c) => c.name === cityName);
    if (!city) return;
    mapRef.current?.flyTo({ center: [city.longitude, city.latitude], zoom: city.zoom, duration: 800 });
  };

  const handleResetView = () => {
    setRouteInfo(null);
    setSelected(null);
    mapRef.current?.flyTo({
      center: [INDIA_DEFAULT_CENTER[1], INDIA_DEFAULT_CENTER[0]],
      zoom: INDIA_DEFAULT_ZOOM,
      bearing: 0,
      pitch: 0,
      duration: 800,
    });
  };

  const counts = {
    hospitals: filteredGeoJson.hospitals.features.length,
    bloodBanks: filteredGeoJson.bloodBanks.features.length,
    requests: filteredGeoJson.requests.features.length,
    donors: filteredGeoJson.donors.features.length,
  };

  const bloodBankInventory = useMemo(() => {
    if (!selected || selected.kind !== 'blood_bank') return [];
    return stock.filter(
      (b) => b.organization_id === selected.id && b.status === 'available' && b.units_available > 0
    );
  }, [selected, stock]);

  return (
    <div
      className={`relative rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-950 shadow-lg ${className}`}
    >
      {/* Map Canvas */}
      <div ref={containerRef} className="w-full h-full" />

      {/* Tile Provider Error Overlay */}
      {mapError && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-slate-900/80 backdrop-blur-sm p-6 text-center">
          <div className="max-w-sm rounded-xl border border-red-500/40 bg-slate-900 p-5 text-white space-y-3">
            <AlertCircle className="h-7 w-7 text-red-400 mx-auto" />
            <h3 className="font-bold text-sm">Map Tile Provider Error</h3>
            <p className="text-xs text-slate-300">{mapError}</p>
            <button
              type="button"
              onClick={() => {
                setMapError(null);
                mapRef.current?.setStyle(MAP_STYLES[mapAppearance]);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#C62828] hover:bg-red-700 px-3 py-1.5 text-xs font-semibold"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Retry Map Load
            </button>
          </div>
        </div>
      )}

      {/* Top Floating Search & Quick Controls Bar */}
      <div className="absolute top-3 left-3 right-14 z-20 flex flex-wrap items-center gap-2 pointer-events-none">
        <div className="pointer-events-auto flex items-center gap-2 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-1.5 shadow-lg w-full sm:w-72">
          <Search className="h-4 w-4 text-slate-400 shrink-0" />
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search hospital, city, blood group..."
            aria-label="Search map locations"
            className="w-full bg-transparent text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
          />
          {searchInput && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => setSearchInput('')}
              className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <div className="pointer-events-auto flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setFiltersOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 shadow-lg hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <SlidersHorizontal className="h-3.5 w-3.5 text-[#C62828]" />
            Filters
          </button>

          <button
            type="button"
            onClick={() => setMapAppearance((prev) => (prev === 'dark' ? 'light' : 'dark'))}
            aria-label="Toggle light or dark map style"
            title={`Switch to ${mapAppearance === 'dark' ? 'Light' : 'Dark'} Map`}
            className="inline-flex items-center gap-1.5 rounded-xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 shadow-lg hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            {mapAppearance === 'dark' ? (
              <>
                <Sun className="h-3.5 w-3.5 text-amber-400" />
                <span className="hidden sm:inline">Light Map</span>
              </>
            ) : (
              <>
                <Moon className="h-3.5 w-3.5 text-indigo-600" />
                <span className="hidden sm:inline">Dark Map</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleLocate}
            disabled={locating}
            aria-label="Detect current location"
            title="Use my current location"
            className="inline-flex items-center justify-center rounded-xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-slate-200 dark:border-slate-700 p-2 text-slate-800 dark:text-slate-100 shadow-lg hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
          >
            <Navigation className={`h-3.5 w-3.5 text-blue-500 ${locating ? 'animate-pulse' : ''}`} />
          </button>

          <button
            type="button"
            onClick={handleResetView}
            aria-label="Reset map view"
            title="Reset view to India"
            className="inline-flex items-center justify-center rounded-xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-slate-200 dark:border-slate-700 p-2 text-slate-800 dark:text-slate-100 shadow-lg hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setLegendOpen((v) => !v)}
            aria-label="Toggle map legend"
            title="Map Legend"
            className="inline-flex items-center justify-center rounded-xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-slate-200 dark:border-slate-700 p-2 text-slate-800 dark:text-slate-100 shadow-lg hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <Layers className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Filter Sidebar (Desktop) / Sheet (Mobile) */}
      {filtersOpen && (
        <div className="absolute top-16 left-3 bottom-12 z-20 w-[calc(100%-1.5rem)] sm:w-64 max-h-[calc(100%-5rem)] overflow-y-auto rounded-xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-slate-200 dark:border-slate-700 shadow-xl p-4 space-y-4 text-xs">
          <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2">
            <span className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
              <SlidersHorizontal className="h-3.5 w-3.5 text-[#C62828]" /> Operational Filters
            </span>
            <button
              type="button"
              onClick={() => setFiltersOpen(false)}
              className="text-slate-400 hover:text-slate-700 dark:hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* City Quick Jump */}
          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              Quick Jump City
            </label>
            <select
              defaultValue=""
              onChange={(e) => handleCityJump(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
            >
              <option value="">Select city...</option>
              {INDIAN_CITIES.map((c) => (
                <option key={`${c.state}-${c.name}`} value={c.name}>
                  {c.name} ({c.state})
                </option>
              ))}
            </select>
          </div>

          {/* Blood Group */}
          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              Blood Group
            </label>
            <div className="grid grid-cols-3 gap-1">
              {BLOOD_GROUPS.map((bg) => (
                <button
                  key={bg}
                  type="button"
                  onClick={() => setBloodGroup(bg)}
                  className={`py-1 rounded-md text-[11px] font-bold transition-colors ${
                    bloodGroup === bg
                      ? 'bg-[#C62828] text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  {bg}
                </button>
              ))}
            </div>
          </div>

          {/* Radius Filter */}
          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              Search Radius {userLocation ? '' : '(use GPS first)'}
            </label>
            <div className="flex flex-wrap gap-1">
              {[0, 2, 5, 10, 25].map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setRadiusKm(r)}
                  className={`px-2 py-1 rounded-md text-[11px] font-semibold ${
                    radiusKm === r
                      ? 'bg-blue-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {r === 0 ? 'All' : `${r} km`}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1.5 mt-2">
              <input
                type="number"
                min={1}
                max={500}
                value={customRadius}
                onChange={(e) => setCustomRadius(e.target.value)}
                className="w-20 rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-1 text-[11px] text-slate-900 dark:text-slate-100"
                placeholder="km"
              />
              <button
                type="button"
                onClick={() => {
                  const n = Number(customRadius);
                  if (n > 0 && n <= 500) setRadiusKm(n);
                }}
                className="px-2 py-1 rounded-md bg-slate-800 dark:bg-slate-700 text-white text-[11px] font-semibold"
              >
                Apply km
              </button>
            </div>
          </div>

          {/* Layers */}
          <div className="space-y-2 border-t border-slate-200 dark:border-slate-800 pt-3">
            <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Map Layers
            </span>
            <label className="flex items-center justify-between cursor-pointer">
              <span className="flex items-center gap-2 text-slate-700 dark:text-slate-200">
                <span className="h-2.5 w-2.5 rounded-full bg-blue-600" /> Hospitals
              </span>
              <span className="flex items-center gap-2">
                <span className="text-[10px] text-slate-400">{counts.hospitals}</span>
                <input
                  type="checkbox"
                  checked={showHospitals}
                  onChange={(e) => setShowHospitals(e.target.checked)}
                  className="accent-blue-600"
                />
              </span>
            </label>
            <label className="flex items-center justify-between cursor-pointer">
              <span className="flex items-center gap-2 text-slate-700 dark:text-slate-200">
                <span className="h-2.5 w-2.5 rounded-full bg-purple-600" /> Blood Banks
              </span>
              <span className="flex items-center gap-2">
                <span className="text-[10px] text-slate-400">{counts.bloodBanks}</span>
                <input
                  type="checkbox"
                  checked={showBloodBanks}
                  onChange={(e) => setShowBloodBanks(e.target.checked)}
                  className="accent-purple-600"
                />
              </span>
            </label>
            <label className="flex items-center justify-between cursor-pointer">
              <span className="flex items-center gap-2 text-slate-700 dark:text-slate-200">
                <span className="h-2.5 w-2.5 rounded-full bg-red-600" /> Emergency Requests
              </span>
              <span className="flex items-center gap-2">
                <span className="text-[10px] text-slate-400">{counts.requests}</span>
                <input
                  type="checkbox"
                  checked={showRequests}
                  onChange={(e) => setShowRequests(e.target.checked)}
                  className="accent-red-600"
                />
              </span>
            </label>
            <label className="flex items-center justify-between cursor-pointer">
              <span className="flex items-center gap-2 text-slate-700 dark:text-slate-200">
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-600" /> Donors (Approx.)
              </span>
              <span className="flex items-center gap-2">
                <span className="text-[10px] text-slate-400">{counts.donors}</span>
                <input
                  type="checkbox"
                  checked={showDonors}
                  onChange={(e) => setShowDonors(e.target.checked)}
                  className="accent-emerald-600"
                />
              </span>
            </label>
            <label className="flex items-center justify-between cursor-pointer pt-1">
              <span className="text-slate-700 dark:text-slate-200 font-medium">Verified Only</span>
              <input
                type="checkbox"
                checked={verifiedOnly}
                onChange={(e) => setVerifiedOnly(e.target.checked)}
                className="accent-[#C62828]"
              />
            </label>
          </div>
        </div>
      )}

      {/* Legend Popover */}
      {legendOpen && (
        <div className="absolute bottom-14 left-3 z-20 rounded-xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-slate-200 dark:border-slate-700 shadow-xl p-3 text-[11px] space-y-1.5 text-slate-700 dark:text-slate-200">
          <div className="font-bold text-slate-900 dark:text-white mb-1">Map Legend</div>
          <div className="flex items-center gap-2"><span className="h-3 w-3 rounded-full bg-blue-600 border border-white" /> Verified Hospital</div>
          <div className="flex items-center gap-2"><span className="h-3 w-3 rounded-full bg-purple-600 border border-white" /> Certified Blood Bank</div>
          <div className="flex items-center gap-2"><span className="h-3 w-3 rounded-full bg-red-600 border border-white" /> Active Emergency Request</div>
          <div className="flex items-center gap-2"><span className="h-3 w-3 rounded-full bg-emerald-600 border border-white" /> Consented Donor (Approx. ~1 km)</div>
          <div className="flex items-center gap-2"><span className="h-1 w-4 bg-red-600 rounded" /> OSRM Driving Route</div>
          <div className="text-[10px] text-slate-400 pt-1 border-t border-slate-200 dark:border-slate-800">
            Map tiles: OpenFreeMap / OpenStreetMap
          </div>
        </div>
      )}

      {/* Active Driving Route Pill */}
      {routeInfo && (
        <div className="absolute top-16 right-3 z-20 rounded-xl bg-slate-900/95 text-white border border-red-500/40 shadow-xl px-3.5 py-2.5 text-xs flex items-center gap-3">
          <Route className="h-4 w-4 text-red-400 shrink-0" />
          <div>
            <div className="font-bold">{routeInfo.distanceKm} km • ~{routeInfo.durationMin} min drive</div>
            <div className="text-[11px] text-slate-300 truncate max-w-[180px]">
              To {routeInfo.destinationName} (OSRM)
            </div>
          </div>
          <button
            type="button"
            onClick={() => setRouteInfo(null)}
            aria-label="Clear route"
            className="text-slate-400 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Marker Inspection Panel (Desktop card / Mobile bottom sheet) */}
      {selected && (
        <div className="absolute bottom-3 left-3 right-3 sm:left-auto sm:right-3 sm:bottom-10 sm:w-80 z-30 rounded-2xl bg-white/98 dark:bg-slate-900/98 backdrop-blur-md border border-slate-200 dark:border-slate-700 shadow-2xl p-4 space-y-3 text-xs">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-2.5 min-w-0">
              <div
                className={`h-9 w-9 rounded-xl flex items-center justify-center shrink-0 text-white ${
                  selected.kind === 'hospital'
                    ? 'bg-blue-600'
                    : selected.kind === 'blood_bank'
                    ? 'bg-purple-600'
                    : selected.kind === 'request'
                    ? 'bg-red-600'
                    : 'bg-emerald-600'
                }`}
              >
                {selected.kind === 'hospital' ? (
                  <Building2 className="h-4 w-4" />
                ) : selected.kind === 'blood_bank' ? (
                  <Droplet className="h-4 w-4" />
                ) : selected.kind === 'request' ? (
                  <AlertCircle className="h-4 w-4" />
                ) : (
                  <Heart className="h-4 w-4" />
                )}
              </div>
              <div className="min-w-0">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  {selected.kind.replace('_', ' ')}
                </span>
                <h3 className="font-bold text-sm text-slate-900 dark:text-white leading-snug">
                  {selected.title}
                </h3>
                {selected.subtitle && (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">{selected.subtitle}</p>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSelected(null)}
              aria-label="Close marker panel"
              className="text-slate-400 hover:text-slate-700 dark:hover:text-white p-0.5"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {(selected.kind === 'hospital' || selected.kind === 'blood_bank') && (() => {
            const org = selected.data as Organization;
            return (
              <div className="space-y-2 border-t border-slate-100 dark:border-slate-800 pt-2.5 text-slate-600 dark:text-slate-300">
                <div className="flex items-center gap-1.5">
                  <ShieldCheck
                    className={`h-3.5 w-3.5 ${
                      org.verification_status === 'verified' ? 'text-emerald-500' : 'text-amber-500'
                    }`}
                  />
                  <span className="font-semibold capitalize">{org.verification_status} facility</span>
                  <span className="text-slate-400">• {org.license_number}</span>
                </div>
                <div className="flex items-start gap-1.5">
                  <MapPin className="h-3.5 w-3.5 text-slate-400 shrink-0 mt-0.5" />
                  <span>{org.address}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <Phone className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                  <span>{org.phone}</span>
                </div>
                {selected.kind === 'blood_bank' && (
                  <div className="pt-1">
                    <div className="text-[10px] font-bold uppercase text-slate-500 mb-1">
                      Available Component Inventory
                    </div>
                    {bloodBankInventory.length > 0 ? (
                      <div className="flex flex-wrap gap-1">
                        {bloodBankInventory.map((b) => (
                          <span
                            key={b.id}
                            className="px-2 py-0.5 rounded bg-purple-100 dark:bg-purple-950 text-purple-800 dark:text-purple-300 font-bold text-[10px]"
                          >
                            {b.blood_group}: {b.units_available}u
                          </span>
                        ))}
                      </div>
                    ) : (
                      <span className="text-[11px] text-slate-400">No active batch records available.</span>
                    )}
                  </div>
                )}
              </div>
            );
          })()}

          {selected.kind === 'request' && (() => {
            const req = selected.data as BloodRequest;
            return (
              <div className="space-y-2 border-t border-slate-100 dark:border-slate-800 pt-2.5 text-slate-600 dark:text-slate-300">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-red-600 dark:text-red-400 uppercase text-[10px]">
                    Urgency: {req.urgency}
                  </span>
                  <span className="capitalize px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-semibold">
                    {req.status.replace(/_/g, ' ')}
                  </span>
                </div>
                <div>
                  Need <strong>{req.units_needed} unit(s)</strong> of <strong>{req.blood_group}</strong> ({req.blood_component})
                </div>
                <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                  <Clock className="h-3.5 w-3.5" />
                  <span>Needed by {new Date(req.needed_by).toLocaleString()}</span>
                </div>
                <Link
                  to={`/hospital/requests/${req.id}`}
                  className="block text-center rounded-lg bg-[#C62828] hover:bg-red-700 text-white py-1.5 font-semibold"
                >
                  Open Request Coordination
                </Link>
                <button
                  type="button"
                  onClick={() => handleRouteFromNearestBloodBank(selected)}
                  disabled={routing}
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-purple-300 dark:border-purple-800 bg-purple-50 dark:bg-purple-950/60 hover:bg-purple-100 dark:hover:bg-purple-900/60 text-purple-800 dark:text-purple-200 py-1.5 font-semibold text-[11px] disabled:opacity-50"
                >
                  <Route className="h-3.5 w-3.5" />
                  Route from Nearest Stocked Bank
                </button>
              </div>
            );
          })()}

          {selected.kind === 'donor' && (() => {
            const donor = selected.data as DonorProfile;
            return (
              <div className="space-y-2 border-t border-slate-100 dark:border-slate-800 pt-2.5 text-slate-600 dark:text-slate-300">
                <div className="flex items-center justify-between">
                  <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                    Available • Consented
                  </span>
                  <span className="text-[11px]">Radius: {donor.travel_radius_km} km</span>
                </div>
                <p className="text-[11px] text-slate-500">
                  Privacy shield active: marker shows approximate area only (~1 km offset). Exact home address and contact details are never exposed publicly.
                </p>
              </div>
            );
          })()}

          {/* Distance & Driving Route Action */}
          <div className="flex items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            {selected.distanceKm !== null && selected.distanceKm !== undefined && (
              <span className="text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                ~{selected.distanceKm} km away
              </span>
            )}
            <button
              type="button"
              onClick={() => handleShowRoute(selected)}
              disabled={routing}
              className="ml-auto inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-700 text-white px-3 py-1.5 font-semibold text-[11px] disabled:opacity-50"
            >
              <Route className="h-3.5 w-3.5" />
              {routing ? 'Routing...' : 'Show Driving Route'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
