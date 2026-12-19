// Registers the feature-supplied gate screens, overlays, providers, call-detail tabs and init steps with the app shell.
// The shell never imports features (layering), so this app-layer file is the one place that joins them; every variant
// root layout imports it. Everything here is safe in every variant: features gate themselves on capabilities, modules
// and department flags (a tab or watcher a variant cannot use stays hidden or inert).
import './call-file-reader';
import './file-opener';

import type { ShellGateScreenProps, SidebarContentProps } from '@resgrid/app-shell';
import {
  getHrefBuilders,
  getShellOfflineRuntime,
  NavMenu,
  registerInitStep,
  registerShellBanner,
  registerShellOverlay,
  registerShellProvider,
  registerShellScreens,
  registerSidebarContent,
  useShellStore,
} from '@resgrid/app-shell';
import { getActiveVariant } from '@resgrid/config';
import { configureAppUpdates } from '@resgrid/core';
import { PendingApprovalWatcher } from '@resgrid/features/approve-sign-in';
import { AccessDeniedScreen, LoginScreen, MaintenanceScreen, OnboardingScreen, PersonalLockScreen, RecoveryCodesSheet, SharedDeviceLockScreen } from '@resgrid/features/auth-ui';
import { AwaitingResourcesBanner, AwaitingResourcesHost, awaitingResourcesRoutes, registerAwaitingResourcesCallDetailTab } from '@resgrid/features/awaiting-resources';
import { type LocationPickerProps, registerCallDetailTab, registerCallFormHookPoints, type StaticLocationMapProps } from '@resgrid/features/calls';
import { createDataChecklistRunWriter, registerChecklistRunWriter } from '@resgrid/features/checklists';
import { setDashboardStorage } from '@resgrid/features/dashboard';
import { StepUpPromptHost } from '@resgrid/features/data-protection';
import { setDepartmentConfig } from '@resgrid/features/department-config';
import { DeskStatusBar, DispatcherDeskHost, registerDispatcherDeskSignOut } from '@resgrid/features/dispatcher-desk';
import { FireWatchReminders } from '@resgrid/features/fire-watch';
import { createIncidentCommandCallTab } from '@resgrid/features/incident-command';
import { DispatchBoardLayers, FacilityLocationPicker } from '@resgrid/features/map';
import { registerOfflineMapsSettings } from '@resgrid/features/offline-maps';
import { registerProtocolStepsCallDetailTab } from '@resgrid/features/protocols';
import { CALL_RECORDS_TAB, configureRecords, registerRecordsContextHook } from '@resgrid/features/records';
import { RecurringCallAlertsBanner, RecurringCallAlertsHost, recurringCallsRoutes, registerRecurringCallsHookPoints } from '@resgrid/features/recurring-calls';
import { registerRunCardCallDetailTab, registerRunCardHookPoints } from '@resgrid/features/runcards';
import { registerLabelTargetRoutes } from '@resgrid/features/scanner';
import { configureSettings } from '@resgrid/features/settings';
import { CallRouteLauncher, registerUnitStatusCallDetailAction, StatusTimerBanner, StatusTimerNotifications, unitStatusRoutes, UnitStatusSidebar } from '@resgrid/features/unit-status';
import { RigBoardBanner, RigBoardHost } from '@resgrid/features/unit-status/rig';
import { AudioStreamSheet, VoiceChannelSheet, VoiceMenuButtons } from '@resgrid/features/voice';
import { StaticMap } from '@resgrid/maps';
import { playAudioClip } from '@resgrid/voice';
import { usePathname } from 'expo-router';

import { appUpdatesModule } from './app-updates';
import { ACTIVE_UNIT_ADAPTER, clearActiveCall, ShellChatIdentityProvider, ShellMapProvider, ShellNavigationHandoffProvider, ShellRouteMapProvider, ShellStatusProvider, storageSyncServices } from './feature-providers';
import { wireLocationSettings } from './location-settings-wiring';
import { registerMapConfigRefreshStep } from './map-config-refresh';
import { registerNavigationSteps } from './navigation-wiring';
import { registerOfflineMapsSteps } from './offline-maps-wiring';
import { useCommandRecordsContext } from './records-context';

