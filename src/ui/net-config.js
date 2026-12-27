// net-config.js — which online database carries the shared tables. null switches playing with friends off.
//
// These values are public by design: they only say which Firebase project to talk to
// (https://firebase.google.com/docs/projects/api-keys). What anyone can read or change is decided by
// tools/firebase/rules.json, pasted into that project's Realtime Database. Never put a secret key here.
export const ONLINE = {
  apiKey: 'AIzaSyBpS4ySNkeKB488LgfIn-m9M1KAlo0FLWM',
  authDomain: 'blackjack-table-f38c0.firebaseapp.com',
  databaseURL: 'https://blackjack-table-f38c0-default-rtdb.asia-southeast1.firebasedatabase.app',
  projectId: 'blackjack-table-f38c0',
  appId: '1:392164328686:web:3ff211b3c333d397275fff',
};
