/**
 * Social Service - the fitness social network layer.
 *
 * Data model (Firestore):
 * - publicProfiles/{uid}  - what other users may see (name, photo, gym, city, geohash5)
 * - posts/{postId}        - feed posts (text / shared workout / shared meal, optional image)
 * - posts/{postId}/likes/{uid} - one doc per liking user
 * - buddyRequests/{id}    - workout-buddy requests between users
 *
 * Images are compressed client-side and stored as small base64 data-URIs
 * (no Firebase Storage needed for the beta).
 */

import {
  collection, doc, getDoc, getDocs, setDoc, addDoc, deleteDoc, updateDoc,
  query, where, orderBy, limit, serverTimestamp, getCountFromServer, deleteField, onSnapshot, Timestamp,
} from 'firebase/firestore';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import * as Location from 'expo-location';
import { getStorage, ref, deleteObject, uploadBytes, getDownloadURL } from 'firebase/storage';
import { db } from '../config/firebase';
import { nearbyPrefixes } from '../utils/geohash';

// ─── Public profiles ────────────────────────────────────────────────────────

/**
 * Create/update the public part of a user's profile.
 * Call whenever the private profile changes (name, gym, city, photo...).
 */
export async function upsertPublicProfile(uid, data) {
  // Never persist exact coordinates. deleteField also clears a legacy `location`
  // so the write still passes the rules on docs that already have one.
  const rest = { ...(data || {}) };
  delete rest.location;
  await setDoc(doc(db, 'publicProfiles', uid), {
    ...rest,
    location: deleteField(),
    updatedAt: serverTimestamp(),
  }, { merge: true });
}

export async function clearSharedLocation(uid) {
  await updateDoc(doc(db, 'publicProfiles', uid), {
    geohash5: deleteField(), location: deleteField(), updatedAt: serverTimestamp(),
  });
}

export async function scrubExactPublicLocation(uid) {
  if (!uid) return null;
  const snap = await getDoc(doc(db, 'publicProfiles', uid));
  if (!snap.exists()) return null;
  const data = snap.data();
  if ('location' in data) {
    await clearSharedLocation(uid);
    return null;
  }
  return data.geohash5 || null;
}

export async function getNearbyProfiles(location) {
  const results = await Promise.all(nearbyPrefixes(location).map(prefix =>
    getDocs(query(collection(db, 'publicProfiles'),
      where('geohash5', '>=', prefix), where('geohash5', '<', prefix + '\uf8ff')))
  ));
  return results.flatMap(snap => snap.docs.map(d => ({ ...d.data(), uid: d.id })));
}

export async function getActivePartnerProfiles() {
  const snap = await getDocs(query(collection(db, 'publicProfiles'),
    where('partnerCard.expiresAt', '>', Timestamp.now())));
  return snap.docs.map(d => ({ ...d.data(), uid: d.id }));
}

export function subscribeCommunity(uid, { posts, links, blocked, error }) {
  const listenPair = (name, fields, emit) => {
    const rows = [null, null];
    return fields.map((field, index) => onSnapshot(
      query(collection(db, name), where(field, '==', uid)),
      snap => {
        rows[index] = snap.docs.map(d => ({ ...d.data(), id: d.id }));
        if (rows.every(Boolean)) emit(rows.flat());
      }, error,
    ));
  };
  const cleanups = [
    onSnapshot(query(collection(db, 'posts'), orderBy('createdAt', 'desc'), limit(50)),
      snap => posts(snap.docs.map(d => ({ ...d.data(), id: d.id }))), error),
    ...listenPair('buddyRequests', ['fromUid', 'toUid'], links),
    ...listenPair('communityBlocks', ['ownerUid', 'targetUid'], blocked),
  ];
  return () => cleanups.forEach(stop => stop());
}

export function setCommunityBlock(ownerUid, targetUid, active) {
  const ref = doc(db, 'communityBlocks', ownerUid + '~' + targetUid);
  return active ? setDoc(ref, { ownerUid, targetUid }) : deleteDoc(ref);
}

export async function getCommunityBlocks(uid) {
  const snaps = await Promise.all(['ownerUid', 'targetUid'].map(field =>
    getDocs(query(collection(db, 'communityBlocks'), where(field, '==', uid)))));
  return snaps.flatMap(snap => snap.docs.map(d => d.data()));
}

