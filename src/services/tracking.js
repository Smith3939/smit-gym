import { activityStore } from './activityStore';
import { useState, useEffect } from 'react';
import { doc, collection, onSnapshot, query, where } from 'firebase/firestore';
import { db } from '../config/firebase';
export function dayKey(d = new Date()) {
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-');
}
export function useDay() {
  const [day, setDay] = useState(dayKey);
  useEffect(() => {
    const timer = setInterval(() => setDay(dayKey()), 15000);
    return () => clearInterval(timer);
  }, []);
  return day;
}
export function useTracking(uid, kind, day) {
  const key = [uid, day, kind].join(':');
  const [snapshot, setSnapshot] = useState(null);
  useEffect(() => {
    if (!uid) return;
    let ref = collection(db, 'users', uid, kind);
    if (kind === 'waterLog') ref = doc(ref, day);
    if (kind === 'workoutLogs') {
      const start = new Date(day + 'T00:00:00');
      start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
      ref = query(ref, where('createdAt', '>=', start));
    }
    return onSnapshot(
      ref,
      (s) =>
        setSnapshot({
          key,
          value:
            kind === 'waterLog'
              ? s.data() || {}
              : s.docs.map((d) => ({ ...d.data(), id: d.id })),
        }),
      () => setSnapshot({ key, error: true }),
    );
  }, [key]);
  return snapshot?.key === key ? snapshot : {};
}
export const {
  newWorkoutId,
  saveWorkoutLog,
  saveWorkoutDraft,
  getWorkoutDraft,
  waterTotal,
  recordWeight,
  changeWater,
} = activityStore(db);