// The gate wraps the protected route the member opened, so signing in or unlocking just lets it render; the screens'
// own defaults would replace the route with home and drop a deep link.
const noop = () => undefined;

function GateLogin(_props: ShellGateScreenProps) {
  return <LoginScreen onSignedIn={noop} />;
}

function GatePersonalLock(_props: ShellGateScreenProps) {
  return <PersonalLockScreen onUnlocked={noop} />;
}

function GateOnboarding({ onComplete }: ShellGateScreenProps) {
  return <OnboardingScreen onComplete={onComplete ?? noop} />;
}

function GateAccessDenied({ onComplete }: ShellGateScreenProps) {
  return <AccessDeniedScreen onDismiss={onComplete} />;
}

/** The unit's status timer strip under the app bar, except on the status console, which shows the timer card itself. */
function UnitTimerBanner() {
  const pathname = usePathname();

  return <StatusTimerBanner hidden={pathname === unitStatusRoutes.console()} />;
}

/** Unit's landscape sidebar (manifest shell.sidebarContent 'unit-status'): the status console. */
function UnitSidebar({ onNavigate }: SidebarContentProps) {
  return <UnitStatusSidebar onNavigate={onNavigate} onClearActiveCall={clearActiveCall} />;
}

/** Responder's side menu (manifest shell.sidebarContent 'member-menu'): the menu with the voice and stream buttons under the profile. */
function MemberMenu({ nav, onNavigate }: SidebarContentProps) {
  return <NavMenu nav={nav} onNavigate={onNavigate} actions={<VoiceMenuButtons />} />;
}

/**
 * The call form's full-screen map picker (the address of the picked point comes from the server), with the department's
 * facility maps for the call location (a tapped room sets the indoor location) and the nearest-unit board drawn on it in Dispatch.
 */
function CallLocationPicker({ isOpen, onClose, initial, onSelect, overlay, facilityMaps, initialIndoor }: LocationPickerProps) {
  return (
    <FacilityLocationPicker
      isOpen={isOpen}
      initial={initial}
      onClose={onClose}
      onSelect={onSelect}
      facilityMaps={facilityMaps}
      initialIndoor={initialIndoor}
      overlay={overlay ? <DispatchBoardLayers overlay={overlay} /> : undefined}
    />
  );
}

/** The map of a call (detail) or of the location being entered (form). */
function CallStaticMap({ latitude, longitude, address, height, onPress, testID }: StaticLocationMapProps) {
  return <StaticMap latitude={latitude} longitude={longitude} address={address} zoom={15} height={height} showUserLocation onPress={onPress} testID={testID} />;
}

/** The awaiting-resources strip under the app bar, except on the Awaiting Resources screen itself. */
function AwaitingBanner() {
  const pathname = usePathname();

  return <AwaitingResourcesBanner hidden={pathname === awaitingResourcesRoutes.list()} />;
}

/** The recurring call alerts strip under the app bar, except on the alerts screen itself. */
function RecurringAlertsBanner() {
  const pathname = usePathname();

  return <RecurringCallAlertsBanner hidden={pathname === recurringCallsRoutes.alerts()} />;
}

registerShellScreens({
  Login: GateLogin,
  Onboarding: GateOnboarding,
  Maintenance: MaintenanceScreen,
  PersonalLock: GatePersonalLock,
  SharedDeviceLock: SharedDeviceLockScreen,
  AccessDenied: GateAccessDenied,
});

registerShellOverlay('recovery-codes', RecoveryCodesSheet);

registerShellOverlay('step-up-prompt', StepUpPromptHost);

