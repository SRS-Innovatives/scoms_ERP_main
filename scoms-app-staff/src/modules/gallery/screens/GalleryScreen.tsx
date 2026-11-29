import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  Dimensions,
  FlatList,
  Image,
  Modal,
  PermissionsAndroid,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { launchCamera, launchImageLibrary } from 'react-native-image-picker';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { colors, moduleColor, radius, shadow, spacing, typography } from '../../../constants/theme';
import { LoadingView } from '../../../components/LoadingView';
import { ErrorView } from '../../../components/ErrorView';
import { EmptyView } from '../../../components/EmptyView';
import { Button } from '../../../components/Button';
import { TextField } from '../../../components/TextField';
import { queryKeys } from '../../../services/api/queryKeys';
import { Album, PickedAsset, Photo, fetchAlbums, fetchPhotoPage, toDataUri, uploadPhoto } from '../services/galleryService';

const tint = moduleColor('gallery');
const WIDTH = Dimensions.get('window').width;
const GAP = spacing.sm;
const ALBUM_W = (WIDTH - spacing.md * 2 - GAP) / 2;
const PHOTO_W = (WIDTH - spacing.md * 2 - GAP * 2) / 3;
const MAX_AT_ONCE = 5;
// resized ON THE PHONE before upload — a camera photo is several MB, a 1600 px one is a few hundred KB
const PICK = { mediaType: 'photo' as const, includeBase64: true, maxWidth: 1600, maxHeight: 1600, quality: 0.8 as const };

const CATEGORY: Record<string, string> = { EVENTS: 'Events', SPORTS: 'Sports', ACADEMICS: 'Academics', CULTURAL: 'Cultural', GENERAL: 'General' };

async function ensureCameraPermission(): Promise<boolean> {
  if (Platform.OS !== 'android') return true; // iOS asks on first use
  const r = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.CAMERA);
  return r === PermissionsAndroid.RESULTS.GRANTED;
}

function Viewer({ photo, onClose }: { photo: Photo | null; onClose: () => void }) {
  return (
    <Modal visible={!!photo} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.viewer}>
        {photo ? <Image source={{ uri: photo.imageData }} style={styles.viewerImg} resizeMode="contain" accessibilityLabel={photo.caption ?? 'Photo'} /> : null}
        {photo?.caption ? <Text style={styles.viewerCaption}>{photo.caption}</Text> : null}
        <TouchableOpacity onPress={onClose} style={styles.viewerClose} accessibilityRole="button" accessibilityLabel="Close">
          <Icon name="close" size={28} color="#fff" />
        </TouchableOpacity>
      </View>
    </Modal>
  );
}

function AddPhotos({ album, onClose }: { album: Album; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [assets, setAssets] = useState<PickedAsset[]>([]);
  const [caption, setCaption] = useState('');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);

  const take = (list?: PickedAsset[]) => {
    if (list?.length) setAssets((prev) => [...prev, ...list].slice(0, MAX_AT_ONCE));
  };
  const fromLibrary = async () => {
    const r = await launchImageLibrary({ ...PICK, selectionLimit: MAX_AT_ONCE - assets.length });
    if (r.errorCode) Alert.alert('Could not open the gallery', r.errorMessage || 'Please try again.');
    else take(r.assets as PickedAsset[] | undefined);
  };
  const fromCamera = async () => {
    if (!(await ensureCameraPermission())) {
      Alert.alert('Camera is off', 'Allow the camera for this app in your phone’s settings to take photos here.');
      return;
    }
    const r = await launchCamera(PICK);
    if (r.errorCode === 'camera_unavailable') Alert.alert('No camera', 'This phone has no camera available.');
    else if (r.errorCode) Alert.alert('Could not open the camera', r.errorMessage || 'Please try again.');
    else take(r.assets as PickedAsset[] | undefined);
  };

  const upload = async () => {
    setBusy(true);
    setProgress(0);
    const failed: PickedAsset[] = [];
    const reasons: string[] = [];
    for (let i = 0; i < assets.length; i += 1) {
      const uri = toDataUri(assets[i]);
      if ('error' in uri) {
        failed.push(assets[i]);
        reasons.push(uri.error);
      } else {
        try {
          await uploadPhoto(album.id, uri.uri, caption);
        } catch (err: any) {
          failed.push(assets[i]);
          reasons.push(err?.response?.data?.message || 'A photo could not be uploaded');
        }
      }
      setProgress(i + 1);
    }
    setBusy(false);
    const done = assets.length - failed.length;
    if (done > 0) {
      queryClient.invalidateQueries({ queryKey: [...queryKeys.gallery, 'photos', album.id] });
      queryClient.invalidateQueries({ queryKey: [...queryKeys.gallery, 'albums'] });
    }
    if (failed.length === 0) {
      Alert.alert('Uploaded', `${done} photo${done === 1 ? '' : 's'} added to “${album.title}”.`);
      onClose();
    } else {
      setAssets(failed); // keep what did not go, so one tap retries it
      Alert.alert(done ? 'Some photos did not upload' : 'Not uploaded', `${done ? `${done} uploaded. ` : ''}${failed.length} left — ${[...new Set(reasons)].join('; ')}.`);
    }
  };

  return (
    <View style={styles.sheet}>
      <View style={styles.sheetHead}>
        <Text style={styles.sheetTitle}>Add to “{album.title}”</Text>
        <TouchableOpacity onPress={onClose} disabled={busy} accessibilityRole="button" accessibilityLabel="Cancel adding photos" hitSlop={8}>
          <Icon name="close" size={24} color={colors.textSecondary} />
        </TouchableOpacity>
      </View>
      <View style={styles.sources}>
        <TouchableOpacity onPress={fromCamera} disabled={busy || assets.length >= MAX_AT_ONCE} style={styles.source} accessibilityRole="button">
          <Icon name="photo-camera" size={26} color={tint.solid} />
          <Text style={styles.sourceText}>Take a photo</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={fromLibrary} disabled={busy || assets.length >= MAX_AT_ONCE} style={styles.source} accessibilityRole="button">
          <Icon name="photo-library" size={26} color={tint.solid} />
          <Text style={styles.sourceText}>From gallery</Text>
        </TouchableOpacity>
      </View>
      {assets.length ? (
        <>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.thumbRow}>
            {assets.map((a, i) => (
              <View key={`${a.uri}-${i}`} style={styles.thumbWrap}>
                <Image source={{ uri: a.uri }} style={styles.thumb} />
                {!busy ? (
                  <TouchableOpacity onPress={() => setAssets((prev) => prev.filter((_, j) => j !== i))} style={styles.thumbX} accessibilityRole="button" accessibilityLabel="Remove this photo">
                    <Icon name="close" size={14} color="#fff" />
                  </TouchableOpacity>
                ) : null}
              </View>
            ))}
          </ScrollView>
          <TextField label="Caption (optional, for all)" value={caption} onChangeText={setCaption} maxLength={200} />
          <Button label={busy ? `Uploading ${progress}/${assets.length}…` : `Upload ${assets.length} photo${assets.length === 1 ? '' : 's'}`} icon="cloud-upload" onPress={upload} loading={busy} color={tint.solid} />
        </>
      ) : (
        <Text style={styles.hint}>Up to {MAX_AT_ONCE} photos at a time. They are shrunk on your phone first, so uploads are quick.</Text>
      )}
    </View>
  );
}

