package com.scomsstaff.bustracker

import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.SystemClock
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.TimeUnit

/**
 * Bus trip location sharing (staff app → Driver).
 *
 * A foreground service ("Sharing bus location" notification), so the position keeps going while
 * the phone is locked or another app is open. It reads GPS (network location as a fallback) every
 * `everySec` seconds and posts the positions itself to POST {baseUrl}/driver/trips/{tripId}/locations
 * — it does not depend on the JavaScript side being awake. With no signal the positions wait in a
 * queue and go together when the network is back (the server accepts up to 300 at once).
 *
 * The server decides when the trip is over (campus reached, last stop, 3-hour limit, driver pressed
 * End): when a reply says status ENDED the service stops itself and leaves a "Trip ended" notice.
 * A 401 (login expired) keeps the positions and waits for the app to hand over a fresh token.
 */
class BusTrackerService : Service(), LocationListener {

  companion object {
    const val ACTION_START = "com.scomsstaff.bustracker.START"
    const val ACTION_STOP = "com.scomsstaff.bustracker.STOP"
    const val ACTION_TOKEN = "com.scomsstaff.bustracker.TOKEN"
    private const val CHANNEL_LIVE = "bus_trip_live"
    private const val CHANNEL_DONE = "bus_trip_done"
    private const val NOTE_LIVE = 4711
    private const val NOTE_DONE = 4712
    private const val MAX_QUEUE = 3000
    private const val MAX_BATCH = 300

    // status read by BusTrackerModule.getStatus (single process, so plain fields are enough)
    @Volatile var running = false
    @Volatile var tripId: String? = null
    @Volatile var status = "IDLE" // IDLE | RUNNING | ENDED | ERROR
    @Volatile var endReason: String? = null
    @Volatile var lastFixAt = 0L
    @Volatile var lastSentAt = 0L
    @Volatile var lastError: String? = null
    @Volatile var queued = 0
  }

