package expo.modules.tcfdrig

import android.content.ContentProvider
import android.content.ContentValues
import android.database.Cursor
import android.net.Uri
import android.os.SystemClock
import android.util.Log

/**
 * Holds no data: Android creates a provider first thing in every new process of the app, also one it restarted only for
 * a background service. In rig mode that starts the check for rig standby early, instead of up to a minute later.
 */
class RigStartProvider : ContentProvider() {
  override fun onCreate(): Boolean {
    val target = context ?: return true
    try {
      if (RigLauncher.isRigMode(target) || RigLauncher.hasLeftRigMode(target)) {
        // Right after the tablet starts, opening the app too early crashed it.
        val starting = SystemClock.elapsedRealtime() < STARTING_MS
        RigBootReceiver.scheduleCheck(target, if (starting) RigBootReceiver.BOOT_DELAY_MS else START_CHECK_MS)
      }
    } catch (error: Exception) {
      Log.w(RigLauncher.TAG, "Could not schedule the rig standby check", error)
    }
    return true
  }

  override fun query(uri: Uri, projection: Array<out String>?, selection: String?, selectionArgs: Array<out String>?, sortOrder: String?): Cursor? = null

  override fun getType(uri: Uri): String? = null

  override fun insert(uri: Uri, values: ContentValues?): Uri? = null

  override fun delete(uri: Uri, selection: String?, selectionArgs: Array<out String>?): Int = 0

  override fun update(uri: Uri, values: ContentValues?, selection: String?, selectionArgs: Array<out String>?): Int = 0

  private companion object {
    const val START_CHECK_MS = 8_000L
    const val STARTING_MS = 120_000L
  }
}
