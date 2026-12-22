/**
 * TCFD rig dispatch alert: covers the whole app, flashing, from the moment the unit is dispatched until the crew
 * acknowledges it or the call closes. The ZX70's speaker is bad, so it has to be seen: the tone is only a bonus.
 */
import { isCallActiveState, selectCallById, useCallsStore } from '@resgrid/data';
import type { CallResultData } from '@resgrid/models';
import { revealedCallText } from '@resgrid/features/calls';
import { useTranslation } from '@resgrid/i18n';
import { clearRigDispatchAlert } from '@resgrid/notifications';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { Siren } from 'lucide-react-native';
import React, { useCallback, useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { restoreRigBoard, useRigModeStore } from './rig-mode-store';

/** One change a second: easy to notice, and well under the rate that can trigger seizures. */
const FLASH_MS = 1000;
const KEEP_AWAKE_TAG = 'tcfd-rig-alert';
/** Room for another app's notification banner (the official Resgrid app posts one for the same call). */
const BANNER_SPACE = 64;
/** A closed call leaves the call list. Wait a little, so a list that is briefly empty cannot dismiss a live dispatch. */
const CLOSED_AFTER_MS = 5000;

const DispatchAlert: React.FC<{ callId: string }> = ({ callId }) => {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const listed = useCallsStore((state) => selectCallById(state, callId));
  const [lastSeen, setLastSeen] = useState<CallResultData | undefined>(listed);
  const call = listed ?? lastSeen;
  const closed = !listed || !isCallActiveState(listed.State);
  const [bright, setBright] = useState(true);

  useEffect(() => {
    void activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(() => undefined);
    const timer = setInterval(() => setBright((value) => !value), FLASH_MS);

    return () => {
      clearInterval(timer);
      void deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => undefined);
      void clearRigDispatchAlert();
    };
  }, []);

  useEffect(() => {
    if (listed) setLastSeen(listed);
  }, [listed]);

  useEffect(() => {
    if (!closed) return undefined;
    const timer = setTimeout(() => useRigModeStore.getState().setAlertCall(null), CLOSED_AFTER_MS);

    return () => clearTimeout(timer);
  }, [closed]);

  const acknowledge = useCallback(() => {
    const rig = useRigModeStore.getState();
    rig.markNewCall(callId);
    rig.setAlertCall(null);
    restoreRigBoard();
  }, [callId]);

  const name = call ? (revealedCallText(call, 'Name') ?? '') : '';
  const address = call ? (revealedCallText(call, 'Address') ?? '') : '';

  return (
    <Modal visible animationType="none" statusBarTranslucent onRequestClose={() => undefined}>
      <View style={StyleSheet.flatten([styles.screen, { paddingTop: insets.top + BANNER_SPACE }, bright ? styles.bright : styles.dark])} testID="tcfd-rig-alert">
        <View style={styles.titleRow}>
          <View>
            <Siren size={64} color="#ffffff" />
          </View>
          <Text style={styles.title} numberOfLines={1} adjustsFontSizeToFit allowFontScaling={false}>
            {t('tcfd_rig.alert_title')}
          </Text>
        </View>
        <View style={styles.details}>
          <Text style={styles.name} numberOfLines={2} allowFontScaling={false}>
            {`${call?.Number ? `#${call.Number} ` : ''}${name}`}
          </Text>
          <Text style={styles.address} numberOfLines={2} allowFontScaling={false}>
            {address}
          </Text>
        </View>
        <Pressable onPress={acknowledge} accessibilityRole="button" testID="tcfd-rig-alert-acknowledge" style={styles.button}>
          <Text style={styles.buttonText} allowFontScaling={false}>
            {t('tcfd_rig.alert_acknowledge')}
          </Text>
        </Pressable>
      </View>
    </Modal>
  );
};

export const RigDispatchAlertHost: React.FC = () => {
  const callId = useRigModeStore((state) => (state.enabled ? state.alertCallId : null));

  return callId ? <DispatchAlert key={callId} callId={callId} /> : null;
};

const styles = StyleSheet.create({
  screen: { flex: 1, padding: 24, justifyContent: 'space-between' },
  bright: { backgroundColor: '#dc2626' },
  dark: { backgroundColor: '#450a0a' },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 20 },
  title: { color: '#ffffff', fontSize: 60, fontWeight: '900', flexShrink: 1 },
  details: { flex: 1, justifyContent: 'center', gap: 12 },
  name: { color: '#ffffff', fontSize: 40, fontWeight: '800', textAlign: 'center' },
  address: { color: '#ffffff', fontSize: 34, fontWeight: '700', textAlign: 'center' },
  button: { minHeight: 110, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: '#ffffff' },
  buttonText: { color: '#7f1d1d', fontSize: 40, fontWeight: '900' },
});
