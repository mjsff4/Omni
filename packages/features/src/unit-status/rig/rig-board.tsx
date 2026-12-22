/**
 * TCFD rig board: a full-screen, glove-friendly board for the rig's mounted tablet. Every status the unit can set is a
 * big coloured tile, with the unit, its current status and time in it, the active call and GPS health across the top.
 * A map with the rig, the call and the route sits beside the tiles (TILES ONLY hides it). Tapping a tile opens the
 * shared unit status sheet (destinations, notes, GPS, hold-to-confirm, offline queueing), so dispatch sees exactly what
 * the regular status buttons send. The screen stays awake while the board is up; the only way off it is the held exit.
 */
import { pushRoutePath } from '@resgrid/core/navigation/route-paths';
import { parseUtcMs } from '@resgrid/core';
import { callLocationTarget, callPoint, callRoutes, revealedCallText } from '@resgrid/features/calls';
import { useNavigationHandoff } from '@resgrid/features/contacts';
import { useInAppNavigationAvailable } from '@resgrid/features/navigation/hooks/use-in-app-navigation';
import { getOfferedStatuses, HoldToConfirmButton, readableColors, type StatusOption, toOptionId, UnitStatusSheet, useStatusContext } from '@resgrid/features/status';
import { useTranslation } from '@resgrid/i18n';
import { getRecentLocation, useCurrentLocation } from '@resgrid/location';
import { useToast } from '@resgrid/ui';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { router } from 'expo-router';
import { LayoutGrid, ListChecks, LogOut, Map as MapIcon, Navigation, Siren } from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { type LayoutChangeEvent, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useActiveUnit } from '../hooks/use-active-unit';
import { columnsBesideMap, columnsFor, columnsUpright, formatClock, formatElapsed, type GpsHealth, MAX_TILES_BESIDE_MAP, tileFontSizeFor } from './rig-geo';
import { RigMap } from './rig-map';
import { minimizeRigBoard, useRigModeStore } from './rig-mode-store';
import { useRigCall } from './use-rig-dispatch';

const BOARD_BACKGROUND = '#0b1220';
const PANEL_BACKGROUND = '#162033';
const PANEL_BORDER = '#24324d';
const MUTED_TEXT = '#9fb0c8';
const TICK_MS = 5000;
const TILE_GAP = 10;
const KEEP_AWAKE_TAG = 'tcfd-rig-board';

interface SheetRequest {
  statusId: string | number;
}

