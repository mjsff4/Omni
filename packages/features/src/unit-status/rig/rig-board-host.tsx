/**
 * TCFD rig mode in the shell: the board as an overlay over the whole signed-in app (header, sidebar and tabs stay mounted
 * underneath), the strip under the app bar that brings a tucked-away board back, and the sidebar button that turns rig
 * mode on. Registered by apps/omni/shell-registrations.tsx for the Unit app only.
 */
import { useCapability } from '@resgrid/config';
import { isRigModeReturning, onRigModeReturn, setRigModeOnDevice } from '@resgrid/core/device/tcfd-rig-device';
import { useStatusContext } from '@resgrid/features/status';
import { useTranslation } from '@resgrid/i18n';
import { startRigStandby, stopRigStandby } from '@resgrid/notifications';
import { Pressable, Text, View } from '@resgrid/ui';
import { Truck } from 'lucide-react-native';
import React, { useEffect } from 'react';
import { AppState, BackHandler, StyleSheet } from 'react-native';

import { RigBoard } from './rig-board';
import { RigDispatchAlertHost } from './rig-dispatch-alert';
import { openRigBoard, restoreRigBoard, useRigModeStore } from './rig-mode-store';
import { useRigDispatchWatch } from './use-rig-dispatch';

/** The board over the app while rig mode is on and the board is not tucked away. Android Back does not leave it. */
export const RigBoardHost: React.FC = () => {
  const isUnitDevice = useCapability('status').subject === 'unit';
  const { activeUnitId } = useStatusContext();
  const rigMode = useRigModeStore((state) => state.enabled) && isUnitDevice;
  const shown = useRigModeStore((state) => !state.minimized) && rigMode;

  useRigDispatchWatch(rigMode, activeUnitId);

  // Rig mode comes back by itself once the tablet has been left alone. Told while the app runs, else asked at start and
  // whenever the app comes to the front.
  useEffect(() => {
    if (!isUnitDevice) return undefined;
    const follow = () => {
      void isRigModeReturning().then((returning) => {
        if (returning) openRigBoard();
      });
    };
    follow();
    const unsubscribe = onRigModeReturn(openRigBoard);
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') follow();
    });

    return () => {
      unsubscribe();
      subscription.remove();
    };
  }, [isUnitDevice]);

  // While rig mode is on: open after the tablet starts, show over the lock screen and keep running in the background.
  useEffect(() => {
    void setRigModeOnDevice(rigMode);

    if (!rigMode) return undefined;
    void startRigStandby();

    return () => {
      void stopRigStandby();
      useRigModeStore.getState().setAlertCall(null);
    };
  }, [rigMode]);

  useEffect(() => {
    if (!shown) return undefined;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => true);

    return () => subscription.remove();
  }, [shown]);

  return (
    <>
      {shown ? <RigBoard /> : null}
      {isUnitDevice ? <RigDispatchAlertHost /> : null}
    </>
  );
};

/** Under the app bar while rig mode is on but the board is tucked away: one tap brings it back. */
export const RigBoardBanner: React.FC = () => {
  const { t } = useTranslation();
  const isUnitDevice = useCapability('status').subject === 'unit';
  const tucked = useRigModeStore((state) => state.enabled && state.minimized) && isUnitDevice;

  if (!tucked) return null;

  return (
    <Pressable onPress={restoreRigBoard} accessibilityRole="button" testID="tcfd-rig-banner" style={styles.banner}>
      <View>
        <Truck size={20} color="#ffffff" />
      </View>
      <Text style={styles.bannerText}>{t('tcfd_rig.back_to_board')}</Text>
    </Pressable>
  );
};

export interface RigModeButtonProps {
  minHeight?: number;
}

/** The sidebar's way onto the board: turns rig mode on, or brings a tucked-away board back. */
export const RigModeButton: React.FC<RigModeButtonProps> = ({ minHeight = 52 }) => {
  const { t } = useTranslation();
  const enabled = useRigModeStore((state) => state.enabled);

  return (
    <Pressable
      onPress={enabled ? restoreRigBoard : openRigBoard}
      accessibilityRole="button"
      testID="tcfd-rig-mode-button"
      style={StyleSheet.flatten([styles.button, { minHeight }])}
    >
      <View>
        <Truck size={22} color="#ffffff" />
      </View>
      <Text style={styles.buttonText}>{enabled ? t('tcfd_rig.back_to_board') : t('tcfd_rig.enter')}</Text>
    </Pressable>
  );
};

const styles = StyleSheet.create({
  banner: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingVertical: 10, paddingHorizontal: 16, backgroundColor: '#1e3a8a' },
  bannerText: { color: '#ffffff', fontSize: 17, fontWeight: '800', marginLeft: 10 },
  button: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', borderRadius: 10, paddingHorizontal: 16, backgroundColor: '#1e3a8a' },
  buttonText: { color: '#ffffff', fontSize: 17, fontWeight: '800', marginLeft: 10 },
});
