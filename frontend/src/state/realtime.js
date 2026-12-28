import { io } from "socket.io-client";
import { API_URL } from "../api/client.js";

export function connectRealtime({ token, onChange, onLocation, onNotification, onSessionEnd }) {
  const watched = new Set();
  const socket = io(API_URL, { path: "/realtime", auth: { token } });
  socket.on("connect", () => {
    watched.forEach((id) => socket.emit("order:subscribe", id, () => {}));
    onChange(); // نعوض أي تحديثات فاتت وقت الانقطاع
  });
  socket.on("order.updated", onChange);
  socket.on("driver.location", onLocation);
  socket.on("notification.created", onNotification);
  socket.on("session.ended", onSessionEnd);
  return {
    watch(orderId) {
      watched.add(orderId);
      if (socket.connected) socket.emit("order:subscribe", orderId, () => {});
      return () => { watched.delete(orderId); socket.emit("order:unsubscribe", orderId, () => {}); };
    },
    close: () => socket.close(),
  };
}
