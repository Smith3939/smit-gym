import {
  doc,
  collection,
  getDoc,
  runTransaction,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
export function activityStore(db) {
  function newWorkoutId(uid) {
    return doc(collection(db, 'users', uid, 'workoutLogs')).id;
  }
  async function saveWorkoutLog(uid, workoutData, logId) {
    const ref = doc(db, 'users', uid, 'workoutLogs', logId);
    const draft = doc(
      db,
      'users',
      uid,
      'workoutDrafts',
      encodeURIComponent(workoutData.sessionKey),
    );
    await runTransaction(db, async (tx) => {
      if ((await tx.get(ref)).exists()) return;
      const current = (await tx.get(draft)).data();
      if (current?.logId && current.logId !== logId)
        throw new Error('Draft changed');
      tx.set(ref, { ...workoutData, createdAt: serverTimestamp() });
      tx.delete(draft);
    });
    return logId;
  }

  async function saveWorkoutDraft(uid, sessionKey, data) {
    const draft = doc(
      db,
      'users',
      uid,
      'workoutDrafts',
      encodeURIComponent(sessionKey),
    );
    await runTransaction(db, async (tx) => {
      if (
        (
          await tx.get(doc(db, 'users', uid, 'workoutLogs', data.logId))
        ).exists()
      )
        return;
      const current = (await tx.get(draft)).data();
      if (current?.logId && current.logId !== data.logId)
        throw new Error('Draft changed');
      tx.set(draft, { ...data, sessionKey, updatedAt: serverTimestamp() });
    });
  }

  /** Load the current in-progress workout, if one exists. */
  async function getWorkoutDraft(uid, sessionKey) {
    if (!uid || !sessionKey) return null;
    const draftDoc = await getDoc(
      doc(db, 'users', uid, 'workoutDrafts', encodeURIComponent(sessionKey)),
    );
    return draftDoc.exists() ? draftDoc.data() : null;
  }
  function waterTotal(data) {
    return Number(data?.totalMl ?? (data?.glasses || 0) * 250);
  }
  async function changeWater(uid, day, amount, removeId) {
    const ref = doc(db, 'users', uid, 'waterLog', day);
    const id = doc(collection(ref, 'entries')).id;
    const time = new Date().toLocaleTimeString('he-IL', {
      hour: '2-digit',
      minute: '2-digit',
    });
    return runTransaction(db, async (tx) => {
      const data = (await tx.get(ref)).data() || {};
      const entries = data.entries || [];
      if (removeId && entries[0]?.id !== removeId) throw new Error('changed');
      const totalMl = Math.max(
        0,
        waterTotal(data) + (removeId ? -entries[0].amount : amount),
      );
      tx.set(
        ref,
        {
          date: day,
          totalMl,
          glasses: totalMl / 250,
          entries: removeId
            ? entries.slice(1)
            : [{ id, time, amount }, ...entries],
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );
    });
  }
  function recordWeight(uid, weight) {
    const user = doc(db, 'users', uid);
    const batch = writeBatch(db);
    batch.set(doc(collection(user, 'weightHistory')), {
      weight,
      date: new Date().toISOString(),
      createdAt: serverTimestamp(),
    });
    batch.set(user, { weight: String(weight) }, { merge: true });
    return batch.commit();
  }

  return {
    newWorkoutId,
    saveWorkoutLog,
    saveWorkoutDraft,
    getWorkoutDraft,
    waterTotal,
    recordWeight,
    changeWater,
  };
}
