import React, { useEffect, useMemo, useRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { WebView } from 'react-native-webview';
import { useQuery } from '@tanstack/react-query';
import { colors, moduleColors, radius, spacing, typography } from '../../../constants/theme';
import { useParent } from '../../../store/ParentContext';
import { LiveBus, fetchLiveBus } from '../services/liveBusService';

const tint = moduleColors.transport;
const ago = (iso: string | null) => {
  if (!iso) return '';
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  return s < 60 ? `${s} s ago` : `${Math.round(s / 60)} min ago`;
};

/**
 * The map: OpenStreetMap through Leaflet (same as the web portal — free, no key) inside a WebView. It loads
 * once; every refresh only moves the markers (window.scomsUpdate), so the map does not flicker or reset.
 */
const MAP_HTML = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"/>
<style>html,body,#m{height:100%;margin:0}.lbl{position:absolute;left:18px;top:-4px;white-space:nowrap;font:600 11px system-ui;background:rgba(255,255,255,.92);padding:1px 4px;border-radius:4px;color:#0f172a}</style>
</head><body><div id="m"></div>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<script>
var map=L.map('m',{zoomControl:true,attributionControl:true}).setView([20.59,78.96],5);
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'&copy; OpenStreetMap'}).addTo(map);
var layer=L.layerGroup().addTo(map), fitted='';
function dot(p,c,s,l){var h='<div style="width:'+s+'px;height:'+s+'px;border-radius:50%;background:'+c+';border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.45)"></div>'+(l?'<div class="lbl">'+l.replace(/</g,'&lt;')+'</div>':'');
 L.marker([p.lat,p.lng],{icon:L.divIcon({className:'',html:h,iconSize:[s,s],iconAnchor:[s/2,s/2]})}).addTo(layer);}
