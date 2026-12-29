/**
 * BreakMatch M — Gmail Alert Auto-Forwarder (Google Apps Script, 0 CHF)
 *
 * Installation (2 minutes) :
 * 1. Allez sur https://script.google.com → Nouveau projet → collez ce script.
 * 2. Remplacez INGEST_SECRET par la même valeur que dans Vercel > Environment Variables (INGEST_SECRET).
 * 3. Cliquez sur "Exécuter" sur forwardSwissCarAlerts() une première fois pour autoriser Gmail.
 * 4. Dans le menu gauche → Déclencheurs (horloge) → Ajouter un déclencheur :
 *    - Fonction : forwardSwissCarAlerts
 *    - Source : Déclencheur horaire → Toutes les 15 minutes (ou toutes les heures)
 */

const BREAKMATCH_URL = 'https://breakmatch.vercel.app/api/ingest-email';
const INGEST_SECRET = 'REMPLACER_PAR_VOTRE_INGEST_SECRET_VERCEL';
const ROOM_CODE = 'BREAK-CH-2026';
const PROCESSED_LABEL = 'BreakMatch-Imported';

// Cherche les emails d'alertes récents des portails suisses (ou tout email avec le label "BreakMatch")
const GMAIL_QUERY =
  'newer_than:3d -label:' +
  PROCESSED_LABEL +
  ' (label:BreakMatch OR from:(autoscout24.ch OR comparis.ch OR autolina.ch OR tutti.ch OR anibis.ch OR ricardo.ch OR amag.ch OR emilfrey.ch))';

function forwardSwissCarAlerts() {
  let label = GmailApp.getUserLabelByName(PROCESSED_LABEL);
  if (!label) {
    label = GmailApp.createLabel(PROCESSED_LABEL);
  }

  const threads = GmailApp.search(GMAIL_QUERY, 0, 15);
  Logger.log('Found ' + threads.length + ' candidate thread(s)');

  for (const thread of threads) {
    const messages = thread.getMessages();
    let allSucceeded = true;

    for (const msg of messages) {
      const payload = {
        subject: msg.getSubject(),
        from: msg.getFrom(),
        html: msg.getBody(),
        text: msg.getPlainBody(),
        roomCode: ROOM_CODE,
      };

      const res = UrlFetchApp.fetch(BREAKMATCH_URL, {
        method: 'post',
        contentType: 'application/json',
        headers: {
          'x-ingest-secret': INGEST_SECRET,
        },
        payload: JSON.stringify(payload),
        muteHttpExceptions: true,
      });

      const code = res.getResponseCode();
      Logger.log('[' + code + '] ' + msg.getSubject() + ' -> ' + res.getContentText());

      if (code < 200 || code >= 300) {
        allSucceeded = false;
      }
    }

    if (allSucceeded) {
      thread.addLabel(label);
    }
  }
}