export function reportCommunityProfile(reporterUid, targetUid, reason) {
  return setDoc(doc(db, 'communityReports', reporterUid + '~' + targetUid), {
    reporterUid, targetUid, reason, createdAt: serverTimestamp(),
  });
}

export function savePartnerCard(uid, { area, activity, availability }, name) {
  return upsertPublicProfile(uid, { name, partnerCard: {
    area, activity, availability, expiresAt: Timestamp.fromMillis(Date.now() + 7 * 86400000),
  } });
}

export function removePartnerCard(uid) {
  return updateDoc(doc(db, 'publicProfiles', uid), { partnerCard: deleteField() });
}

export async function getPublicProfile(uid) {
  const snap = await getDoc(doc(db, 'publicProfiles', uid));
  return snap.exists() ? { ...snap.data(), uid: snap.id } : null;
}

/** All public profiles for the "discover people" screen (fine for beta scale). */
export async function getAllPublicProfiles(max = 100) {
  const snap = await getDocs(query(collection(db, 'publicProfiles'), limit(max)));
  return snap.docs.map((d) => ({ ...d.data(), uid: d.id }));
}

// ─── Posts / feed ───────────────────────────────────────────────────────────

/**
 * @param {object} post - { uid, authorName, authorPhoto, text, image, type, payload }
 *   type: 'text' | 'workout' | 'meal'
 *   payload: structured data for shared workouts/meals
 */
export async function createPost(post) {
  const ref = await addDoc(collection(db, 'posts'), {
    ...post,
    createdAt: serverTimestamp(),
  });
  return ref.id;
}

export async function deletePost(postId) {
  await deleteDoc(doc(db, 'posts', postId));
}

export async function getFeedPosts(max = 50) {
  const snap = await getDocs(
    query(collection(db, 'posts'), orderBy('createdAt', 'desc'), limit(max))
  );
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

export async function getUserPosts(uid, max = 60) {
  const byUser = query(collection(db, 'posts'), where('uid', '==', uid));
  const toPost = d => ({ id: d.id, ...d.data() });
  try {
    const snap = await getDocs(query(byUser, orderBy('createdAt', 'desc'), limit(max)));
    return snap.docs.map(toPost);
  } catch (error) {
    if (error.code !== 'failed-precondition') throw error;
    // Keep profiles available while the composite index is building.
    const snap = await getDocs(byUser);
    return snap.docs.map(toPost)
      .sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0))
      .slice(0, max);
  }
}

// ─── Likes ──────────────────────────────────────────────────────────────────

export async function toggleLike(postId, uid) {
  const likeRef = doc(db, 'posts', postId, 'likes', uid);
  const existing = await getDoc(likeRef);
  if (existing.exists()) {
    await deleteDoc(likeRef);
    return false;
  }
  await setDoc(likeRef, { createdAt: serverTimestamp() });
  return true;
}

/** Returns { count, isLiked } for one post. */
export async function getLikeInfo(postId, uid) {
  const likesCol = collection(db, 'posts', postId, 'likes');
  const [countSnap, mySnap] = await Promise.all([
    getCountFromServer(likesCol),
    getDoc(doc(likesCol, uid)),
  ]);
  return { count: countSnap.data().count, isLiked: mySnap.exists() };
}

// ─── Buddy requests (workout partners) ──────────────────────────────────────

export async function sendBuddyRequest(from, to) {
  // Avoid duplicate pending requests in either direction.
  // (Two provable queries - security rules only let us read requests we're part of.)
  const key = pairKey(from.uid, to.uid);
  const [mine, theirs] = await Promise.all([
    getDocs(query(collection(db, 'buddyRequests'),
      where('pairKey', '==', key), where('fromUid', '==', from.uid))),
    getDocs(query(collection(db, 'buddyRequests'),
      where('pairKey', '==', key), where('toUid', '==', from.uid))),
  ]);
  const open = [...mine.docs, ...theirs.docs].find((d) => d.data().status !== 'declined');
  if (open) return { alreadyExists: true, id: open.id, status: open.data().status };

  const id=[from.uid,to.uid].sort().map(part=>encodeURIComponent(part).replace(/~/g,'%7E')).join('~');
  const requestRef=doc(db,'buddyRequests',id);
  try {
    await setDoc(requestRef, {
    fromUid: from.uid,
    fromName: from.name || '',
    fromPhoto: from.photo || null,
    toUid: to.uid,
    toName: to.name || '',
    pairKey: pairKey(from.uid, to.uid),
    status: 'pending',
    createdAt: serverTimestamp(),
  });
  } catch(error){
    const existing=await getDoc(requestRef);
    if(!existing.exists() || existing.data().status==='declined')throw error;
    return {alreadyExists:true,id,status:existing.data().status};
  }
  return { alreadyExists: false, id, status: 'pending' };
}

