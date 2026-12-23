/**
 * TCFD rig board map: a north-up map beside the status tiles with the rig, the active call and the road route between
 * them, with distance, time to go and arrival time. It frames the rig and the call together and keeps them framed as
 * the rig moves, until someone pans or zooms it. RECENTER, a new call or two minutes without a touch bring the framing
 * back.
 *
 * The route comes from the Resgrid server's own routing (`GET /Routing/GetCallRoute`), asked again only after the rig
 * has driven a fair way, never while it is parked. With no road route (no signal, or the server has none) it shows a
 * dashed straight line and the straight-line distance.
 */
import { getCallRoute, isNetworkError } from '@resgrid/api';
import { logger } from '@resgrid/core';
import { getDataApiContext } from '@resgrid/data';
import { useTranslation } from '@resgrid/i18n';
import { useCurrentLocation } from '@resgrid/location';
import { Camera, type CameraRef, CircleLayer, LineLayer, type MapCameraChangedEvent, MapView, ShapeSource } from '@resgrid/maps';
import { Crosshair } from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { boundsOf, distanceMeters, formatArrival, formatDistance, formatDuration, isValidLatLng, type LngLat, parseRouteLine, type RouteOrigin, shouldRequestRoute } from './rig-geo';
import { RigMapLayersButton, RigMapLayerShapes, useRigMapLayers } from './rig-layers';

export interface RigMapProps {
  callId: string | null;
  callLatitude: number | null;
  callLongitude: number | null;
  unitId: string | null;
  /** A short map (tablet upright): less padding, so the framing still has room. */
  compact?: boolean;
}

interface RouteState extends RouteOrigin {
  line: LngLat[] | null;
  distanceMeters: number;
  durationSeconds: number | null;
  isEstimate: boolean;
  attribution: string | null;
}

const PANEL_BACKGROUND = 'rgba(11, 18, 32, 0.9)';
const PANEL_BORDER = '#24324d';
const MUTED_TEXT = '#9fb0c8';
const ROUTE_COLOR = '#60a5fa';
const RIG_COLOR = '#2563eb';
const CALL_COLOR = '#dc2626';
// top, right, bottom, left: room at the bottom for the distance card
const FIT_PADDING: [number, number, number, number] = [60, 50, 120, 50];
const FIT_PADDING_COMPACT: [number, number, number, number] = [24, 40, 110, 40];
const SINGLE_POINT_ZOOM = 14;
const REFIT_MS = 15 * 1000;
const REFIT_METERS = 80;
const TICK_MS = 15 * 1000;
const RECENTER_AFTER_MS = 2 * 60 * 1000;
// "Finished loading" may never come while tiles fail (no signal, refused by the map server): frame the rig anyway.
const MAP_READY_FALLBACK_MS = 4 * 1000;
// Before the first GPS fix or call: Illinois, roughly
const FALLBACK_CENTER: LngLat = [-89.2, 40.0];

const lineFeature = (coordinates: LngLat[] | null): GeoJSON.Feature<GeoJSON.LineString> | null => (coordinates ? { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates } } : null);

const pointFeature = (coordinates: LngLat | null): GeoJSON.Feature<GeoJSON.Point> | null => (coordinates ? { type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates } } : null);

