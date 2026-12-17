import { useState } from 'react';
import { Button } from 'antd';
import KopierbarerText from '../components/KopierbarerText';
import { Datenfeld, Datenraster, Stapel, Textstufe, monoStil } from '../components/instrument';
import { helferOrgAppLink } from '../routing/deeplinks';
import { codeGruppiert } from '../pages/einstellungen/geraeteKern';
import { GeraeteKarte } from './GeraeteKarte';
import { HelferAppLaden, codeAusFragment, type HelferBezugswege } from './HelferAppLaden';

/**
 * Weiche des Org-QR im Browser (`/helfer-org#<CODE>`, LLH-2456): Scannt jemand den Org-QR
 * (LLH-2393, ADR-0153) mit der Kamera des Systems statt mit der Helfer-App, landet er hier.
 *
 * Die Seite bietet „In Lifeline Helfer öffnen“ (`lifeline-helfer://heimat?server=…#CODE`), zeigt
 * „Adresse“ und „Org-Code“ wie unter dem Org-QR in der Verwaltung (für „Adresse eingeben“ in der
 * App, LLH-2530) und die Download-Wege (`HelferAppLaden`). Sie beantragt nichts und fragt den
 * Server nichts. Der Code bleibt im Fragment (der Browser schickt es nie an den Server); die
 * Adresse ist der Host dieser Seite, also der Server aus dem QR.
 */
export default function HelferOrgWeichePage(bezug: HelferBezugswege = {}) {
  // Einmal beim ersten Rendern lesen.
  const [code] = useState(codeAusFragment);
  const host = window.location.host;

  return (
    <GeraeteKarte untertitel="Lifeline Helfer">
      <Stapel abstand="md">
        {code ? (
          <>
            <Textstufe stufe="kartentitel" als="h2">
              Zugang der Organisation
            </Textstufe>
            <Datenraster spalten={1}>
              <Datenfeld label="Adresse" mono>
                <KopierbarerText text={host} bezeichnung="Adresse">
                  <span data-schrift="kennung">{host}</span>
                </KopierbarerText>
              </Datenfeld>
              <Datenfeld label="Org-Code" mono>
                <KopierbarerText text={code} bezeichnung="Org-Code">
                  <span
                    data-lfh="helfer-code"
                    style={{ ...monoStil('datenwertKlein'), letterSpacing: '0.1em' }}
                  >
                    {codeGruppiert(code)}
                  </span>
                </KopierbarerText>
              </Datenfeld>
            </Datenraster>
            <Button
              type="primary"
              size="large"
              block
              href={helferOrgAppLink(window.location.origin, code)}
            >
              In Lifeline Helfer öffnen
            </Button>
          </>
        ) : (
          <Textstufe als="p">
            Diese Seite öffnet den Zugang einer Organisation. Bitte den QR-Code erneut scannen.
          </Textstufe>
        )}
        <HelferAppLaden {...bezug} />
      </Stapel>
    </GeraeteKarte>
  );
}