export const RigBoard: React.FC = () => {
  const { t } = useTranslation();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const handoff = useNavigationHandoff();
  const inAppNavigation = useInAppNavigationAvailable();
  const context = useStatusContext();
  const { unitId, unit, unitInfo, statuses, status } = useActiveUnit();
  const location = useCurrentLocation();
  const mapHidden = useRigModeStore((state) => state.mapHidden);

  const [now, setNow] = useState(() => Date.now());
  const { call, isNew: isNewCall, otherCount } = useRigCall(unitId, context.activeCallId, now);
  const [showAll, setShowAll] = useState(false);
  const [sheet, setSheet] = useState<SheetRequest | null>(null);
  const [gridSize, setGridSize] = useState({ width: 0, height: 0 });

  useEffect(() => {
    void activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(() => undefined);
    const timer = setInterval(() => setNow(Date.now()), TICK_MS);

    return () => {
      clearInterval(timer);
      void deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => undefined);
    };
  }, []);

  // A new status brings its own next statuses; go back to the narrowed list.
  useEffect(() => setShowAll(false), [status.statusId]);

  const handleGridLayout = useCallback((event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setGridSize((current) => (Math.abs(current.width - width) < 1 && Math.abs(current.height - height) < 1 ? current : { width, height }));
  }, []);

  const offered = useMemo(() => getOfferedStatuses(statuses, status.statusId, showAll), [showAll, status.statusId, statuses]);
  const canNarrow = useMemo(() => showAll && getOfferedStatuses(statuses, status.statusId, false).isRestricted, [showAll, status.statusId, statuses]);
  const currentColors = readableColors(status.color, '#334155');
  const statusSince = parseUtcMs(status.timestampUtc);

  const gpsHealth: GpsHealth = getRecentLocation({ maxAgeMs: 60_000, maxAccuracyMeters: 50, now }) ? 'good' : getRecentLocation({ maxAgeMs: 300_000, maxAccuracyMeters: 10_000, now }) ? 'stale' : 'none';
  const gpsColor = gpsHealth === 'good' ? '#22c55e' : gpsHealth === 'stale' ? '#f59e0b' : '#ef4444';
  const gpsLabel = gpsHealth === 'none' ? t('tcfd_rig.gps_none') : gpsHealth === 'stale' ? t('tcfd_rig.gps_stale') : t('tcfd_rig.gps_ok', { meters: Math.round(location?.accuracy ?? 0) });

  const callName = call ? (revealedCallText(call, 'Name') ?? '') : '';
  const callAddress = call ? (revealedCallText(call, 'Address') ?? '') : '';
  const callTitle = call ? `${call.Number ? `#${call.Number} ` : ''}${callName}` : t('tcfd_rig.no_call');
  const point = useMemo(() => (call ? callPoint(call) : null), [call]);
  const target = useMemo(() => (call ? callLocationTarget(call) : null), [call]);

  const openSheet = useCallback((option: StatusOption) => setSheet({ statusId: option.Id }), []);

  const handleNavigate = useCallback(async () => {
    if (!target) return;
    // In-app turn-by-turn is a screen of the app: tuck the board away so it shows. An outside app opens over the board.
    if (inAppNavigation) minimizeRigBoard();
    const opened = await handoff.navigateTo(target);

    if (!opened) toast.error(t('map.failed_to_open_maps'));
  }, [handoff, inAppNavigation, t, target, toast]);

  const handleOpenCall = useCallback(() => {
    if (!call) return;
    minimizeRigBoard();
    pushRoutePath(router, callRoutes.callDetail(call.CallId));
  }, [call]);

  const handleToggleMap = useCallback(() => {
    const { mapHidden: hidden, setMapHidden } = useRigModeStore.getState();
    setMapHidden(!hidden);
  }, []);

  const handleExit = useCallback(() => {
    useRigModeStore.getState().setEnabled(false);
    toast.info(t('tcfd_rig.exited'));
  }, [t, toast]);

  const tiles = offered.offered;
  const showMap = !mapHidden && !!unitId && tiles.length > 0 && tiles.length <= MAX_TILES_BESIDE_MAP;
  // Upright, the top bar takes two rows and the map goes above the tiles.
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const upright = windowHeight > windowWidth;
  const columns = upright ? columnsUpright(tiles.length) : showMap ? columnsBesideMap(tiles.length) : columnsFor(tiles.length);
  const rows: StatusOption[][] = [];

  for (let i = 0; i < tiles.length; i += columns) rows.push(tiles.slice(i, i + columns));
  const rowCount = Math.max(rows.length, 1);
  const tileWidth = gridSize.width > 0 ? (gridSize.width - TILE_GAP * (columns - 1)) / columns : 200;
  const tileHeight = gridSize.height > 0 ? (gridSize.height - 16 - TILE_GAP * (rowCount - 1)) / rowCount : 120;
  const unitName = unit?.Name ?? unitInfo?.Name ?? '';
  const groupName = unit?.GroupName ?? unitInfo?.GroupName ?? '';
  const currentText = status.isPending && status.pendingText ? status.pendingText : status.text;

  const unitPanel = (
    <View style={StyleSheet.flatten([styles.panel, styles.unitPanel, upright ? styles.panelUpright : null])}>
      <Text style={styles.unitName} numberOfLines={1}>
        {unitName || t('tcfd_rig.no_unit')}
      </Text>
      <Text style={styles.mutedText} numberOfLines={1}>
        {groupName}
      </Text>
    </View>
  );
  const statusPanel = (
    <View style={StyleSheet.flatten([styles.panel, styles.statusPanel, upright ? styles.panelUpright : null, { backgroundColor: currentColors.backgroundColor }])}>
      <Text style={StyleSheet.flatten([styles.currentStatusText, { color: currentColors.textColor }])} numberOfLines={1}>
        {(currentText ?? t('tcfd_rig.unknown_status')).toUpperCase()}
      </Text>
      <Text style={StyleSheet.flatten([styles.sinceText, { color: currentColors.textColor }])} numberOfLines={1}>
        {status.isPending ? t('status.pending_sync') : statusSince ? t('tcfd_rig.since', { time: formatClock(statusSince), elapsed: formatElapsed(statusSince, now) }) : ''}
      </Text>
    </View>
  );
  const callPanel = (
    <Pressable
      style={StyleSheet.flatten([styles.panel, styles.callPanel, upright ? styles.panelUpright : null, isNewCall ? styles.callPanelNew : null])}
      onPress={handleOpenCall}
      disabled={!call}
      accessibilityRole="button"
      testID="tcfd-rig-call"
    >
      <View style={styles.row}>
        <View>
          <Siren size={22} color={isNewCall ? '#ffffff' : call ? '#f87171' : MUTED_TEXT} />
        </View>
        {isNewCall ? <Text style={styles.newCallTag}>{t('tcfd_rig.new_call')}</Text> : null}
        <Text style={styles.callTitle} numberOfLines={1}>
          {callTitle}
        </Text>
        {otherCount > 0 ? <Text style={styles.otherCallsTag}>{`+${otherCount}`}</Text> : null}
      </View>
      <Text style={styles.mutedText} numberOfLines={1}>
        {callAddress}
      </Text>
    </Pressable>
  );
  const gpsPanel = (
    <View style={StyleSheet.flatten([styles.panel, styles.gpsPanel, upright ? styles.panelUpright : null])}>
      <View style={StyleSheet.flatten([styles.gpsDot, { backgroundColor: gpsColor }])} />
      <Text style={styles.gpsText} numberOfLines={1}>
        {gpsLabel}
      </Text>
      <Text style={styles.clockText}>{formatClock(now)}</Text>
    </View>
  );

  // Keyed by orientation: turning the tablet rebuilds the board. Updated in place, the upright sizes stuck to the panels.
  return (
    <View key={upright ? 'upright' : 'sideways'} style={StyleSheet.flatten([styles.screen, { paddingTop: insets.top, paddingLeft: insets.left + 8, paddingRight: insets.right + 8 }])} testID="tcfd-rig-board">
      {/* Top bar: unit, current status, call, GPS, clock. Two fixed rows upright: wrapping stacked all four on the ZX70. */}
      {upright ? (
        <View style={styles.topBarUpright}>
          <View style={styles.topRowUpright}>
            {unitPanel}
            {statusPanel}
          </View>
          <View style={styles.topRowUpright}>
            {callPanel}
            {gpsPanel}
          </View>
        </View>
      ) : (
        <View style={styles.topBar}>
          {unitPanel}
          {statusPanel}
          {callPanel}
          {gpsPanel}
        </View>
      )}

      <View style={StyleSheet.flatten([styles.middle, upright ? styles.middleUpright : null])}>
        {/* Map: rig, call and route (beside the tiles unless TILES ONLY is on) */}
        {showMap ? (
          <View style={StyleSheet.flatten([styles.mapPanel, upright || columns >= 3 ? styles.mapPanelNarrow : null])}>
            <RigMap callId={call?.CallId ?? null} callLatitude={point?.latitude ?? null} callLongitude={point?.longitude ?? null} unitId={unitId} compact={upright} />
          </View>
        ) : null}

        {/* Status tiles */}
        <View style={StyleSheet.flatten([styles.grid, showMap && (upright || columns >= 3) ? styles.gridWide : null])} onLayout={handleGridLayout}>
          {!unitId || tiles.length === 0 ? (
            <View style={styles.emptyState}>
              <Text style={styles.emptyTitle}>{unitId ? t('status.no_statuses_available') : t('tcfd_rig.pick_unit')}</Text>
              <Pressable style={styles.footerButton} onPress={minimizeRigBoard} accessibilityRole="button" testID="tcfd-rig-open-app">
                <View>
                  <MapIcon size={24} color="#ffffff" />
                </View>
                <Text style={styles.footerButtonText}>{t('tcfd_rig.open_app')}</Text>
              </Pressable>
            </View>
          ) : (
            rows.map((row, rowIndex) => (
              <View key={`row-${rowIndex}`} style={styles.gridRow}>
                {row.map((option) => {
                  const id = toOptionId(option.Id);
                  const isCurrent = id === status.statusId;
                  const { backgroundColor, textColor } = readableColors(option.BColor, '#ffffff');
                  const label = option.Text || '';
                  const fontSize = tileFontSizeFor(label, tileWidth, tileHeight, isCurrent);

                  // The border is always there (white only on the current tile) and the CURRENT line sits outside the
                  // name's layout, so a tile keeps its shape. The key changes with the current flag and text size, so the
                  // tile is rebuilt fresh instead of updated in place (updating it in place blanked its text on the ZX70).
                  return (
                    <Pressable
                      key={`${id}:${isCurrent ? 'current' : 'other'}:${Math.round(fontSize)}`}
                      testID={`tcfd-rig-status-${id}`}
                      style={({ pressed }) => StyleSheet.flatten([styles.tile, { backgroundColor, borderColor: isCurrent ? '#ffffff' : backgroundColor, opacity: pressed ? 0.75 : 1 }])}
                      onPress={() => openSheet(option)}
                      accessibilityRole="button"
                      accessibilityLabel={isCurrent ? `${label}, ${t('status.current')}` : label}
                    >
                      <View style={StyleSheet.flatten([styles.tileContent, isCurrent ? styles.tileContentCurrent : null])}>
                        <Text
                          style={StyleSheet.flatten([styles.tileText, { color: textColor, fontSize, lineHeight: Math.round(fontSize * 1.15) }])}
                          numberOfLines={2}
                          allowFontScaling={false}
                          textBreakStrategy="simple"
                        >
                          {label.toUpperCase()}
                        </Text>
                      </View>
                      {isCurrent ? (
                        <Text style={StyleSheet.flatten([styles.currentTag, { color: textColor }])} allowFontScaling={false} importantForAccessibility="no">
                          {t('tcfd_rig.current')}
                        </Text>
                      ) : null}
                    </Pressable>
                  );
                })}
                {/* Keep tiles in a short last row the same width as the rows above */}
                {Array.from({ length: columns - row.length }).map((_, i) => (
                  <View key={`spacer-${rowIndex}-${i}`} style={StyleSheet.flatten([styles.tile, styles.tileSpacer])} />
                ))}
              </View>
            ))
          )}
        </View>
      </View>

      {/* Footer: navigate to the active call, all statuses, map, exit (the only way off the board) */}
      <View style={StyleSheet.flatten([styles.footer, upright ? styles.footerUpright : null, { paddingBottom: Math.max(8, insets.bottom) }])}>
        {target ? (
          <Pressable style={StyleSheet.flatten([styles.footerButton, styles.navigateButton])} onPress={() => void handleNavigate()} accessibilityRole="button" testID="tcfd-rig-navigate">
            <View>
              <Navigation size={26} color="#ffffff" />
            </View>
            <Text style={styles.footerButtonText}>{t('tcfd_rig.navigate')}</Text>
          </Pressable>
        ) : null}

        {offered.isRestricted || canNarrow ? (
          <Pressable style={styles.footerButton} onPress={() => setShowAll((value) => !value)} accessibilityRole="button" testID="tcfd-rig-toggle-all">
            <View>
              <ListChecks size={24} color="#ffffff" />
            </View>
            <Text style={styles.footerButtonText}>{showAll ? t('status.show_next_statuses') : t('status.show_all_statuses', { count: offered.hiddenCount })}</Text>
          </Pressable>
        ) : null}

        {unitId ? (
          <Pressable style={styles.footerButton} onPress={handleToggleMap} accessibilityRole="button" testID="tcfd-rig-toggle-map">
            <View>{mapHidden ? <MapIcon size={24} color="#ffffff" /> : <LayoutGrid size={24} color="#ffffff" />}</View>
            <Text style={styles.footerButtonText}>{mapHidden ? t('tcfd_rig.show_map') : t('tcfd_rig.hide_map')}</Text>
          </Pressable>
        ) : null}

        <View style={styles.footerSpacer} />

        <View style={styles.exitButton}>
          <HoldToConfirmButton
            testID="tcfd-rig-exit"
            onConfirm={handleExit}
            onTap={() => toast.info(t('tcfd_rig.exit_hint'))}
            backgroundColor="#334155"
            foregroundColor="#ffffff"
            accessibilityLabel={t('tcfd_rig.exit')}
            accessibilityHint={t('tcfd_rig.exit_hint')}
          >
            <View style={styles.exitContent}>
              <View>
                <LogOut size={20} color="#ffffff" />
              </View>
              <Text style={styles.footerButtonText}>{t('tcfd_rig.exit')}</Text>
            </View>
          </HoldToConfirmButton>
        </View>
      </View>

      <UnitStatusSheet isOpen={sheet !== null} onClose={() => setSheet(null)} unitId={unitId} initialStatusId={sheet?.statusId ?? null} initialHoldConfirmed={false} />
    </View>
  );
};

