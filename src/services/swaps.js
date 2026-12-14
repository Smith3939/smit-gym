import {
  collection,
  doc,
  runTransaction,
  serverTimestamp,
  getDoc,
} from 'firebase/firestore';
import { db } from '../config/firebase';
import { dayKey } from './tracking';
export function swapStorage(domain, max) {
  function counter(uid) {
    return doc(db, 'users', uid, domain, 'swapCounter');
  }
  function remaining(data, date) {
    return data?.date === date ? Math.max(0, max - data.count) : max;
  }
  async function record(uid, details) {
    if (!uid) return;
    const history = doc(
      collection(db, 'users', uid, domain, 'swapHistory', 'swaps'),
    );
    return runTransaction(db, async (tx) => {
      const date = dayKey();
      const left = remaining((await tx.get(counter(uid))).data(), date);
      if (!left) throw new Error('הגעת למגבלת ההחלפות היומית');
      tx.set(history, { ...details, date, timestamp: serverTimestamp() });
      tx.set(counter(uid), {
        date,
        count: max - left + 1,
        lastSwap: serverTimestamp(),
      });
    });
  }
  async function check(uid) {
    if (!uid)
      return {
        canSwap: false,
        reason: 'לא מחובר',
        remainingTime: 0,
        swapsRemaining: 0,
      };
    const data = (await getDoc(counter(uid))).data();
    const now = new Date();
    const left = remaining(data, dayKey(now));
    const midnight = new Date(now);
    midnight.setHours(24, 0, 0, 0);
    return {
      canSwap: left > 0,
      reason: left ? '' : 'הגעת למגבלת ההחלפות היומית',
      remainingTime: left ? 0 : midnight - now,
      swapsRemaining: left,
    };
  }
  return { record, check };
}
