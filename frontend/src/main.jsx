import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import { AppProvider } from "./state/app.jsx";
import "./styles.css";

/**
 * شبكة أمان لكل صورة في التطبيق: أي <img> بيفشل تحميله بيتشال من الشاشة
 * بدل ما يظهر مكانه أيقونة مكسورة. المكوّن Img في components/ui.jsx بيعمل
 * أحسن من كده (بيحط أيقونة)، وده بيغطي الباقي.
 */
window.addEventListener("error", (event) => {
  if (event.target instanceof HTMLImageElement) event.target.classList.add("img-broken");
}, true);

/**
 * الاتجاه واللغة بيتحطوا على <html> قبل أول رسم، علشان أي نص بيقرأ اللغة من
 * الصفحة (العنوان، اسم المنطقة، التاريخ) يطلع صح من أول مرة مش بعد إعادة رسم.
 */
try {
  const saved = localStorage.getItem("food.lang") === "ar" ? "ar" : "en";
  document.documentElement.lang = saved;
  document.documentElement.dir = saved === "ar" ? "rtl" : "ltr";
} catch { /* التخزين مقفول */ }

createRoot(document.getElementById("root")).render(
  <AppProvider>
    <App />
  </AppProvider>
);