const styles = StyleSheet.create({
  screen: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: BOARD_BACKGROUND, zIndex: 1000, elevation: 1000 },
  topBar: { flexDirection: 'row', height: 84, paddingTop: 8, gap: 8 },
  topBarUpright: { paddingTop: 8, gap: 8 },
  topRowUpright: { flexDirection: 'row', height: 76, gap: 8 },
  panelUpright: { flex: 1 },
  panel: {
    borderRadius: 12,
    backgroundColor: PANEL_BACKGROUND,
    borderWidth: 1,
    borderColor: PANEL_BORDER,
    paddingHorizontal: 14,
    justifyContent: 'center',
  },
  unitPanel: { flex: 2 },
  statusPanel: { flex: 2.4, borderWidth: 0 },
  callPanel: { flex: 2.4 },
  callPanelNew: { backgroundColor: '#b91c1c', borderColor: '#fecaca' },
  newCallTag: { color: '#ffffff', fontSize: 15, fontWeight: 'bold', letterSpacing: 1, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6, backgroundColor: '#7f1d1d' },
  otherCallsTag: { color: '#ffffff', fontSize: 15, fontWeight: 'bold', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6, backgroundColor: '#b45309' },
  gpsPanel: { flex: 2.4, flexDirection: 'row', alignItems: 'center', gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  unitName: { color: '#ffffff', fontSize: 24, fontWeight: '800' },
  mutedText: { color: MUTED_TEXT, fontSize: 15 },
  currentStatusText: { fontSize: 24, fontWeight: '900' },
  sinceText: { fontSize: 15, fontWeight: '600', opacity: 0.9 },
  callTitle: { color: '#ffffff', fontSize: 18, fontWeight: '700', flexShrink: 1 },
  gpsDot: { width: 16, height: 16, borderRadius: 8 },
  gpsText: { color: '#ffffff', fontSize: 15, fontWeight: '700', flexShrink: 1 },
  clockText: { color: '#ffffff', fontSize: 22, fontWeight: '800', marginLeft: 'auto' },
  middle: { flex: 1, flexDirection: 'row', gap: 10 },
  middleUpright: { flexDirection: 'column', gap: 0 },
  mapPanel: { flex: 1.7, marginVertical: 8, borderWidth: 1, borderColor: PANEL_BORDER, overflow: 'hidden' },
  mapPanelNarrow: { flex: 1 },
  grid: { flex: 1, paddingVertical: 8, gap: 10 },
  // Three columns beside the map: the tiles get the larger share so each stays wide enough for a gloved finger.
  gridWide: { flex: 1.6 },
  gridRow: { flex: 1, flexDirection: 'row', gap: 10 },
  tile: { flex: 1, borderRadius: 16, borderWidth: 6, justifyContent: 'center', alignItems: 'center', minHeight: 48 },
  tileSpacer: { backgroundColor: 'transparent', borderWidth: 0 },
  tileContent: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10 },
  // Lifts the name clear of the CURRENT line.
  tileContentCurrent: { paddingBottom: 18 },
  tileText: { fontWeight: 'bold', textAlign: 'center', paddingHorizontal: 4 },
  currentTag: { position: 'absolute', left: 0, right: 0, bottom: 4, textAlign: 'center', fontSize: 14, fontWeight: '800', letterSpacing: 2, opacity: 0.9 },
  footer: { flexDirection: 'row', alignItems: 'center', minHeight: 64, paddingTop: 2, gap: 10 },
  footerUpright: { flexWrap: 'wrap' },
  footerSpacer: { flex: 1 },
  footerButton: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 54, paddingHorizontal: 22, borderRadius: 12, backgroundColor: '#1e3a8a' },
  footerButtonText: { color: '#ffffff', fontSize: 18, fontWeight: '700' },
  navigateButton: { backgroundColor: '#15803d', paddingHorizontal: 30 },
  exitButton: { height: 54, borderRadius: 12, overflow: 'hidden' },
  exitContent: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 34, paddingHorizontal: 12 },
  emptyState: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 20 },
  emptyTitle: { color: '#ffffff', fontSize: 26, fontWeight: '700', textAlign: 'center' },
});
