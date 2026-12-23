import React from 'react';
import ReactDOM from 'react-dom/client';
import { HeroUIProvider, ToastProvider } from '@heroui/react';
import { MotionConfig } from 'framer-motion';
import App from './App';
import './index.css';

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
