const { onDocumentDeleted } = require('firebase-functions/v2/firestore');
const { initializeApp } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');
const { getStorage } = require('firebase-admin/storage');
initializeApp();

exports.cleanDeletedPost = onDocumentDeleted(
  { document: 'posts/{postId}', retry: true },
  async (event) => {
    if (!event.data) return;
    const { uid, videoPath } = event.data.data();
    const tokens = typeof videoPath === 'string' ? videoPath.split('/') : [];
    if (
      tokens.length === 3 &&
      tokens[0] === 'shorts' &&
      tokens[1] === uid &&
      tokens[2]
    ) {
      await getStorage()
        .bucket('smith-gymai.firebasestorage.app')
        .file(videoPath)
        .delete({ ignoreNotFound: true });
    }
    await getFirestore().recursiveDelete(event.data.ref.collection('likes'));
  },
);
