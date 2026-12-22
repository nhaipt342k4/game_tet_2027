// =====================================================================
//  CẤU HÌNH FIREBASE  –  DÁN CONFIG CỦA BẠN VÀO ĐÂY
//  Firebase Console → Project settings (⚙) → Your apps → Web app (</>)
//  → copy object `firebaseConfig` rồi thay các giá trị bên dưới.
//  LƯU Ý: bắt buộc phải có `databaseURL` (Realtime Database).
// =====================================================================
export const firebaseConfig = {
  apiKey: "PASTE_API_KEY_HERE",
  authDomain: "PASTE_PROJECT_ID.firebaseapp.com",
  databaseURL: "https://PASTE_PROJECT_ID-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "PASTE_PROJECT_ID",
  storageBucket: "PASTE_PROJECT_ID.appspot.com",
  messagingSenderId: "PASTE_SENDER_ID",
  appId: "PASTE_APP_ID",
};

// Mã PIN vào trang admin.html (ĐỔI NGAY!). Đây chỉ là khóa phía trình duyệt,
// phù hợp việc gia đình – xem phần "Bảo mật" trong hướng dẫn.
export const ADMIN_PIN = "2027";

export const isConfigured = () =>
  !!firebaseConfig.apiKey &&
  !firebaseConfig.apiKey.startsWith("PASTE") &&
  !firebaseConfig.databaseURL.includes("PASTE");
