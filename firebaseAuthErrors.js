export function getGoogleSignInErrorMessage(error) {
  switch (error?.code) {
    case 'auth/unauthorized-domain':
      return `This domain (${window.location.hostname}) is not authorized for Firebase Authentication. Add it under Firebase Console → Authentication → Settings → Authorized domains.`
    case 'auth/operation-not-allowed':
      return 'Google sign-in is disabled for this Firebase project. Enable the Google provider under Authentication → Sign-in method.'
    case 'auth/popup-blocked':
      return 'Your browser blocked the Google sign-in popup. Allow popups for this site and try again.'
    case 'auth/network-request-failed':
      return 'Google sign-in could not reach Firebase. Check your network connection and try again.'
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return ''
    default:
      return `Google sign-in failed (${error?.code || 'unknown Firebase error'}). Check the Firebase Auth settings and browser console.`
  }
}
