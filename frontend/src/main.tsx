// Reihenfolge zählt: erst Farb-/Formrollen, dann das globale CSS, das sie benutzt.
import './theme/rollen.css';
import './index.css';
// Druckmechanik aller Druckstücke; greift nur unter `@media print` mit Druckwurzel.
import './druck/druck.css';
import React from 'react';
import ReactDOM from 'react-dom/client';
import { App as AntApp } from 'antd';
import { QueryClientProvider } from '@tanstack/react-query';
import { ReactQueryDevtools } from '@tanstack/react-query-devtools';
import { createBrowserRouter, RouterProvider } from 'react-router';
import { registerSW } from 'virtual:pwa-register';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import { appRouten } from './App';
import { merkeRouten } from './rueckmeldung/adresse';
import { registerSchriften } from './theme/schriften';
import { ThemeModeProvider } from './theme/ThemeModeProvider';
import { erzeugeQueryClient } from './api/queryClient';
import { meldeAppAktualisierungVerfuegbar, setzeAppAktualisierer } from './pwa/appAktualisierung';
import { installiereEnterBleibt } from './lib/enterBleibt';

dayjs.extend(utc);
// Ein Enter, das einen Dialog öffnete, sendet ihn nicht gleich ab (LLH-2439).
installiereEnterBleibt();
// Das erste Bild wartet auf die Bildschirm-Schriften, höchstens `SCHRIFT_FRIST_MS` (LLH-1272).
const schriften = registerSchriften();

const updateSW = registerSW({
  immediate: true,
  onNeedRefresh: meldeAppAktualisierungVerfuegbar,
});
setzeAppAktualisierer(updateSW);

const queryClient = erzeugeQueryClient();
// Für den Bereich im Rückmeldeformular (LLH-1549): nur das Routenmuster, nie Kennungen.
merkeRouten(appRouten);
const router = createBrowserRouter(appRouten);

void schriften.then(() => {
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <QueryClientProvider client={queryClient}>
        <ThemeModeProvider>
          <AntApp>
            <RouterProvider router={router} />
          </AntApp>
        </ThemeModeProvider>
        <ReactQueryDevtools initialIsOpen={false} />
      </QueryClientProvider>
    </React.StrictMode>,
  );
});