  private val main = Handler(Looper.getMainLooper())
  private var exec: ScheduledExecutorService? = null
  private var lm: LocationManager? = null
  private val queue = ArrayDeque<JSONObject>()
  private var baseUrl = ""
  private var token = ""
  private var everyMs = 5000L
  private var lastQueuedAt = 0L
  private var lastGpsAt = 0L
  private var title = "Bus trip"
  private val iso = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US).apply { timeZone = TimeZone.getTimeZone("UTC") }
  private val clock = SimpleDateFormat("h:mm a", Locale.getDefault())

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    when (intent?.action) {
      ACTION_STOP -> { finish(null, null); return START_NOT_STICKY }
      ACTION_TOKEN -> {
        intent.getStringExtra("token")?.let { token = it; if (lastError == "LOGIN_EXPIRED") lastError = null }
        return START_REDELIVER_INTENT
      }
    }
    val newTrip = intent?.getStringExtra("tripId")
    if (newTrip == null) { stopSelf(); return START_NOT_STICKY }
    baseUrl = intent.getStringExtra("baseUrl")!!.trimEnd('/')
    token = intent.getStringExtra("token") ?: ""
    everyMs = (intent.getIntExtra("everySec", 5).coerceIn(1, 60) * 1000).toLong()
    title = intent.getStringExtra("title") ?: "Bus trip"
    if (running && tripId == newTrip) return START_REDELIVER_INTENT // same trip again: keep going

    if (running) stopUpdates()
    tripId = newTrip; status = "RUNNING"; endReason = null; lastError = null
    synchronized(queue) { queue.clear(); queued = 0 }
    lastQueuedAt = 0L; lastGpsAt = 0L
    running = true

    channels()
    val note = liveNote("Starting — waiting for GPS…")
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) startForeground(NOTE_LIVE, note, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION)
    else startForeground(NOTE_LIVE, note)
    (getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).cancel(NOTE_DONE)

    startUpdates()
    exec = Executors.newSingleThreadScheduledExecutor().also { it.scheduleWithFixedDelay({ flush() }, everyMs, everyMs, TimeUnit.MILLISECONDS) }
    return START_REDELIVER_INTENT // killed by the system → restarted with the same trip and token
  }

  @SuppressLint("MissingPermission") // the app asks for location before it starts the service
  private fun startUpdates() {
    val m = getSystemService(Context.LOCATION_SERVICE) as LocationManager
    lm = m
    try {
      if (m.isProviderEnabled(LocationManager.GPS_PROVIDER)) m.requestLocationUpdates(LocationManager.GPS_PROVIDER, everyMs, 0f, this, Looper.getMainLooper())
      if (m.isProviderEnabled(LocationManager.NETWORK_PROVIDER)) m.requestLocationUpdates(LocationManager.NETWORK_PROVIDER, everyMs, 0f, this, Looper.getMainLooper())
      if (!m.isProviderEnabled(LocationManager.GPS_PROVIDER)) lastError = "GPS_OFF"
    } catch (e: SecurityException) {
      lastError = "NO_PERMISSION"
    }
  }

  private fun stopUpdates() {
    try { lm?.removeUpdates(this) } catch (_: Exception) {}
    exec?.shutdownNow(); exec = null
  }

  override fun onLocationChanged(loc: Location) {
    val now = System.currentTimeMillis()
    val isGps = loc.provider == LocationManager.GPS_PROVIDER
    if (isGps) { lastGpsAt = now; if (lastError == "GPS_OFF") lastError = null }
    else if (now - lastGpsAt < everyMs * 3) return // GPS is working — ignore the rougher network fix
    if (now - lastQueuedAt < everyMs * 8 / 10) return // one position per interval
    lastQueuedAt = now; lastFixAt = now
    // the time the fix was taken, from the phone's monotonic clock (some phones' GPS time is wrong)
    val ageMs = (SystemClock.elapsedRealtimeNanos() - loc.elapsedRealtimeNanos) / 1_000_000
    val at = now - ageMs.coerceIn(0, 120_000)
    val p = JSONObject()
      .put("lat", loc.latitude).put("lng", loc.longitude)
      .put("at", iso.format(Date(at)))
    if (loc.hasSpeed()) p.put("speedKmh", Math.round(loc.speed * 3.6 * 10) / 10.0)
    if (loc.hasBearing()) p.put("heading", Math.round(loc.bearing).toInt())
    if (loc.hasAccuracy()) p.put("accuracyM", Math.round(loc.accuracy).toInt())
    synchronized(queue) {
      queue.addLast(p)
      while (queue.size > MAX_QUEUE) queue.removeFirst()
      queued = queue.size
    }
  }

  @Deprecated("Deprecated in Java") override fun onStatusChanged(provider: String?, status: Int, extras: Bundle?) {}
  override fun onProviderEnabled(provider: String) { if (provider == LocationManager.GPS_PROVIDER && lastError == "GPS_OFF") lastError = null }
  override fun onProviderDisabled(provider: String) { if (provider == LocationManager.GPS_PROVIDER) lastError = "GPS_OFF" }

  /** Sends what is queued (on the worker thread). */
  private fun flush() {
    val trip = tripId ?: return
    if (!running) return
    val batch: List<JSONObject> = synchronized(queue) { queue.take(MAX_BATCH) }
    if (batch.isEmpty()) { updateNote(); return }
    if (lastError == "LOGIN_EXPIRED") { updateNote(); return } // wait for a fresh token
    var conn: HttpURLConnection? = null
    try {
      conn = (URL("$baseUrl/driver/trips/$trip/locations").openConnection() as HttpURLConnection).apply {
        requestMethod = "POST"; connectTimeout = 15000; readTimeout = 20000; doOutput = true
        setRequestProperty("Content-Type", "application/json")
        setRequestProperty("Authorization", "Bearer $token")
      }
      conn.outputStream.use { it.write(JSONObject().put("points", JSONArray(batch)).toString().toByteArray()) }
      val code = conn.responseCode
      val body = try { (if (code < 400) conn.inputStream else conn.errorStream)?.bufferedReader()?.use { it.readText() } } catch (_: Exception) { null }
      val json = try { if (body != null) JSONObject(body) else null } catch (_: Exception) { null }
      when {
        code in 200..299 -> {
          synchronized(queue) { repeat(batch.size) { if (queue.isNotEmpty()) queue.removeFirst() }; queued = queue.size }
          lastSentAt = System.currentTimeMillis()
          if (lastError != "GPS_OFF") lastError = null
          val data = json?.optJSONObject("data")
          if (data?.optString("status") == "ENDED") { main.post { finish("ENDED", data.optString("endReason").ifBlank { null }) }; return }
        }
        code == 401 -> lastError = "LOGIN_EXPIRED"
        code == 408 || code == 429 || code >= 500 -> lastError = "SERVER_BUSY" // try again next time
        else -> { // the trip is not this driver's any more, deleted, …: stop sharing
          val msg = json?.optString("message")?.takeIf { it.isNotBlank() } ?: "The server refused the position ($code)"
          main.post { finish("ERROR", null, msg) }
          return
        }
      }
    } catch (e: Exception) {
      lastError = "OFFLINE" // no network: keep the positions, send them later
    } finally {
      conn?.disconnect()
    }
    updateNote()
  }

  private fun finish(newStatus: String?, reason: String?, error: String? = null) {
    val wasRunning = running
    running = false
    stopUpdates()
    if (newStatus != null) status = newStatus else if (status == "RUNNING") status = "IDLE"
    endReason = reason
    if (error != null) lastError = error
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) stopForeground(STOP_FOREGROUND_REMOVE) else @Suppress("DEPRECATION") stopForeground(true)
    if (wasRunning && (newStatus == "ENDED" || newStatus == "ERROR")) {
      val text = when {
        newStatus == "ERROR" -> error ?: "Location sharing stopped."
        reason == "REACHED_CAMPUS" -> "Reached school — location sharing stopped."
        reason == "RETURNED_TO_CAMPUS" -> "Back at the campus — location sharing stopped."
        reason == "LAST_STOP" -> "Last stop reached — location sharing stopped."
        reason == "TIMEOUT" -> "Stopped after 3 hours. Start a new trip if you are still driving."
        else -> "Trip ended — location sharing stopped."
      }
      channels()
      (getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).notify(NOTE_DONE, builder(CHANNEL_DONE).setContentTitle(title).setContentText(text).setAutoCancel(true).setOngoing(false).build())
    }
    stopSelf()
  }

  override fun onDestroy() {
    stopUpdates()
    running = false
    super.onDestroy()
  }

  // ---- notifications
  private fun channels() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    nm.createNotificationChannel(NotificationChannel(CHANNEL_LIVE, "Bus trip in progress", NotificationManager.IMPORTANCE_LOW).apply { description = "Shown while the bus location is being shared" })
    nm.createNotificationChannel(NotificationChannel(CHANNEL_DONE, "Bus trip ended", NotificationManager.IMPORTANCE_DEFAULT))
  }

  private fun builder(channel: String): Notification.Builder {
    val b = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) Notification.Builder(this, channel) else @Suppress("DEPRECATION") Notification.Builder(this)
    val open = packageManager.getLaunchIntentForPackage(packageName)
    if (open != null) b.setContentIntent(PendingIntent.getActivity(this, 0, open, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
    return b.setSmallIcon(android.R.drawable.ic_menu_mylocation)
  }

  private fun liveNote(text: String): Notification =
    builder(CHANNEL_LIVE).setContentTitle("$title — sharing location").setContentText(text).setOngoing(true).setOnlyAlertOnce(true).build()

  private fun updateNote() {
    if (!running) return
    val text = when (lastError) {
      "GPS_OFF" -> "GPS is off — please turn on Location"
      "OFFLINE" -> "No internet — ${queued} positions waiting, will send automatically"
      "LOGIN_EXPIRED" -> "Open the SCOMS app to continue sharing"
      "SERVER_BUSY" -> "Server busy — retrying"
      else -> if (lastSentAt > 0) "Last sent ${clock.format(Date(lastSentAt))}" else "Waiting for GPS…"
    }
    (getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).notify(NOTE_LIVE, liveNote(text))
  }
}
