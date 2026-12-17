import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { initialLocale, loadLocale } from './i18n';
import './styles.css';

// Carrega o idioma antes da primeira pintura (sem piscar em português quando o navegador é de outro idioma).
await loadLocale(initialLocale()).catch(() => undefined);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
