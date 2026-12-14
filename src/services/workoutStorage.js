import {swapStorage} from './swaps';
/**
 * Workout Storage Service
 * Handles Firestore persistence for workout programs, session logs,
 * exercise swap history, and cooldown logic for program variation.
 */

import { doc, setDoc, getDoc, updateDoc, collection, getDocs, query, orderBy, limit, serverTimestamp } from 'firebase/firestore';
import { db } from '../config/firebase';

/**
 * Cooldown configuration
 */
const WORKOUT_COOLDOWNS = {
  singleExerciseSwap: 24 * 60 * 60 * 1000,        // 24 hours between single exercise swaps
  fullSessionVariation: 14 * 24 * 60 * 60 * 1000,  // 2 weeks between full session AI variation
  fullProgramRegeneration: 30 * 24 * 60 * 60 * 1000, // 1 month between full program regeneration
  maxDailySwaps: 2,                                  // Max exercise swaps per day
};

/**
 * Save user's current workout program to Firestore
 * @param {string} uid - User ID
 * @param {object} program - Generated workout program
 * @returns {Promise<void>}
 */
export async function saveWorkoutProgram(uid, program) {
  if (!uid) return;

  const programData = {
    ...program,
    savedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    lastFullVariation: null,
    lastProgramRegeneration: serverTimestamp(),
  };

  await setDoc(doc(db, 'users', uid, 'workout', 'currentProgram'), programData);
}

/**
 * Load user's saved workout program from Firestore
 * @param {string} uid - User ID
 * @returns {Promise<object|null>} Saved program or null
 */
export async function loadWorkoutProgram(uid) {
  if (!uid) return null;

  try {
    const programDoc = await getDoc(doc(db, 'users', uid, 'workout', 'currentProgram'));
    if (programDoc.exists()) {
      return programDoc.data();
    }
    return null;
  } catch (error) {
    console.error('Error loading workout program:', error);
    return null;
  }
}

/**
 * Update the workout program after a swap or variation
 * @param {string} uid - User ID
 * @param {object} updatedProgram - Updated program object
 * @returns {Promise<void>}
 */
export async function updateWorkoutProgram(uid, updatedProgram) {
  if (!uid) return;

  await updateDoc(doc(db, 'users', uid, 'workout', 'currentProgram'), {
    ...updatedProgram,
    updatedAt: serverTimestamp(),
  });
}

export const {record:recordExerciseSwap,check:checkExerciseSwapCooldown}=swapStorage('workout',WORKOUT_COOLDOWNS.maxDailySwaps);

/**
 * Check if user can variate an entire session (2-week cooldown)
 * @param {string} uid - User ID
 * @param {string} dayKey - Which day to check
 * @returns {Promise<object>} { canVariate, reason, daysRemaining }
 */
export async function checkSessionVariationCooldown(uid, dayKey) {
  if (!uid) return { canVariate: false, reason: 'לא מחובר', daysRemaining: 0 };

  try {
    const programDoc = await getDoc(doc(db, 'users', uid, 'workout', 'currentProgram'));

    if (!programDoc.exists()) {
      return { canVariate: true, reason: '', daysRemaining: 0 };
    }

    const data = programDoc.data();
    const lastVariation = data.lastFullVariation?.toDate?.();

    if (!lastVariation) {
      return { canVariate: true, reason: '', daysRemaining: 0 };
    }

    const timeSince = Date.now() - lastVariation.getTime();
    const cooldown = WORKOUT_COOLDOWNS.fullSessionVariation;

    if (timeSince < cooldown) {
      const daysRemaining = Math.ceil((cooldown - timeSince) / (24 * 60 * 60 * 1000));
      return {
        canVariate: false,
        reason: `ניתן לגוון את האימון בעוד ${daysRemaining} ימים.\nהגבלה: פעם בשבועיים.`,
        daysRemaining,
      };
    }

    return { canVariate: true, reason: '', daysRemaining: 0 };
  } catch (error) {
    console.error('Error checking variation cooldown:', error);
    return { canVariate: true, reason: '', daysRemaining: 0 };
  }
}

/**
 * Check if user can regenerate their entire program (1-month cooldown)
 * @param {string} uid - User ID
 * @returns {Promise<object>} { canRegenerate, reason, daysRemaining }
 */
export async function checkProgramRegenerationCooldown(uid) {
  if (!uid) return { canRegenerate: false, reason: 'לא מחובר', daysRemaining: 0 };

  try {
    const programDoc = await getDoc(doc(db, 'users', uid, 'workout', 'currentProgram'));

    if (!programDoc.exists()) {
      return { canRegenerate: true, reason: '', daysRemaining: 0 };
    }

    const data = programDoc.data();
    const lastRegen = data.lastProgramRegeneration?.toDate?.();

    if (!lastRegen) {
      return { canRegenerate: true, reason: '', daysRemaining: 0 };
    }

    const timeSince = Date.now() - lastRegen.getTime();
    const cooldown = WORKOUT_COOLDOWNS.fullProgramRegeneration;

    if (timeSince < cooldown) {
      const daysRemaining = Math.ceil((cooldown - timeSince) / (24 * 60 * 60 * 1000));
      return {
        canRegenerate: false,
        reason: `ניתן לייצר תוכנית חדשה בעוד ${daysRemaining} ימים.\nהגבלה: פעם בחודש.`,
        daysRemaining,
      };
    }

    return { canRegenerate: true, reason: '', daysRemaining: 0 };
  } catch (error) {
    console.error('Error checking regeneration cooldown:', error);
    return { canRegenerate: true, reason: '', daysRemaining: 0 };
  }
}

/**
 * Mark that a full session variation was performed
 * @param {string} uid - User ID
 * @returns {Promise<void>}
 */
export async function markSessionVariation(uid) {
  if (!uid) return;

  await updateDoc(doc(db, 'users', uid, 'workout', 'currentProgram'), {
    lastFullVariation: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}
