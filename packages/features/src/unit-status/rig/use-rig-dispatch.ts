import { type CallsState, isCallActiveState, selectActiveCalls, selectCallById, useCallsStore, useUnitStatusStore } from '@resgrid/data';
import { isUnitDispatchType, revealedCallText } from '@resgrid/features/calls';
import { translate } from '@resgrid/i18n';
import type { CallResultData } from '@resgrid/models';
import { alertRigDispatch, ensureRigStandby } from '@resgrid/notifications';
import { type RealtimeEventName, useRealtimeRefetch } from '@resgrid/realtime';
import { useCallback, useEffect, useMemo, useRef } from 'react';

import { NEW_CALL_FLAG_MS, useRigModeStore } from './rig-mode-store';

/** Pushes that can change the rig's calls or status, plus the hub rejoin (the hub replays nothing after an outage). */
const RIG_REFRESH_EVENTS: readonly RealtimeEventName[] = ['callsUpdated', 'callAdded', 'callClosed', 'unitStatusUpdated', 'eventingHubJoined'];

/** Safety net for a push that never arrived. */
const RIG_POLL_MS = 60 * 1000;

type DispatchSlice = Pick<CallsState, 'calls' | 'callDispatches'>;

/** Open calls this unit was dispatched to, newest first. */
export const callsForUnit = (state: DispatchSlice, unitId: string | null): CallResultData[] =>
  unitId ? selectActiveCalls(state).filter((call) => (state.callDispatches[call.CallId] ?? []).some((dispatch) => isUnitDispatchType(dispatch.Type) && String(dispatch.Id) === unitId)) : [];

/**
 * Keeps the rig's calls and status in step with the server while rig mode is on, and flags a call that was just
 * dispatched to the unit. Read only: it never sets a status or the crew's active call, because a new active call with a
 * pre-defined route starts that route on the server.
 */
export function useRigDispatchWatch(enabled: boolean, unitId: string | null): void {
  const active = enabled && !!unitId;
  // Calls already seen for the unit; null until its first refresh ends (an empty list ends it too).
  const seen = useRef<{ unitId: string; callIds: Set<string> } | null>(null);
  const unitRef = useRef(unitId);

  useEffect(() => {
    unitRef.current = unitId;
  }, [unitId]);

  const refresh = useCallback(async () => {
    if (!unitId) return;
    const store = useCallsStore.getState();
    await Promise.all([store.fetchCalls({ bypassCache: true }), useUnitStatusStore.getState().fetchCurrentStatus(unitId, { bypassCache: true })]);
    // Read again every time: a unit can be added to a call that is already open.
    await store.fetchCallDispatches(
      selectActiveCalls(useCallsStore.getState()).map((call) => call.CallId),
      { bypassCache: true }
    );

    if (unitRef.current !== unitId) return;
    const mine = callsForUnit(useCallsStore.getState(), unitId);
    const known = seen.current?.unitId === unitId ? seen.current.callIds : null;
    const fresh = known ? mine.find((call) => !known.has(call.CallId)) : undefined;

    seen.current = { unitId, callIds: new Set([...(known ?? []), ...mine.map((call) => call.CallId)]) };

    if (fresh) {
      const rig = useRigModeStore.getState();
      rig.markNewCall(fresh.CallId);
      rig.setAlertCall(fresh.CallId);
      void alertRigDispatch({
        title: translate('tcfd_rig.alert_title'),
        body: [revealedCallText(fresh, 'Name'), revealedCallText(fresh, 'Address')].filter(Boolean).join(' · ') || translate('tcfd_rig.new_call'),
      });
    }
  }, [unitId]);

  useRealtimeRefetch(RIG_REFRESH_EVENTS, refresh, active);

  useEffect(() => {
    if (!active) return undefined;
    void refresh();
    const timer = setInterval(() => {
      void refresh();
      void ensureRigStandby();
    }, RIG_POLL_MS);

    return () => clearInterval(timer);
  }, [active, refresh]);
}

export interface RigCall {
  call: CallResultData | null;
  isNew: boolean;
  /** Other open calls the unit is on. */
  otherCount: number;
}

/** The call the board shows: one just dispatched to the unit, else the one the crew chose, else the newest it is on. */
export function useRigCall(unitId: string | null, activeCallId: string | null, now: number): RigCall {
  const calls = useCallsStore((state) => state.calls);
  const callDispatches = useCallsStore((state) => state.callDispatches);
  const newCall = useRigModeStore((state) => state.newCall);

  return useMemo(() => {
    const mine = callsForUnit({ calls, callDispatches }, unitId);
    const flagged = newCall && now - newCall.at < NEW_CALL_FLAG_MS ? mine.find((call) => call.CallId === newCall.callId) : undefined;
    const chosen = activeCallId ? selectCallById({ calls }, activeCallId) : undefined;
    const call = flagged ?? (chosen && isCallActiveState(chosen.State) ? chosen : undefined) ?? mine[0] ?? null;

    return { call, isNew: !!flagged, otherCount: mine.filter((other) => other.CallId !== call?.CallId).length };
  }, [activeCallId, callDispatches, calls, newCall, now, unitId]);
}
