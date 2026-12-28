import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
// Fonts are bundled so Cura looks right offline.
import '@fontsource-variable/archivo';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/500.css';
import App from './App';
import { restoreDesktopSession } from './api';
import './styles.css';

void restoreDesktopSession().finally(() => {
  createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
});