window.scomsUpdate=function(d){layer.clearLayers();
 (d.stops||[]).forEach(function(s){var mine=d.stop&&d.stop.id===s.id;dot(s,mine?'#9333ea':'#94a3b8',mine?16:10,mine?'Your stop: '+s.name:'');});
 if(d.campus)dot(d.campus,'#4f46e5',14,'School');
 if(d.trail&&d.trail.length>1)L.polyline(d.trail.map(function(p){return[p.lat,p.lng]}),{color:'#6366f1',weight:4,opacity:.7}).addTo(layer);
 if(d.bus)dot(d.bus,d.live?'#16a34a':'#f59e0b',20,d.busLabel);
 var pts=d.bus&&d.stop?[d.bus,d.stop]:(d.stops||[]);
 if(pts.length&&fitted!==d.fitKey){fitted=d.fitKey;if(pts.length===1)map.setView([pts[0].lat,pts[0].lng],15);else map.fitBounds(pts.map(function(p){return[p.lat,p.lng]}),{padding:[30,30],maxZoom:16});}
};
window.ReactNativeWebView&&window.ReactNativeWebView.postMessage('ready');
</script></body></html>`;

/**
 * "Where is my bus?" — the child's own bus on the map with "about N min away" while a trip runs (refreshes
 * every 5 s then, every 30 s otherwise). Hidden when the child has no bus route or live tracking is not
 * available for this school.
 */
export function LiveBusCard() {
  const { activeChild } = useParent();
  const web = useRef<WebView>(null);
  const ready = useRef(false);
  const q = useQuery({
    queryKey: ['transport', 'live', activeChild?.id ?? 'self'],
    queryFn: fetchLiveBus,
    refetchInterval: (query) => ((query.state.data as LiveBus | undefined)?.trip ? 5000 : 30000),
    retry: false,
  });
  const d = q.data;
  const trip = d?.trip ?? null;
  const bus = useMemo(() => (trip && Number.isFinite(trip.lat) && Number.isFinite(trip.lng) ? { lat: trip.lat as number, lng: trip.lng as number } : null), [trip]);

  const payload = useMemo(() => (d?.enrolled ? {
    stops: d.route?.stops ?? [], stop: d.stop ?? null, campus: d.campus ?? null, trail: d.trail ?? [],
    bus, live: trip?.signal === 'LIVE', busLabel: `Bus ${d.vehicle?.number ?? ''}`.trim(), fitKey: bus ? 'bus' : 'route',
  } : null), [d, bus, trip]);

  const push = () => { if (ready.current && payload) web.current?.injectJavaScript(`window.scomsUpdate(${JSON.stringify(payload)});true;`); };
  useEffect(() => { push(); }, [payload]); // eslint-disable-line react-hooks/exhaustive-deps

  if (q.isError || !d || !d.enrolled) return null; // not on a bus route / tracking not available
  const hasMap = (d.route?.stops.length ?? 0) > 0;

  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <Icon name="directions-bus" size={22} color={tint.solid} />
        <Text style={styles.title}>Where is my bus?</Text>
        {trip ? (
          <View style={[styles.pill, trip.signal === 'LIVE' ? styles.pillLive : styles.pillWarn]}>
            <Text style={[styles.pillText, trip.signal === 'LIVE' ? styles.pillTextLive : styles.pillTextWarn]}>
              {trip.signal === 'LIVE' ? `Live · ${trip.session === 'MORNING' ? 'morning' : 'evening'}` : trip.signal === 'WAITING' ? 'Started — waiting' : `Last seen ${ago(trip.lastAt)}`}
            </Text>
          </View>
        ) : null}
      </View>
      {trip && d.eta ? (
        <View style={styles.eta}>
          <Text style={styles.etaMain}>About {d.eta.minutes} min away</Text>
          <Text style={styles.etaSub}>{d.eta.distanceKm} km from {d.stop?.name}</Text>
        </View>
      ) : (
        <Text style={styles.idle}>{trip ? 'The bus is on its way.' : 'The bus is not on a trip right now.'}</Text>
      )}
      {hasMap ? (
        <View style={styles.map}>
          <WebView
            ref={web}
            originWhitelist={['*']}
            source={{ html: MAP_HTML }}
            onMessage={(e) => { if (e.nativeEvent.data === 'ready') { ready.current = true; push(); } }}
            javaScriptEnabled
            domStorageEnabled
            setSupportMultipleWindows={false}
            accessibilityLabel="Map of the bus route"
          />
        </View>
      ) : <Text style={styles.idle}>The school has not put this route's stops on the map yet.</Text>}
      {!d.stop ? <Text style={styles.note}>Your stop is not set yet — the school will add it. You will still see the bus.</Text> : null}
      <Text style={styles.note}>You get a notification when the bus starts, when it is near your stop and when it reaches school. Times are estimates.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, marginBottom: spacing.md, borderWidth: 1, borderColor: colors.border },
  head: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  title: { ...typography.h3, color: colors.textPrimary, flex: 1 },
  pill: { borderRadius: radius.full, paddingHorizontal: spacing.sm, paddingVertical: 3 },
  pillLive: { backgroundColor: colors.successLight },
  pillWarn: { backgroundColor: colors.warningLight },
  pillText: { ...typography.caption, fontWeight: '700' },
  pillTextLive: { color: colors.success },
  pillTextWarn: { color: '#B45309' },
  eta: { backgroundColor: tint.soft, borderRadius: radius.md, padding: spacing.sm + 2, marginTop: spacing.sm },
  etaMain: { ...typography.h3, color: tint.solid },
  etaSub: { ...typography.caption, color: colors.textSecondary, marginTop: 2 },
  idle: { ...typography.body, color: colors.textSecondary, marginTop: spacing.sm },
  map: { height: 300, borderRadius: radius.md, overflow: 'hidden', marginTop: spacing.sm, borderWidth: 1, borderColor: colors.border },
  note: { ...typography.caption, color: colors.textSecondary, marginTop: spacing.sm },
});
