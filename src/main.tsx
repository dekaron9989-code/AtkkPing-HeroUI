import React from 'react';
import ReactDOM from 'react-dom/client';
import { HeroUIProvider, ToastProvider } from '@heroui/react';
import { MotionConfig } from 'framer-motion';
import App from './App';
import { applyMotion, applyTheme, loadMotionMode, loadThemeMode } from './theme';
import './index.css';

/* v1.4.5 · 主题在 React 挂载之前先落到 <html data-theme>，避免深色机器上首帧白底闪一下 */
applyTheme(loadThemeMode());
applyMotion(loadMotionMode());

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <HeroUIProvider>
      <MotionConfig reducedMotion="always" transition={{ duration: 0 }}>
        <App />
      </MotionConfig>
      <ToastProvider placement="top-right" toastOffset={62} maxVisibleToasts={3} />
    </HeroUIProvider>
  </React.StrictMode>
);
