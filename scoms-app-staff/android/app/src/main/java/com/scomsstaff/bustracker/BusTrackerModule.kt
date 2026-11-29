package com.scomsstaff.bustracker

import android.content.Intent
import android.os.Build
import com.facebook.react.BaseReactPackage
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.module.model.ReactModuleInfo
import com.facebook.react.module.model.ReactModuleInfoProvider

/** JS side: NativeModules.BusTracker (src/modules/driver/services/busTracker.ts). */
class BusTrackerModule(private val ctx: ReactApplicationContext) : ReactContextBaseJavaModule(ctx) {
  override fun getName() = NAME

  @ReactMethod
  fun start(opts: ReadableMap, promise: Promise) {
    try {
      val i = Intent(ctx, BusTrackerService::class.java).apply {
        action = BusTrackerService.ACTION_START
        putExtra("tripId", opts.getString("tripId"))
        putExtra("baseUrl", opts.getString("baseUrl"))
        putExtra("token", opts.getString("token"))
        putExtra("everySec", if (opts.hasKey("everySec")) opts.getInt("everySec") else 5)
        putExtra("title", if (opts.hasKey("title")) opts.getString("title") else "Bus trip")
      }
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) ctx.startForegroundService(i) else ctx.startService(i)
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("BUS_TRACKER_START", e.message ?: "Could not start location sharing", e)
    }
  }

  @ReactMethod
  fun stop(promise: Promise) {
    try {
      if (BusTrackerService.running) ctx.startService(Intent(ctx, BusTrackerService::class.java).apply { action = BusTrackerService.ACTION_STOP })
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("BUS_TRACKER_STOP", e.message, e)
    }
  }

  @ReactMethod
  fun setToken(token: String, promise: Promise) {
    try {
      if (BusTrackerService.running) ctx.startService(Intent(ctx, BusTrackerService::class.java).apply { action = BusTrackerService.ACTION_TOKEN; putExtra("token", token) })
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("BUS_TRACKER_TOKEN", e.message, e)
    }
  }

  @ReactMethod
  fun getStatus(promise: Promise) {
    val m = Arguments.createMap()
    m.putBoolean("running", BusTrackerService.running)
    m.putString("tripId", BusTrackerService.tripId)
    m.putString("status", BusTrackerService.status)
    m.putString("endReason", BusTrackerService.endReason)
    m.putDouble("lastFixAt", BusTrackerService.lastFixAt.toDouble())
    m.putDouble("lastSentAt", BusTrackerService.lastSentAt.toDouble())
    m.putString("lastError", BusTrackerService.lastError)
    m.putInt("queued", BusTrackerService.queued)
    promise.resolve(m)
  }

  companion object { const val NAME = "BusTracker" }
}

class BusTrackerPackage : BaseReactPackage() {
  override fun getModule(name: String, reactContext: ReactApplicationContext): NativeModule? =
    if (name == BusTrackerModule.NAME) BusTrackerModule(reactContext) else null

  override fun getReactModuleInfoProvider() = ReactModuleInfoProvider {
    mapOf(BusTrackerModule.NAME to ReactModuleInfo(BusTrackerModule.NAME, BusTrackerModule::class.java.name, false, false, false, false))
  }
}
