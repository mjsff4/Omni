import { dataPersistOptions, registerPersistedStore } from '@resgrid/data';
import { registerPreservedKeys } from '@resgrid/offline';
import { z } from 'zod';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

/**
 * TCFD rig mode: the device is the rig's mounted terminal. While it is on, the full-screen rig board covers the app at
 * every start; "Full app", call details and in-app navigation tuck it away (`minimized`) until the crew opens it again
 * from the banner or the sidebar. A device preference like the map lock: persisted in the variant's storage and kept
 * across logout, department and server switches.
 */
export interface RigModeState {
  enabled: boolean;
  /** TILES ONLY: the map beside the tiles is hidden. */
  mapHidden: boolean;
  /** Department map layers the crew turned off on the rig map; every other layer shows. */
  layersOff: string[];
  /** The board is tucked away for now (not persisted: every app start opens it again while rig mode is on). */
  minimized: boolean;
  /** The call last dispatched to the unit while rig mode was on, for the NEW CALL flag (not persisted). */
  newCall: { callId: string; at: number } | null;
  /** The call whose full-screen alert is up until the crew acknowledges it (not persisted). */
  alertCallId: string | null;
  setEnabled: (enabled: boolean) => void;
  setMapHidden: (hidden: boolean) => void;
  toggleLayer: (layerId: string) => void;
  setMinimized: (minimized: boolean) => void;
  markNewCall: (callId: string | null) => void;
  setAlertCall: (callId: string | null) => void;
}

type PersistedRigMode = Pick<RigModeState, 'enabled' | 'mapHidden' | 'layersOff'>;

export const RIG_MODE_STORE_NAME = 'tcfd-rig-mode';

const PersistedRigModeSchema = z.object({ enabled: z.boolean(), mapHidden: z.boolean(), layersOff: z.array(z.string()).default([]) });

export const useRigModeStore = create<RigModeState>()(
  persist(
    (set) => ({
      enabled: false,
      mapHidden: false,
      layersOff: [],
      minimized: false,
      newCall: null,
      alertCallId: null,
      setEnabled: (enabled) => set({ enabled, minimized: false }),
      setMapHidden: (mapHidden) => set({ mapHidden }),
      toggleLayer: (layerId) => set((state) => ({ layersOff: state.layersOff.includes(layerId) ? state.layersOff.filter((id) => id !== layerId) : [...state.layersOff, layerId] })),
      setMinimized: (minimized) => set({ minimized }),
      markNewCall: (callId) => set({ newCall: callId ? { callId, at: Date.now() } : null }),
      setAlertCall: (alertCallId) => set({ alertCallId }),
    }),
    dataPersistOptions<RigModeState, PersistedRigMode>({
      name: RIG_MODE_STORE_NAME,
      partialize: (state) => ({ enabled: state.enabled, mapHidden: state.mapHidden, layersOff: state.layersOff }),
      merge: (persisted, current) => {
        const parsed = PersistedRigModeSchema.nullish().safeParse(persisted);

        return parsed.success && parsed.data ? { ...current, enabled: parsed.data.enabled, mapHidden: parsed.data.mapHidden, layersOff: parsed.data.layersOff } : current;
      },
    })
  )
);

registerPersistedStore(RIG_MODE_STORE_NAME, useRigModeStore);

registerPreservedKeys([RIG_MODE_STORE_NAME]);

/** Turn rig mode on and show the board. */
export function openRigBoard(): void {
  useRigModeStore.getState().setEnabled(true);
}

/** Tuck the board away; rig mode stays on. */
export function minimizeRigBoard(): void {
  useRigModeStore.getState().setMinimized(true);
}

/** Bring the board back while rig mode is on. */
export function restoreRigBoard(): void {
  useRigModeStore.getState().setMinimized(false);
}

/** How long a newly dispatched call is flagged NEW CALL. */
export const NEW_CALL_FLAG_MS = 2 * 60 * 1000;
