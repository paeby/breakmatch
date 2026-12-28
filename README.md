# BreakMatch M v2 — PWA avec Connexion Google (GitHub + Vercel + Firebase)

Application web installable (PWA) de swipe à deux en mode **Blind Voting**, sécurisée par **Google Authentication** (mode production Firestore), au style **BMW Tuning M Performance**.

## Déploiement rapide (0 CHF)

1. **Firebase — Firestore + Google Auth** :
   - Activez **Firestore Database** en **mode production** (`europe-west6` Zurich).
   - Dans **Authentication > Sign-in method**, activez **Google**.
   - Dans **Firestore Database > Règles**, publiez :
     ```javascript
     rules_version = '2';
     service cloud.firestore {
       match /databases/{database}/documents {
         match /rooms/{roomId}/{document=**} {
           allow read, write: if request.auth != null
             && request.auth.token.email in [
               "ton.email@gmail.com",
               "email.copain@gmail.com"
             ];
         }
       }
     }
     ```
   - Dans **Paramètres du projet > Vos applications > Web (`</>`)**, récupérez les 6 valeurs `firebaseConfig`.
2. **GitHub** :
   - Déposez tout le contenu de ce dossier dans votre dépôt privé `breakmatch-m`.
3. **Vercel** :
   - Importez le dépôt GitHub sur https://vercel.com.
   - Ajoutez les 6 variables d'environnement de `.env.example` (`VITE_FIREBASE_*`) et cliquez sur **Deploy**.
4. **Autoriser le domaine Vercel dans Firebase (important !)** :
   - Dans **Firebase > Authentication > Paramètres > Domaines autorisés**, ajoutez votre domaine `votre-app.vercel.app`.
5. **Installer sur vos 2 téléphones** :
   - iPhone (Safari) : Partager -> *Sur l'écran d'accueil*.
   - Android (Chrome) : Menu `⋮` -> *Installer l'application*.
