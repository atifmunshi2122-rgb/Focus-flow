import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    if (import.meta.env.DEV) {
      navigator.serviceWorker.getRegistrations().then((regs) => {
        for (const r of regs) void r.unregister();
      }).catch(() => {});
    } else {
      navigator.serviceWorker.register('/sw.js').catch((err) => {
        console.warn('[SW] ServiceWorker registration failed:', err);
      });
    }
  });
}

createRoot(document.getElementById('root')!).render(<App />);

// Smoothly dismiss branded boot splash once React mounts
requestAnimationFrame(() => {
  const splash = document.getElementById('ff-boot-splash');
  if (splash) {
    splash.style.opacity = '0';
    splash.style.visibility = 'hidden';
    setTimeout(() => splash.remove(), 260);
  }
});