function AlbumView({ album, onBack }: { album: Album; onBack: () => void }) {
  const [adding, setAdding] = useState(false);
  const [viewing, setViewing] = useState<Photo | null>(null);
  const q = useInfiniteQuery({
    queryKey: [...queryKeys.gallery, 'photos', album.id],
    queryFn: ({ pageParam }) => fetchPhotoPage(album.id, pageParam),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page < last.totalPages ? last.page + 1 : undefined),
  });
  const photos = useMemo(() => (q.data?.pages ?? []).flatMap((p) => p.photos), [q.data]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (viewing) setViewing(null);
      else if (adding) setAdding(false);
      else onBack();
      return true;
    });
    return () => sub.remove();
  }, [onBack, viewing, adding]);

  return (
    <View style={styles.container}>
      <View style={styles.head}>
        <TouchableOpacity onPress={onBack} style={styles.back} accessibilityRole="button" accessibilityLabel="Back to albums" hitSlop={8}>
          <Icon name="arrow-back" size={22} color={colors.primary} />
        </TouchableOpacity>
        <View style={styles.flex}>
          <Text style={styles.headTitle} numberOfLines={1}>{album.title}</Text>
          <Text style={styles.meta}>{album.photoCount} photo{album.photoCount === 1 ? '' : 's'}{album.description ? ` · ${album.description}` : ''}</Text>
        </View>
      </View>

      {adding ? <AddPhotos album={album} onClose={() => setAdding(false)} /> : null}

      {q.isLoading ? (
        <LoadingView />
      ) : q.isError ? (
        <ErrorView onRetry={q.refetch} />
      ) : (
        <FlatList
          key="photos"
          data={photos}
          numColumns={3}
          keyExtractor={(p) => p.id}
          contentContainerStyle={styles.grid}
          columnWrapperStyle={styles.gridRow}
          refreshControl={<RefreshControl refreshing={q.isRefetching && !q.isFetchingNextPage} onRefresh={() => { q.refetch(); }} colors={[tint.solid]} />}
          onEndReached={() => { if (q.hasNextPage && !q.isFetchingNextPage) q.fetchNextPage(); }}
          onEndReachedThreshold={0.5}
          ListHeaderComponent={adding ? undefined : <Button label="Add photos" icon="add-a-photo" onPress={() => setAdding(true)} style={styles.addBtn} color={tint.solid} />}
          ListFooterComponent={q.isFetchingNextPage ? <ActivityIndicator style={styles.spin} color={tint.solid} /> : undefined}
          ListEmptyComponent={<EmptyView icon="photo" title="No photos yet" message="Be the first to add one to this album." />}
          renderItem={({ item }) => (
            <TouchableOpacity onPress={() => setViewing(item)} activeOpacity={0.85} accessibilityRole="imagebutton" accessibilityLabel={item.caption ?? 'Open photo'}>
              <Image source={{ uri: item.imageData }} style={styles.photo} />
            </TouchableOpacity>
          )}
        />
      )}
      <Viewer photo={viewing} onClose={() => setViewing(null)} />
    </View>
  );
}