// Opens the approve screen when a sign-in request is waiting (inert without capabilities.push.approveSignIns).
registerShellOverlay('pending-approval', PendingApprovalWatcher);

// The voice channels and audio streams sheets, opened through their stores from any button (Unit's sidebar, Responder's menu): mounted
// once here so two can never stack. The voice sheet renders nothing without capabilities.voice.ptt.
registerShellOverlay('voice-channels', VoiceChannelSheet);

registerShellOverlay('audio-streams', AudioStreamSheet);

// Dispatch's awaiting-resources sync and unit-available alerts, and its banner (inert without calls.runCards + flags).
registerShellOverlay('awaiting-resources', AwaitingResourcesHost);

registerShellBanner('awaiting-resources', AwaitingBanner);

// Dispatch's recurring call alerts (badge count, new-alert cue) and their banner (inert without calls.recurringCalls).
registerShellOverlay('recurring-call-alerts', RecurringCallAlertsHost);

registerShellBanner('recurring-call-alerts', RecurringAlertsBanner);

// Dispatch's dispatcher desk: the board, realtime, heartbeat, desk push subscriber, offer alert, break alerts and quiet
// alerts on break, the desk sheets, the status bar under the app bar, and the desk subscriber taken off at sign-out
// (all inert without calls.dispatcherDesk).
registerShellOverlay('dispatcher-desk', DispatcherDeskHost);

registerShellBanner('dispatcher-desk', DeskStatusBar);

registerDispatcherDeskSignOut();

// Unit's own status timer strip (inert without the unit-status module and an active unit).
registerShellBanner('unit-status-timer', UnitTimerBanner);

// ...and its notifications while the app is in the background or the screen is off (same gates; iOS and Android).
registerShellOverlay('unit-status-timer-notifications', StatusTimerNotifications);

// Fire watch round reminders on the device (inert without the fire-watch module, the Readiness.FireWatch flag and the
// Readiness Pro board; iOS and Android only).
registerShellOverlay('fire-watch-reminders', FireWatchReminders);

// Where a scanned label opens, from the variant's route contract: a target this app has no screen for shows the label's
// caption instead (Industrial ERT G5 M3).
registerLabelTargetRoutes({
  inventoryAsset: (id) => getHrefBuilders().inventoryAsset(id),
  inventoryLocation: (id) => getHrefBuilders().inventoryLocation(id),
  unit: (id) => getHrefBuilders().unitDetail(id),
  checklistDefinition: (id) => getHrefBuilders().build('checklists', {}, { definitionId: id }),
  fireWatch: (id) => getHrefBuilders().fireWatchDetail(id),
});

// A call's pre-defined route on the Unit (Core M0322): a new active call with a route — or "Start route" / "Continue route"
// — starts the unit's run and opens navigation through its stops, and the unit's running route is picked up again at start
// (inert where the device does not report status for a unit or the app has no routes module).
registerShellOverlay('unit-call-route', CallRouteLauncher);

// TCFD (Mjsff4 fork): the full-screen rig board over the app while rig mode is on, and the strip that brings it back
// (both inert outside unit devices).
registerShellOverlay('tcfd-rig-board', RigBoardHost);

registerShellBanner('tcfd-rig-board', RigBoardBanner);

// Unit's status console in the sidebar (only read where shell.sidebarContent is 'unit-status').
registerSidebarContent('unit-status', UnitSidebar);

// Responder's menu with its voice and stream buttons (only read where shell.sidebarContent is 'member-menu').
registerSidebarContent('member-menu', MemberMenu);

// Around the signed-in frame, outermost first: maps (style, services, offline packs), then the session facts the
// feature sheets read.
registerShellProvider('maps', ShellMapProvider, { order: 10 });

registerShellProvider('navigation-handoff', ShellNavigationHandoffProvider, { order: 20 });

registerShellProvider('status', ShellStatusProvider, { order: 30 });

registerShellProvider('chat-identity', ShellChatIdentityProvider, { order: 40 });

