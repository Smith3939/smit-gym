import { test } from 'node:test';
import assert from 'node:assert/strict';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { collection, doc, getDocs, getDoc, setDoc } from 'firebase/firestore';
import { readFileSync } from 'node:fs';
import { activityStore } from '../src/services/activityStore.js';

test('workout retries, concurrent water edits, legacy glasses and atomic weight updates', async () => {
  const env = await initializeTestEnvironment({
    projectId: 'demo-smit-gym',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
  });
  try {
    const uid = 'tracking-test';
    const db = env.authenticatedContext(uid).firestore();
    const store = activityStore(db);
    const user = doc(db, 'users', uid);
    const logId = store.newWorkoutId(uid);
    const session = { sessionKey: 'A' };
    await store.saveWorkoutDraft(uid, 'A', { logId });
    await Promise.all([
      store.saveWorkoutLog(uid, session, logId),
      store.saveWorkoutLog(uid, session, logId),
    ]);
    await store.saveWorkoutDraft(uid, 'A', { logId });
    assert.equal(await store.getWorkoutDraft(uid, 'A'), null);
    assert.equal((await getDocs(collection(user, 'workoutLogs'))).size, 1);
    await store.saveWorkoutLog(uid, session, store.newWorkoutId(uid));
    assert.equal((await getDocs(collection(user, 'workoutLogs'))).size, 2);
    const day = '2026-12-14';
    const ref = doc(user, 'waterLog', day);
    await setDoc(ref, { glasses: 2 });
    await Promise.all(
      [250, 500].map((amount) => store.changeWater(uid, day, amount)),
    );
    const water = (await getDoc(ref)).data();
    assert.equal(water.totalMl, 1250);
    const latest = water.entries[0];
    await store.changeWater(uid, day, 0, latest.id);
    await assert.rejects(store.changeWater(uid, day, 0, latest.id));
    assert.equal((await getDoc(ref)).data().totalMl, 1250 - latest.amount);
    await store.recordWeight(uid, 72.3);
    assert.equal((await getDoc(user)).data().weight, '72.3');
    assert.equal(
      (await getDocs(collection(user, 'weightHistory'))).docs[0].data().weight,
      72.3,
    );
  } finally {
    await env.cleanup();
  }
});
