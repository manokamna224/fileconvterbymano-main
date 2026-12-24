import { initializeApp } from 'firebase/app'
import { getAuth, GoogleAuthProvider } from 'firebase/auth'

const firebaseConfig = {
  apiKey: "AIzaSyBHpBC2bkTsmWO4PgoMK85erMWKbGdiq2M",
  authDomain: "file-converter-6f6eb.firebaseapp.com",
  projectId: "file-converter-6f6eb",
  storageBucket: "file-converter-6f6eb.firebasestorage.app",
  messagingSenderId: "991351819213",
  appId: "1:991351819213:web:145870b36b2718de6e1284",
  measurementId: "G-HP608NS0Y5"
}

const app = initializeApp(firebaseConfig)
export const auth = getAuth(app)
export const googleProvider = new GoogleAuthProvider()
