import { initializeApp } from "firebase/app";
import { getFirestore } from "firebase/firestore";

const firebaseConfig = {
  apiKey: "AIzaSyBkGJv0Z9m8RtByXdcDsAIfNqDVFsVlVOM",
  authDomain: "magnata-app.firebaseapp.com",
  projectId: "magnata-app",
  storageBucket: "magnata-app.firebasestorage.app",
  messagingSenderId: "17972562741",
  appId: "1:17972562741:web:e55a63b848260b64329a7c"
};

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);

console.log("Firebase conectado com sucesso!");
