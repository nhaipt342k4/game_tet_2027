// =====================================================================
//  CẤU HÌNH FIREBASE (config web của Firebase không phải bí mật;
//  bảo vệ dữ liệu nằm ở Rules của Realtime Database).
// =====================================================================
export const firebaseConfig = {
  apiKey: "AIzaSyAtF5bCBYrsskjkOjie532Kx3rUSFHheZ4",
  authDomain: "li-xi-tet-2027.firebaseapp.com",
  databaseURL: "https://li-xi-tet-2027-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "li-xi-tet-2027",
  storageBucket: "li-xi-tet-2027.firebasestorage.app",
  messagingSenderId: "474353602143",
  appId: "1:474353602143:web:2bf5f4afe981fe0e7555ea",
};

// Mã PIN vào trang admin.html. Chỉ là khóa phía trình duyệt, phù hợp việc gia đình.
export const ADMIN_PIN = "307295";

export const isConfigured = () =>
  !!firebaseConfig.apiKey &&
  !firebaseConfig.apiKey.startsWith("PASTE") &&
  !firebaseConfig.databaseURL.includes("PASTE");