registerShellProvider('unit-routes-map', ShellRouteMapProvider, { order: 50 });

// Call detail tabs from other modules — Records (Records.System + the app's field flag), Incident command (by tier),
// Run card and Awaiting (calls.runCards + Dispatch.RunCards*) — and run-card recommendations in the new-call form.
registerCallDetailTab(CALL_RECORDS_TAB);

registerCallDetailTab(createIncidentCommandCallTab());

registerRunCardCallDetailTab();

registerProtocolStepsCallDetailTab();

registerAwaitingResourcesCallDetailTab();

registerRunCardHookPoints();

// "Created by a recurring call" on the call detail (a link to the schedule where the app has recurring calls).
registerRecurringCallsHookPoints();

// The calls screens never import maps or native audio: the app hands them the map picker, the static map and clip playback.
registerCallFormHookPoints({ LocationPicker: CallLocationPicker, StaticLocationMap: CallStaticMap, playAudioClip });

// "Set Active" beside a call's title on its detail screen, and the active call's route (shown only where the device reports
// status for a unit: Unit).
registerUnitStatusCallDetailAction();

// Readiness checklist runs save through the data layer's checklists store.
registerChecklistRunWriter(createDataChecklistRunWriter());

// Settings → Offline maps follows the pack manager (shown on iOS/Android when the department offers packs).
registerOfflineMapsSettings();

registerOfflineMapsSteps();

// The department config's signed map URLs (style, static map, offline manifest) are fetched again before they expire.
registerMapConfigRefreshStep();

// In-app turn-by-turn (Unit, `maps.navigationInApp`): routes, prompts, live ETA reports and the navigation location profile.
registerNavigationSteps();

// Settings → Location applies at once: turning Background Geolocation on registers the background task while the app is
// open, not at the next resume (Responder, Unit; inert where the variant sends no location).
wireLocationSettings();

// In-app OTA updates (docs/subsystems/app-updates.md): iOS/Android release builds hand @resgrid/core the expo-updates
// module (app-updates.native.ts); web, Electron and development builds hand over nothing, so updates stay off there. The
// shell's init steps check after sign-in and on foreground; Settings → App updates checks on demand.
configureAppUpdates({ module: appUpdatesModule });

// In-app notification sounds are configured by each variant's root layout from its sound set (sound-sets/<variant>.ts):
// the Dispatch app has its own files, and a web export must bundle only its own app's set.

// Once storage is open, before any screen mounts: Storage & sync (and Unit's unit choice), the Records outbox controls
// and BigBoard's dashboard storage read the offline runtime; a variant that commands incidents authors records against
// the board's call and the member's command role; feature screens (status timers, the dashboard) follow the shell's
// department config.
registerInitStep(
  'startup',
  {
    id: 'startup.features',
    run: () => {
      const runtime = getShellOfflineRuntime();
      const variant = getActiveVariant();
      configureSettings({ storageSync: storageSyncServices(), activeUnit: variant.capabilities.status.subject === 'unit' ? ACTIVE_UNIT_ADAPTER : null });
      configureRecords({ outbox: runtime ? runtime.outbox : null });

      if (variant.capabilities.incidentCommand === 'command') {
        registerRecordsContextHook(useCommandRecordsContext);
      }

      if (variant.modules.includes('dashboard')) {
        // BigBoard kept its layouts and widget settings in react-native-mmkv's default instance.
        setDashboardStorage(runtime && runtime.storage.instances.has('mmkv.default') ? runtime.storage.get('mmkv.default') : (runtime?.storage.main ?? null));
      }

      setDepartmentConfig(useShellStore.getState().departmentConfig);
      useShellStore.subscribe((state, previous) => {
        if (state.departmentConfig !== previous.departmentConfig) {
          setDepartmentConfig(state.departmentConfig);
        }
      });
    },
  },
  { after: 'startup.offline' }
);