export const RigMap: React.FC<RigMapProps> = ({ callId, callLatitude, callLongitude, unitId, compact = false }) => {
  const { t } = useTranslation();
  const cameraRef = useRef<CameraRef>(null);
  const location = useCurrentLocation();
  const rigLayers = useRigMapLayers();
  const latitude = location?.latitude ?? null;
  const longitude = location?.longitude ?? null;
  const heading = location?.heading ?? null;

  const [isMapReady, setIsMapReady] = useState(false);
  const [autoFit, setAutoFit] = useState(true);
  const [route, setRoute] = useState<RouteState | null>(null);
  // Why there is no road route: no answer at all (no signal), or the server answered without one.
  const [routeProblem, setRouteProblem] = useState<'offline' | 'unavailable' | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const mounted = useRef(true);
  const inFlight = useRef(false);
  const lastFailureAt = useRef<number | null>(null);
  const currentCallId = useRef<string | null>(callId);
  const lastFit = useRef<{ at: number; key: string; lat: number; lng: number } | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const lastPanAt = useRef(0);

  const rigPoint = useMemo<LngLat | null>(() => (latitude !== null && longitude !== null && isValidLatLng(latitude, longitude) ? [longitude, latitude] : null), [latitude, longitude]);
  const callPoint = useMemo<LngLat | null>(
    () => (callId && callLatitude !== null && callLongitude !== null && isValidLatLng(callLatitude, callLongitude) ? [callLongitude, callLatitude] : null),
    [callId, callLatitude, callLongitude]
  );

  useEffect(() => {
    mounted.current = true;
    const timer = setInterval(() => setNow(Date.now()), TICK_MS);

    return () => {
      mounted.current = false;
      clearInterval(timer);
      abortRef.current?.abort();
    };
  }, []);

  // A different call (or none) drops the old route and any request still out for it.
  useEffect(() => {
    currentCallId.current = callId;
    abortRef.current?.abort();
    abortRef.current = null;
    inFlight.current = false;
    lastFailureAt.current = null;
    setRouteProblem(null);
    setAutoFit(true);
    setRoute((current) => (current && current.callId !== callId ? null : current));
  }, [callId]);

  // Ask the server for the road route when there is a call, and again once the rig has moved on.
  useEffect(() => {
    const nowMs = Date.now();

    if (!callId || !callPoint || latitude === null || longitude === null) return;

    if (!shouldRequestRoute({ callId, latitude, longitude, nowMs, current: route, lastFailureAt: lastFailureAt.current, inFlight: inFlight.current })) return;
    const origin: RouteOrigin = { callId, latitude, longitude, requestedAt: nowMs };
    const controller = new AbortController();
    abortRef.current = controller;
    inFlight.current = true;
    getCallRoute(getDataApiContext(), { callId, latitude, longitude, ...(heading !== null && heading >= 0 ? { heading } : {}), ...(unitId ? { unitId } : {}) }, { signal: controller.signal })
      .then((result) => {
        const data = result?.Data;
        const line = parseRouteLine(data?.Geometry);

        if (!data || (!line && !(data.DistanceMeters > 0))) throw new Error('The server returned no route');

        if (!mounted.current || currentCallId.current !== origin.callId) return;
        lastFailureAt.current = null;
        setRouteProblem(null);
        const next: RouteState = {
          ...origin,
          line,
          distanceMeters: data.DistanceMeters,
          durationSeconds: Number.isFinite(data.DurationSeconds) && data.DurationSeconds > 0 ? data.DurationSeconds : null,
          isEstimate: data.IsEstimate === true,
          attribution: data.Attribution || null,
        };

        // The server's router didn't answer this time: a road route already on the map beats its straight line.
        if (next.isEstimate && route && !route.isEstimate && route.callId === origin.callId) {
          lastFailureAt.current = Date.now();

          return;
        }
        setRoute(next);
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted || !mounted.current) return;
        const answered = !isNetworkError(error);
        // No signal: try again in 30 s. The server answered without a route: wait 5 minutes instead.
        lastFailureAt.current = Date.now() + (answered ? 270 * 1000 : 0);
        setRouteProblem(answered ? 'unavailable' : 'offline');
        logger.warn({ message: 'Rig map: could not get the route to the call', context: { error: error instanceof Error ? error.message : typeof error } });
      })
      .finally(() => {
        if (abortRef.current === controller) {
          abortRef.current = null;
          inFlight.current = false;
        }
      });
    // `now` ticks every 15 s so a failed request is retried even while the rig sits still.
  }, [callId, callPoint, latitude, longitude, heading, unitId, route, now]);

  // Everything the framing should show: the rig, the call and the whole route.
  const fitPoints = useMemo<LngLat[]>(() => {
    const points: LngLat[] = [];

    if (rigPoint) points.push(rigPoint);

    if (callPoint) points.push(callPoint);

    if (route?.line) points.push(...route.line);

    return points;
  }, [rigPoint, callPoint, route]);

  const frame = useCallback(
    (key: string) => {
      const camera = cameraRef.current;

      if (!camera) return;
      const bounds = boundsOf(fitPoints);

      if (bounds) {
        camera.fitBounds(bounds.ne, bounds.sw, compact ? FIT_PADDING_COMPACT : FIT_PADDING, 800);
      } else {
        const single = rigPoint ?? callPoint;

        if (!single) return;
        camera.setCamera({ centerCoordinate: single, zoomLevel: SINGLE_POINT_ZOOM, animationDuration: 800, animationMode: 'easeTo' });
      }

      lastFit.current = { at: Date.now(), key, lat: latitude ?? 0, lng: longitude ?? 0 };
    },
    [fitPoints, rigPoint, callPoint, latitude, longitude, compact]
  );

  // Re-frame for a new call or route at once, and as the rig moves (at most every 15 s or 80 m).
  const framingKey = `${callId ?? ''}|${route?.requestedAt ?? 0}|${rigPoint ? 1 : 0}|${callPoint ? 1 : 0}`;

  useEffect(() => {
    if (!isMapReady || !autoFit) return;
    const last = lastFit.current;
    const moved = last && latitude !== null && longitude !== null ? distanceMeters(last.lat, last.lng, latitude, longitude) : 0;

    if (!last || last.key !== framingKey || Date.now() - last.at >= REFIT_MS || moved >= REFIT_METERS) frame(framingKey);
  }, [isMapReady, autoFit, framingKey, latitude, longitude, frame]);

  const handleMapReady = useCallback(() => setIsMapReady(true), []);

  useEffect(() => {
    const timer = setTimeout(handleMapReady, MAP_READY_FALLBACK_MS);

    return () => clearTimeout(timer);
  }, [handleMapReady]);

  const handleCameraChanged = useCallback((event: MapCameraChangedEvent) => {
    if (!event.isUserInteraction) return;
    lastPanAt.current = Date.now();
    setAutoFit(false);
  }, []);

  const handleRecenter = useCallback(() => {
    lastFit.current = null;
    setAutoFit(true);
  }, []);

  // `now` ticks every 15 s.
  useEffect(() => {
    if (!autoFit && now - lastPanAt.current >= RECENTER_AFTER_MS) handleRecenter();
  }, [autoFit, now, handleRecenter]);

  // Route line: the road route, or a dashed straight line when there isn't one.
  const roadLine = route?.line && !route.isEstimate ? route.line : null;
  const straightLine = !roadLine && rigPoint && callPoint ? (route?.line ?? [rigPoint, callPoint]) : null;
  const roadShape = useMemo(() => lineFeature(roadLine), [roadLine]);
  const straightShape = useMemo(() => lineFeature(straightLine), [straightLine]);
  const rigShape = useMemo(() => pointFeature(rigPoint), [rigPoint]);
  const callShape = useMemo(() => pointFeature(callPoint), [callPoint]);

  // The card in the corner.
  let title = '';
  let detail = '';

  if (!callId) {
    title = t('tcfd_rig.no_call');
  } else if (!callPoint) {
    title = t('tcfd_rig.no_call_location');
    detail = t('tcfd_rig.use_navigate');
  } else if (!rigPoint || latitude === null || longitude === null) {
    title = t('tcfd_rig.waiting_gps');
  } else if (route && !route.isEstimate) {
    const elapsed = (now - route.requestedAt) / 1000;
    const remaining = route.durationSeconds !== null ? Math.max(0, route.durationSeconds - elapsed) : null;
    title = remaining !== null ? `${formatDistance(route.distanceMeters)} · ${formatDuration(remaining)}` : formatDistance(route.distanceMeters);
    detail = route.durationSeconds !== null ? t('tcfd_rig.arrive', { time: formatArrival(route.requestedAt, route.durationSeconds) }) : '';
  } else {
    const straight = distanceMeters(latitude, longitude, callPoint[1], callPoint[0]);
    title = t('tcfd_rig.straight_line', { distance: formatDistance(straight) });
    detail =
      route?.isEstimate || routeProblem === 'unavailable' ? t('tcfd_rig.no_road_route') : routeProblem === 'offline' ? t('tcfd_rig.route_offline') : t('tcfd_rig.getting_route');
  }

  const source = route?.attribution && !route.isEstimate ? t('tcfd_rig.route_by', { source: route.attribution }) : '';
  const initialCenter = rigPoint ?? callPoint ?? FALLBACK_CENTER;
  const initialZoom = rigPoint || callPoint ? SINGLE_POINT_ZOOM : 6;

  return (
    <View style={styles.container}>
      <MapView
        style={styles.map}
        rotateEnabled={false}
        pitchEnabled={false}
        compassEnabled={false}
        attributionPosition="top-left"
        // The app's own map stays mounted under the board; a second SurfaceView over it can be hidden behind it.
        androidTexture
        onDidFinishLoadingMap={handleMapReady}
        onCameraChanged={handleCameraChanged}
        testID="tcfd-rig-map"
      >
        <Camera ref={cameraRef} defaultSettings={{ centerCoordinate: initialCenter, zoomLevel: initialZoom }} />

        {/* Hydrants, stations and the other department layers, under the route, the rig and the call. */}
        <RigMapLayerShapes rigLayers={rigLayers} />

        {roadShape ? (
          <ShapeSource id="tcfd-rig-route" shape={roadShape}>
            <LineLayer id="tcfd-rig-route-casing" style={{ lineColor: '#0b1220', lineWidth: 10, lineCap: 'round', lineJoin: 'round' }} />
            <LineLayer id="tcfd-rig-route-line" style={{ lineColor: ROUTE_COLOR, lineWidth: 6, lineCap: 'round', lineJoin: 'round' }} />
          </ShapeSource>
        ) : null}

        {straightShape ? (
          <ShapeSource id="tcfd-rig-straight" shape={straightShape}>
            <LineLayer id="tcfd-rig-straight-line" style={{ lineColor: '#94a3b8', lineWidth: 3, lineDasharray: [2, 2] }} />
          </ShapeSource>
        ) : null}

        {callShape ? (
          <ShapeSource id="tcfd-rig-call" shape={callShape}>
            <CircleLayer id="tcfd-rig-call-dot" style={{ circleRadius: 11, circleColor: CALL_COLOR, circleStrokeColor: '#ffffff', circleStrokeWidth: 3 }} />
          </ShapeSource>
        ) : null}

        {rigShape ? (
          <ShapeSource id="tcfd-rig-truck" shape={rigShape}>
            <CircleLayer id="tcfd-rig-truck-halo" style={{ circleRadius: 16, circleColor: RIG_COLOR, circleOpacity: 0.25 }} />
            <CircleLayer id="tcfd-rig-truck-dot" style={{ circleRadius: 9, circleColor: RIG_COLOR, circleStrokeColor: '#ffffff', circleStrokeWidth: 3 }} />
          </ShapeSource>
        ) : null}
      </MapView>

      {/* Distance / time card */}
      <View style={styles.card} pointerEvents="none">
        <Text style={styles.cardTitle} numberOfLines={1}>
          {title}
        </Text>
        {detail ? (
          <Text style={styles.cardDetail} numberOfLines={1}>
            {detail}
          </Text>
        ) : null}
        {source ? (
          <Text style={styles.cardSource} numberOfLines={1}>
            {source}
          </Text>
        ) : null}
      </View>

      {/* Key */}
      <View style={styles.legend} pointerEvents="none">
        <View style={StyleSheet.flatten([styles.legendDot, { backgroundColor: RIG_COLOR }])} />
        <Text style={styles.legendText}>{t('tcfd_rig.legend_rig')}</Text>
        <View style={StyleSheet.flatten([styles.legendDot, { backgroundColor: CALL_COLOR }])} />
        <Text style={styles.legendText}>{t('tcfd_rig.legend_call')}</Text>
      </View>

      <View style={styles.mapButtons} pointerEvents="box-none">
        {autoFit ? null : (
          <Pressable style={styles.recenter} onPress={handleRecenter} accessibilityRole="button" testID="tcfd-rig-map-recenter">
            <View>
              <Crosshair size={22} color="#ffffff" />
            </View>
            <Text style={styles.recenterText}>{t('tcfd_rig.recenter')}</Text>
          </Pressable>
        )}
        <RigMapLayersButton rigLayers={rigLayers} />
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0b1220' },
  map: { flex: 1 },
  card: {
    position: 'absolute',
    left: 10,
    bottom: 10,
    right: 136,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: PANEL_BACKGROUND,
    borderWidth: 1,
    borderColor: PANEL_BORDER,
  },
  cardTitle: { color: '#ffffff', fontSize: 26, fontWeight: '800' },
  cardDetail: { color: '#ffffff', fontSize: 17, fontWeight: '600', marginTop: 2 },
  cardSource: { color: MUTED_TEXT, fontSize: 12, marginTop: 4 },
  legend: {
    position: 'absolute',
    right: 10,
    bottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: PANEL_BACKGROUND,
  },
  legendDot: { width: 12, height: 12, borderRadius: 6, borderWidth: 2, borderColor: '#ffffff', marginRight: 6 },
  legendText: { color: '#ffffff', fontSize: 13, fontWeight: '700', marginRight: 8 },
  mapButtons: { position: 'absolute', right: 10, top: 10, flexDirection: 'row', gap: 8 },
  recenter: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 52,
    paddingHorizontal: 18,
    borderRadius: 12,
    backgroundColor: '#1e3a8a',
  },
  recenterText: { color: '#ffffff', fontSize: 17, fontWeight: '800', marginLeft: 8 },
});
