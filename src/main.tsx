import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { demarrerHorsLigne } from './ui/horsLigne';
import './ui/theme/global.css';
import './ui/theme/finitions.css';
import './ui/theme/onglets.css';
import './ui/theme/etapes.css';
import './ui/theme/etroit.css';

const racine = document.getElementById('root');
if (!racine) throw new Error('Élément #root introuvable dans index.html');

createRoot(racine).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

demarrerHorsLigne();
