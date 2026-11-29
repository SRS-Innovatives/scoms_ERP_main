# Staff app — foreground service (location) declaration

Play Console → App content → **Foreground service permissions** → `FOREGROUND_SERVICE_LOCATION`.
The app does **not** ask for background location (`ACCESS_BACKGROUND_LOCATION`) — only "while using the app" location,
kept alive during a trip by a foreground service with a visible notification.

## Which task needs it

> **Navigation / location sharing for a user-initiated trip.**
> A school bus driver presses "Start trip" in the Driver area. While the trip runs, the app shares the bus's position
> with the school and the parents of the children on that bus, so they can see where the bus is and when it will
> reach their stop. A notification ("SCOMS Staff — sharing location") is shown for the whole trip. Sharing stops
> automatically when the bus reaches the school or its last stop (or after 3 hours), or when the driver presses
> "End trip". No location is read at any other time, and only staff linked to a bus as its driver see the Driver area.

## Why it must keep running with the screen off

> The driver cannot keep the phone unlocked while driving. Without the foreground service Android stops location
> updates when the screen turns off, and parents would lose the bus position during the trip.

## Video (required — 30 to 60 seconds, unlisted YouTube link)

Record on a real phone (screen recording):

1. Sign in to SCOMS Staff as a driver → open **Bus Driver**.
2. Press **Start morning trip** → allow location ("While using the app").
3. Show the notification "Bus … — sharing location" in the notification bar.
4. Lock the phone for a few seconds, unlock it — the trip is still running ("last sent …").
5. Press **End trip** → the notification disappears.
