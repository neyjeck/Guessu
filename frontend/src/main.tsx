import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import { AuthProvider } from './context/AuthContext';
import { InventoryProvider } from './context/InventoryContext';
import { LanguageProvider } from './context/LanguageContext';
import { MultiplayerProvider } from './context/MultiplayerContext';
import './index.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <LanguageProvider>
      <AuthProvider>
        <InventoryProvider>
          <MultiplayerProvider>
            <App />
          </MultiplayerProvider>
        </InventoryProvider>
      </AuthProvider>
    </LanguageProvider>
  </React.StrictMode>,
);