function pairKey(a, b) {
  return [a, b].sort().join('_');
}

export async function getIncomingRequests(uid) {
  const snap = await getDocs(query(
    collection(db, 'buddyRequests'),
    where('toUid', '==', uid),
    where('status', '==', 'pending'),
  ));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

/** All accepted + pending requests involving me (to label people in discovery). */
export async function getMyBuddyLinks(uid) {
  const [asFrom, asTo] = await Promise.all([
    getDocs(query(collection(db, 'buddyRequests'), where('fromUid', '==', uid))),
    getDocs(query(collection(db, 'buddyRequests'), where('toUid', '==', uid))),
  ]);
  return [...asFrom.docs, ...asTo.docs].map((d) => ({ id: d.id, ...d.data() }));
}

export async function respondToBuddyRequest(requestId, status) {
  await updateDoc(doc(db, 'buddyRequests', requestId), { status });
}

// ─── Images (pick + compress to base64 data-URI) ────────────────────────────

/**
 * Open the image library, compress the chosen photo and return a small
 * base64 data-URI (or null if cancelled). Fits Firestore's 1MB doc limit.
 */
export async function pickAndCompressImage({ maxWidth = 520, quality = 0.5 } = {}) {
  const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) return null;

  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsEditing: true,
    quality: 1,
  });
  if (result.canceled || !result.assets?.length) return null;

  let q = quality;
  for (let attempt = 0; attempt < 3; attempt++) {
    const manipulated = await ImageManipulator.manipulateAsync(
      result.assets[0].uri,
      [{ resize: { width: maxWidth } }],
      { compress: q, format: ImageManipulator.SaveFormat.JPEG, base64: true }
    );
    const dataUri = `data:image/jpeg;base64,${manipulated.base64}`;
    // Keep a comfortable margin under Firestore's 1MB document limit. Smaller
    // payloads also make publishing noticeably faster on mobile connections.
    if (dataUri.length < 450_000) return dataUri;
    q = q * 0.6;
  }
  return null;
}

// ─── Location ───────────────────────────────────────────────────────────────

/** Ask for permission and return { lat, lng } or null. Works on web + native. */
export async function getCurrentLocation() {
  const perm = await Location.requestForegroundPermissionsAsync();
  if (perm.status !== 'granted') return null;
  const pos = await Location.getCurrentPositionAsync({
    accuracy: Location.Accuracy.Balanced,
  });
  return { lat: pos.coords.latitude, lng: pos.coords.longitude };
}

/** Distance in km between two { lat, lng } points (haversine). */
export function distanceKm(a, b) {
  if (!a || !b || a.lat == null || b.lat == null) return null;
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) *
    Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s));
}

export function updatePost(postId, text) {
  return updateDoc(doc(db, 'posts', postId), { text, editedAt: serverTimestamp() });
}

export async function pickShortVideo() {
  const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permission.granted) throw new Error('יש לאפשר גישה לספריית המדיה');
  const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes:['videos'], videoMaxDuration:60 });
  if (result.canceled) return null;
  const asset = result.assets[0];
  if (!asset.duration || asset.duration > 60000 || asset.fileSize > 30 * 1024 * 1024) {
    throw new Error('בחר סרטון עד דקה ועד 30 מגה');
  }
  return asset;
}

export async function uploadShortVideo(uid, asset) {
  const response = await fetch(asset.uri);
  const blob = await response.blob();
  if (blob.size > 30 * 1024 * 1024) throw new Error('הסרטון גדול מדי');
  const file = ref(getStorage(), `shorts/${uid}/${Date.now()}-${Math.random().toString(36).slice(2)}`);
  await uploadBytes(file, blob, {contentType: asset.mimeType || 'video/mp4'});
  try { return {url:await getDownloadURL(file),path:file.fullPath}; }
  catch(error){ await deleteObject(file); throw error; }
}

export function discardUpload(path){
  return deleteObject(ref(getStorage(),path));
}
export function watchSharedPost(id,callback){
  return onSnapshot(doc(db,'posts',id),snap=>callback(snap.exists()?{...snap.data(),id}:null),()=>callback(null));
}
