/**
 * Worker `rueckmeldung-mail` (LLH-2517): Einstieg für Cloudflare Email Routing an der Regel
 * rueckmeldung@lifeline-hub.de. Nur Verdrahtung, der Ablauf steht in `handler.mjs`. Ausrollen
 * und Secret: `scripts/AGENTS.md`, „Rückmeldungen“.
 */
import PostalMime from 'postal-mime';
import { einwerfen } from '../zunder.mjs';
import { handleEmail } from './handler.mjs';

export default {
  async email(message, env) {
    await handleEmail(message, env, {
      parse: (raw) => PostalMime.parse(raw),
      einwerfen,
      log: (zeile) => console.log(zeile),
    });
  },
};
