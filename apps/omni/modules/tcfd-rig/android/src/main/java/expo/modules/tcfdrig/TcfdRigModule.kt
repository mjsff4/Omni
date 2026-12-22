package expo.modules.tcfdrig

import android.content.Context
import android.os.Build
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** TCFD MDT (Mjsff4 fork): what rig mode needs from Android. JS side: `@resgrid/core/device/tcfd-rig-device`. */
class TcfdRigModule : Module() {
  private val context: Context?
    get() = appContext.reactContext?.applicationContext

  override fun definition() = ModuleDefinition {
    Name("TcfdRig")

    // Remembered for the boot receiver. While on, the app shows over the lock screen and turns the screen on when opened.
    AsyncFunction("setRigModeAsync") { on: Boolean ->
      val target = context ?: return@AsyncFunction false
      RigLauncher.setRigMode(target, on)
      RigLauncher.holdCpu(target, on)
      RigLauncher.setFailedOpens(target, 0)
      if (on) RigBootReceiver.scheduleCheck(target, RigBootReceiver.CHECK_MS) else RigBootReceiver.cancelChecks(target)
      val activity = appContext.currentActivity
      if (activity != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
        activity.runOnUiThread {
          activity.setShowWhenLocked(on)
          activity.setTurnScreenOn(on)
        }
      }
      true
    }

    // Swiping the app away ends it, and nothing would then watch for calls: rig mode opens it again.
    OnActivityDestroys {
      val target = context
      if (target != null && RigLauncher.isRigMode(target) && appContext.currentActivity?.isFinishing != false) {
        RigBootReceiver.scheduleCheck(target, REOPEN_DELAY_MS, force = true)
      }
    }

    AsyncFunction("canOpenFromBackgroundAsync") { context?.let { RigLauncher.canOpenFromBackground(it) } ?: false }

    AsyncFunction("wakeAndOpenAsync") { timeoutMs: Double ->
      val target = context ?: return@AsyncFunction false
      RigLauncher.wakeScreen(target, timeoutMs.toLong())
      RigLauncher.open(target)
    }

    AsyncFunction("releaseScreenAsync") {
      RigLauncher.releaseScreen()
      true
    }
  }

  private companion object {
    const val REOPEN_DELAY_MS = 3_000L
  }
}
