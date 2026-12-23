import { requireOptionalNativeModule } from 'expo-modules-core';

/**
 * TCFD MDT (Mjsff4 fork): bindings for the app's local `TcfdRig` Android module (`apps/omni/modules/tcfd-rig`). Every
 * call is safe without the module (web, iOS, tests): it resolves to false and does nothing.
 */
interface TcfdRigModule {
  setRigModeAsync(on: boolean): Promise<boolean>;
  canOpenFromBackgroundAsync(): Promise<boolean>;
  wakeAndOpenAsync(timeoutMs: number): Promise<boolean>;
  releaseScreenAsync(): Promise<boolean>;
  isReturningAsync(): Promise<boolean>;
  addListener(event: 'onRigReturn', listener: () => void): { remove: () => void };
}

let cached: TcfdRigModule | null | undefined;

const call = async (run: (module: TcfdRigModule) => Promise<boolean>): Promise<boolean> => {
  try {
    if (cached === undefined) cached = requireOptionalNativeModule<TcfdRigModule>('TcfdRig');

    return cached ? (await run(cached)) === true : false;
  } catch {
    return false;
  }
};

/** Whether rig mode is on: the app then opens after the tablet starts and shows over the lock screen. */
export const setRigModeOnDevice = (on: boolean): Promise<boolean> => call((module) => module.setRigModeAsync(on));

/** Whether Android lets the app open itself from the background ("Display over other apps" on Android 10+). */
export const canOpenFromBackground = (): Promise<boolean> => call((module) => module.canOpenFromBackgroundAsync());

/** Turns the screen on for up to `timeoutMs` and brings the app forward; false when Android refused to open it. */
export const wakeAndOpen = (timeoutMs: number): Promise<boolean> => call((module) => module.wakeAndOpenAsync(timeoutMs));

/** Lets the screen turn off normally again. */
export const releaseScreen = (): Promise<boolean> => call((module) => module.releaseScreenAsync());

/** Whether rig mode came back by itself (nobody touched the tablet for a while) and the app has not followed yet. */
export const isRigModeReturning = (): Promise<boolean> => call((module) => module.isReturningAsync());

/** Calls `listener` when rig mode comes back by itself while the app runs. Returns the unsubscribe. */
export const onRigModeReturn = (listener: () => void): (() => void) => {
  try {
    if (cached === undefined) cached = requireOptionalNativeModule<TcfdRigModule>('TcfdRig');
    const subscription = cached?.addListener('onRigReturn', listener);

    return () => subscription?.remove();
  } catch {
    return () => undefined;
  }
};