/** School photo albums: browse them, and add photos (take one or pick from the gallery). Teachers, HODs, Principal, VP. */
export function GalleryScreen() {
  const [open, setOpen] = useState<Album | null>(null);
  const q = useQuery({ queryKey: [...queryKeys.gallery, 'albums'], queryFn: fetchAlbums });

  if (open) return <AlbumView album={open} onBack={() => setOpen(null)} />;
  if (q.isLoading) return <LoadingView />;
  if (q.isError) return <ErrorView onRetry={q.refetch} />;

  return (
    <FlatList
      key="albums"
      style={styles.container}
      data={q.data}
      numColumns={2}
      keyExtractor={(a) => a.id}
      contentContainerStyle={styles.grid}
      columnWrapperStyle={styles.gridRow}
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => { q.refetch(); }} colors={[tint.solid]} />}
      ListEmptyComponent={<EmptyView icon="photo-library" title="No albums yet" message="The school office creates albums; you can add photos to them here." />}
      renderItem={({ item }) => (
        <TouchableOpacity onPress={() => setOpen(item)} activeOpacity={0.85} style={styles.album} accessibilityRole="button" accessibilityLabel={`${item.title}, ${item.photoCount} photos`}>
          {item.coverImage ? (
            <Image source={{ uri: item.coverImage }} style={styles.cover} />
          ) : (
            <View style={[styles.cover, styles.noCover]}>
              <Icon name="photo-library" size={34} color={tint.solid} />
            </View>
          )}
          <View style={styles.albumBody}>
            <Text style={styles.albumTitle} numberOfLines={1}>{item.title}</Text>
            <Text style={styles.meta}>{item.photoCount} photo{item.photoCount === 1 ? '' : 's'} · {CATEGORY[item.category] ?? item.category}</Text>
          </View>
        </TouchableOpacity>
      )}
    />
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  flex: { flex: 1 },
  grid: { padding: spacing.md, paddingBottom: spacing.xl, flexGrow: 1 },
  gridRow: { marginBottom: GAP, justifyContent: 'flex-start', gap: GAP },
  spin: { marginVertical: spacing.md },
  meta: { ...typography.caption, color: colors.textSecondary },
  album: { width: ALBUM_W, backgroundColor: colors.surface, borderRadius: radius.lg, overflow: 'hidden', ...shadow(1) },
  cover: { width: '100%', height: ALBUM_W * 0.75, backgroundColor: colors.surfaceMuted },
  noCover: { alignItems: 'center', justifyContent: 'center' },
  albumBody: { padding: spacing.sm + 2 },
  albumTitle: { ...typography.body, fontWeight: '800', color: colors.textPrimary },
  head: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, padding: spacing.md, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  back: { marginRight: spacing.sm, padding: 4 },
  headTitle: { ...typography.h3, fontWeight: '800', color: colors.textPrimary },
  addBtn: { marginBottom: spacing.md },
  photo: { width: PHOTO_W, height: PHOTO_W, borderRadius: radius.sm, backgroundColor: colors.surfaceMuted },
  sheet: { backgroundColor: colors.surface, padding: spacing.md, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  sheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing.sm },
  sheetTitle: { ...typography.body, fontWeight: '800', color: colors.textPrimary, flex: 1, marginRight: spacing.sm },
  sources: { flexDirection: 'row', marginBottom: spacing.sm },
  source: { flex: 1, alignItems: 'center', backgroundColor: colors.surfaceMuted, borderRadius: radius.lg, paddingVertical: spacing.md, marginHorizontal: 4 },
  sourceText: { ...typography.caption, fontWeight: '700', color: colors.textPrimary, marginTop: 4 },
  hint: { ...typography.caption, color: colors.textSecondary, textAlign: 'center', marginTop: spacing.xs },
  thumbRow: { paddingVertical: spacing.sm },
  thumbWrap: { marginRight: spacing.sm },
  thumb: { width: 76, height: 76, borderRadius: radius.md, backgroundColor: colors.surfaceMuted },
  thumbX: { position: 'absolute', top: -6, right: -6, width: 22, height: 22, borderRadius: 11, backgroundColor: colors.danger, alignItems: 'center', justifyContent: 'center' },
  viewer: { flex: 1, backgroundColor: 'rgba(0,0,0,0.95)', justifyContent: 'center' },
  viewerImg: { width: '100%', height: '80%' },
  viewerCaption: { ...typography.body, color: '#fff', textAlign: 'center', padding: spacing.md },
  viewerClose: { position: 'absolute', top: 40, right: spacing.md, width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.18)', alignItems: 'center', justifyContent: 'center' },
});
