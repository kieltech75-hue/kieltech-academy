<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />
</div>

# KielTech Academy

KielTech Academy is a React/Vite learning portal served by an Express server. AI-powered features and Gemini integration are disabled.

## Run Locally

**Prerequisites:** Node.js

1. Install dependencies: `npm install`
2. Start the development server: `npm run dev`

## Firebase Hosting

The app uses Firebase Authentication and Cloud Firestore. Firebase Hosting serves the static Vite build; it does not run the Express server.

Google sign-in uses redirect mode. Because the site is hosted at `kieltech-academy.web.app`, the Firebase web config uses that same origin as `authDomain` to avoid cross-site storage restrictions during redirect sign-in. In Google Cloud Console, add `https://kieltech-academy.web.app/__/auth/handler` as an authorized redirect URI for the OAuth web client used by Firebase Authentication. Ensure `kieltech-academy.web.app` is also listed under Firebase Authentication's authorized domains. The Google account chooser's displayed product name is controlled by the OAuth consent-screen branding in Google Cloud Console; it is separate from the redirect-domain setting.

1. Install dependencies: `npm install`
2. Sign in to Firebase CLI: `npx firebase-tools login`
3. Build the site: `npm run build`
4. Deploy the site, Firestore rules, and indexes to the configured `kieltech` project: `npx firebase-tools deploy --only hosting,firestore:rules,firestore:indexes`

The Hosting configuration publishes `dist`, routes client-side URLs to `index.html`, and applies cache headers to built assets. Review `firestore.rules` before deploying; they restrict student access to the student's own records, allow administrators to read student and learning records, and deny all other paths by default. No Gemini API key or AI service is required.

For local development, run `npm run dev`. For a standalone Express deployment, `npm start` serves the build from `dist`.

## Node Backend on Render

Firebase Hosting serves only the static frontend. Deploy the Express API as a Render Web Service and configure the frontend to call its Render URL directly.

1. In Render, create a **Web Service** from this repository and select the `main` branch. Use `npm install && npm run build` as the build command and `npm start` as the start command. The Node server serves the built frontend as well as the API, so the service can be checked at `/api/health`.
2. Add these private Render environment variables: `FIREBASE_PROJECT_ID=kieltech`, `GOOGLE_APPLICATION_CREDENTIALS=/etc/secrets/firebase-service-account.json`, `AUTH_CONTINUE_URL=https://kieltech-academy.web.app`, `PUBLIC_APP_URL=https://kieltech-academy.web.app`, and `ALLOWED_ORIGINS=https://kieltech-academy.web.app`.
3. Add the Firebase service-account JSON key in Render as a **Secret File** named `firebase-service-account.json` at `/etc/secrets/firebase-service-account.json`. Use a dedicated service account with permissions to verify Firebase ID tokens, read/write Firestore `user_roles`, and look up Firebase Authentication users. The curriculum workflow key may only have Firestore access and may not be sufficient for this API. Never paste credentials into chat or commit them.
4. Set the `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, and `SMTP_FROM_NAME` variables in Render. The backend uses these settings for custom email actions and automatically emails a student when a suspension expires. Expired suspensions are checked every minute and pending notices are retried if delivery fails; the email is sent only while the Node backend is running.
5. After Render deploys, set `VITE_API_BASE_URL` to the service origin (for example `https://your-service.onrender.com`, without a trailing slash) in the frontend build environment and rebuild/redeploy Firebase Hosting. The origin must match the deployed Render URL, and `ALLOWED_ORIGINS` must include the exact Firebase Hosting origin.
6. Verify `https://your-service.onrender.com/api/health` returns `{"status":"ok"}`, then sign out and back into KielTech. Set your `user_roles/{Firebase UID}` document's role to exactly `CEO & Founder` (with spaces and ampersand) for owner access.

For persistent language-model caching on Render, attach a disk with at least 100 MB free and set `ASSESSMENT_LANGUAGE_MODEL_DIR` to its mount path (for example, `/var/data/models/assessment-language`). Without a persistent disk the backend still downloads and caches the model outside the frontend, but may need to download it again after an instance restart.

The API enables CORS only for origins listed in `ALLOWED_ORIGINS`. Add any production custom domain there explicitly. Keep backend credentials in Render secret settings, never in `VITE_*` variables.

## Course Completion Certificates

Learners can request one server-issued certificate for each course after passing every stage assessment and the final exam with at least 70%. Learners must be signed in when taking the assessments so their answer selections can be checked by the API; guest attempts must be retaken while signed in. The API generates assessment questions and keeps answer keys in backend-managed attempt documents, returns questions without correctness data, calculates results on the server, and writes verified results to Firestore. Browser clients cannot write assessment results or read assessment attempt documents. Each certificate includes a public verification link at `/verify-certificate/{credentialId}`; the public response exposes only the learner name, course, credential ID, and issue date.

The certificate is a KielTech Academy online course-completion credential. It is not an accredited university degree, professional license, or guarantee of employment. Timed server-scored assessments reduce fabricated result records but cannot establish who completed an attempt or prevent outside assistance. Employers decide whether to recognize the credential.

## Assessment Integrity and Local Device Checks

Before a stage test or graduation exam, learners acknowledge a versioned notice, complete the local device checks, and explicitly consent to required live monitoring:

- **Monitored assessment:** camera, microphone, and the learner-selected screen are used for live checks in the browser. The app does not record or retain camera images, audio, screen content, or ID photos. Microphone level, face presence, sustained eye-direction estimates, and speech-activity estimates run locally using self-hosted models. Speech-like audio is not transcribed and speakers are not identified. For speech segments of at least five seconds, a short sample may be sent to the school backend for language identification; the backend processes it in memory and discards it after inference. Only confident language labels are saved as context, never as warnings. The 83 MB language model is downloaded and cached on the backend, not on the learner's device. After consent, the microphone stream is also relayed to the assigned live proctor. Estimates can be inaccurate: eye direction is affected by movement, lighting, camera placement, or device performance; nearby voices or noise can trigger speech detection; language identification may be wrong for short, accented, or noisy clips.
Camera, microphone, screen-sharing, and fullscreen checks are required for every attempt. Learners can use browser zoom, keyboard navigation, and screen readers; if a device or personal circumstance prevents the checks, contact the school before starting. The assessment does not ask learners to provide a diagnosis in the app. A live proctor must accept the request, establish the relay, and start the exam before questions or the timer are unlocked.

Once the assessment service starts a stage test or graduation exam, the application hides the navigation bar, course and role sidebars, and footer until the assessment is successfully submitted. If submission fails, navigation stays hidden while the learner retries; after submission, the result screen restores navigation.

Live monitoring is required and uses separate, explicit learner consent. On consent, the browser sends camera, microphone, and screen streams in real time through the school's TURN relay to an authorized proctor. The application does not record or store the streams; proctors must not record or retain them using separate tools. The app requires relay-only ICE configuration and fails closed if school TURN URLs or the server-only `TURN_SHARED_SECRET` are missing; it does not fall back to external STUN/TURN providers. The backend issues short-lived TURN credentials and authenticates proctor requests and signaling. Signaling messages contain connection setup data, not media, and are deleted when the session ends; session metadata is scheduled for deletion within 24 hours after session end or assessment expiry. If monitoring is interrupted, questions are locked and submission is unavailable until a proctor reconnects.

Before an attempt, the readiness screen checks browser support, camera/microphone and screen sharing, and can actively test reachability of the assessment API. During live sessions, both sides see relay status and connection quality; the proctor can retry ICE negotiation, and the learner can ask the assigned proctor to retry. Dedicated proctors and the CEO & Founder can set their availability, receive in-app request updates, optionally enable browser notifications while the dashboard is open, accept and assign requests to themselves, decline a request for themselves, start the exam after confirming the live connection, and end an active session. Only the accepting account can view that active session.

To enable required live monitoring, deploy the school-controlled Coturn relay below, then configure the Express backend with `TURN_URLS` and `TURN_SHARED_SECRET`. Keep both values in backend secret settings; never use `VITE_` variables or expose the shared secret to browsers. The included pilot setup is UDP-only; it does not configure TURN/TLS on TCP 5349. WebRTC media remains encrypted, but networks that block UDP may prevent a connection. No external relay fallback is used. Without this deployment configuration, assessments cannot begin.

### Deploying the school TURN relay (UDP pilot)

The relay is a separate Linux VPS, not the application server. A DigitalOcean Basic Droplet with 2 vCPUs, 2 GiB RAM, and 3,000 GiB transfer was the suggested pilot size (listed at about US$18/month when recommended; confirm current price, tax, and regional availability). This does not create or authorize a paid server. Choose a region near most learners and proctors, and use SSH-key access.

1. Create an Ubuntu 24.04 VPS and allow inbound SSH (TCP 22, restricted to your admin IP), UDP 3478, and UDP 49160–49259 in the provider firewall. On the host firewall, allow the same UDP ports; for UFW, use `sudo ufw allow 3478/udp` and `sudo ufw allow 49160:49259/udp`. Keep outbound DNS and UDP traffic available.
2. Install Docker Engine and its Compose plugin from Docker's official Ubuntu instructions. Copy the repository's `turn` folder to the VPS (for example, from PowerShell in the repository root: `scp -r .\turn ubuntu@VPS_PUBLIC_IP:/opt/kieltech-turn`), then connect over SSH and run:

   ```sh
   cd /opt/kieltech-turn
   sudo bash ./setup.sh
   ```

   Enter the VPS public IPv4 when prompted. The script generates a random 256-bit shared secret, writes the ignored `turnserver.conf`, and restricts access to the config and secret files. Do not commit or send either file to chat.
3. Start the relay and check its logs:

   ```sh
   sudo docker compose up -d
   sudo docker compose logs --tail=100 coturn
   ```

   Coturn runs as its unprivileged `nobody` user, uses host networking, and relays only UDP on the configured port range. The config disables TLS/DTLS listeners; do not open TCP/TLS 5349 for this setup.
4. In the Express backend's secret settings (Render, if that is where the API is deployed), set `TURN_URLS` to `turn:VPS_PUBLIC_IP:3478?transport=udp`. Read the generated secret directly on the VPS with `sudo cat /opt/kieltech-turn/turn_shared_secret` and enter that value as `TURN_SHARED_SECRET` in the backend secret settings. Do not paste it into this repository, frontend configuration, or chat. Restart/redeploy the backend after saving both values.
5. Test using separate learner and proctor accounts from the deployed site. Confirm both can establish a live session, then confirm the session ends cleanly. If it cannot connect, check the VPS and provider firewalls, Coturn logs, and whether the learner network permits UDP. Live proctoring remains unavailable until the relay and backend settings are deployed correctly.

This pilot has no TURN/TLS listener. Adding `turns:` support requires a DNS name, certificate provisioning/renewal, TLS listener configuration, and opening the appropriate TCP port. Keep the current relay-only behavior; do not add public STUN/TURN fallbacks.

The browser uses self-hosted MediaPipe and Silero models for local face-presence, sustained eye-direction, and sustained speech-like-audio estimates. Camera frames remain local and the speech model does not transcribe speech. For speech segments of at least five seconds, a bounded sample (up to 15 seconds) may be sent to the school backend for VoxLingua107 language identification. The backend downloads and caches the 83 MB ONNX model outside the frontend assets; it does not download the model to learners' devices. The audio sample is processed in memory and discarded after inference; only a confident language label and event timestamp are saved as contextual activity metadata. No transcript or audio is retained by the language-identification service. Backend inference is optional, does not identify a speaker, and language labels never count as warnings; results can be wrong, especially for short clips, accents, or noisy audio. After consent, the microphone stream is also relayed to the assigned live proctor for real-time review. The gaze and speech models may be inaccurate: eye-direction estimates can be affected by normal eye movement, disability-related movement, lighting, camera placement, or device performance; nearby voices or other sounds may trigger speech detection, and quiet speech may be missed. Leaving the assessment page for at least one second, speech-like audio sustained for about one second (at most one speech warning every 30 seconds), and local estimates of looking away sustained for about three seconds count as automated warnings; a live proctor may also personally confirm incidents. The first three warnings prompt alerts. A fourth warning submits and tags the attempt for malpractice; the attempt receives no score, grade, or GP credit, and a rewrite of the same assessment is required. A second tagged attempt suspends the student's account for one week. Learners may request human review within 14 days and appeal within 14 days to a different authorized reviewer. Fullscreen and other limited browser/device events (focus, clipboard, connectivity, camera/microphone permission changes, and monitoring interruptions) are retained for up to 90 days as context and do not count as warnings.

The spoken-language model is an Apache-2.0 VoxLingua107 ECAPA-TDNN ONNX export based on [SpeechBrain's language-ID model](https://huggingface.co/speechbrain/lang-id-voxlingua107-ecapa), repackaged by [Vernacula](https://huggingface.co/christopherthompson81/voxlingua107-lid-onnx). Its model license is included at `licenses/VOXLINGUA-MODEL-LICENSE.txt`. The Express backend downloads the pinned model and label map on the first eligible language request, verifies their SHA-256 checksums, and caches them under `.server-models/` by default. Set `ASSESSMENT_LANGUAGE_MODEL_DIR` to a persistent backend disk path in production (for example, `/var/data/models/assessment-language` on a Render disk) so a backend restart does not download the model again. Ensure that disk has at least 100 MB free. These backend files are not included in the frontend build.

The server issues each attempt's deadline and validates it when answers are submitted; it also randomizes question order. The browser countdown is aligned to the server clock and recalculated from the absolute deadline, so delayed or suspended browser timers do not extend an attempt. A network interruption does not pause the deadline. Learners are warned that answers are not saved until submission; if automatic submission fails offline, they can reconnect and retry. A submission arriving after the server deadline is rejected, and the learner must start a new attempt.

Integrity events and human-review records are scheduled for deletion after 90 days. The Express backend performs cleanup at startup and every six hours; it must stay deployed and be able to access Firestore for retention to run. Learners can inspect their activity record and request a human review within 14 days after submission. If they disagree with the review, they can file one appeal within 14 days of the response; a different authorized reviewer must decide it. Review and appeal findings are contextual human records and do not alter assessment scores or progression.

This provides local browser checks and an optional consent-based live proctor, not recorded evidence or a secure lockdown browser. It cannot stop use of another device or establish who completed an attempt. Browser permissions let the app display live previews; media remains in the active browser session unless the learner separately requests live proctoring, and is discarded when monitoring stops or the page closes. Only assessment responses, limited integrity event metadata, and temporary proctoring connection metadata are saved.

## Course Breakdown and Practical Projects

The About page publishes each course's current stage titles, summaries, and stated duration estimates. The displayed course total is calculated by summing those stage estimates; it is a self-paced estimate, not measured contact hours, independently audited workload, or academic credit. Course codes and credit-like catalogue values are internal labels and do not represent awarded credit.

Each course page includes a suggested project and deliverables, a common rubric (requirements and working behavior 40%, technical quality 25%, testing and evidence 20%, documentation and communication 15%), and a signed-in, link-only project-submission form. Learners submit a public HTTPS link to a GitHub/GitLab repository or live demo, with optional notes; reviewers must be able to access the link. Administrators and the CEO & Founder can review submissions, score each criterion from 0 to 100, and provide feedback or request a revision. Project reviews are formative, separate from exam progression, and do not affect course-completion certificate eligibility. Submissions and reviews go through the authenticated Express API, and Firestore does not permit direct browser reads or writes to submission records.

For deployment, set `PUBLIC_APP_URL` to the public frontend origin so issued verification links point to the deployed website (the server falls back to `AUTH_CONTINUE_URL`). Set `VITE_API_BASE_URL` to the deployed Express API origin and include the frontend origin in `ALLOWED_ORIGINS`. The Firebase Admin service account used by the backend needs Firestore read/write permission for the server-managed certificate and project-submission collections and access to Firebase Authentication user records. Deploy `firestore.rules` to keep browser clients from accessing project submissions directly.

## Custom Authentication Emails (Local Express API)

Email/password registration sends a verification link through your SMTP server and requires verification before sign-in. Password-reset links are also generated by Firebase Admin and delivered through SMTP. Google sign-in continues to use Firebase Authentication directly.

Google users can add an email/password sign-in method from the in-app **Settings → Password and sign-in** section. They can then sign in with the same email and the new password while keeping Google sign-in available. Users who already have email/password sign-in can change their password there after confirming their current password. Enable the **Email/Password** provider in Firebase Authentication before using this feature; Firebase requires the account to have signed in recently for sensitive credential changes.

Google sign-in uses a popup on local `localhost` development to keep the sign-in flow on the local origin, and redirect sign-in on the hosted site. Add `localhost` to Firebase Authentication's authorized domains for local testing.

Firebase Hosting serves only the static site and does not run the Express email API. This setup is available during local development and on a standalone Node.js deployment; to use it on the hosted site, deploy the Express server to a Node host that permits SMTP connections and route `/api/auth/email-action` to it. Firebase Functions are not required for the local setup.

For local setup:

1. Copy `.env.example` to `.env` and set the Gmail/Google Workspace sender and SMTP app password. With Gmail, enable 2-Step Verification, create an app password, and use that value for `SMTP_PASS`; do not use your normal account password.
2. Place a Firebase service-account JSON file at the path set by `GOOGLE_APPLICATION_CREDENTIALS`. Keep it private and do not commit it. The server uses it only to verify Firebase ID tokens and generate password-reset and email-verification links.
3. Confirm the site URL in `AUTH_CONTINUE_URL` is an authorized domain in Firebase Authentication. Configure Firebase's email action handler/templates as needed; the generated secure links are delivered using your SMTP sender.
4. Run `npm run dev` and test registration and password reset. The public reset endpoint returns a generic response whether or not an account exists.

Keep all SMTP credentials and Firebase Admin credentials on the server. Never add them to frontend environment variables or browser code. A production backend host still needs those values entered as private environment secrets.

## Reviewed Curriculum Refresh

The GitHub Actions workflow in `.github/workflows/curriculum-refresh.yml` checks one trusted official source for each of the ten courses on January 1 and July 1 (09:00 UTC). It can also be started manually from the repository's **Actions** tab. A check records source metadata and a content fingerprint only; it does not copy external lesson text, edit courses, publish lessons, or change exam questions. The first check records a baseline, and later source changes create review proposals in Firestore. All ten source checks must complete for the workflow job to succeed.

To enable the scheduled workflow without Firebase Cloud Functions:

1. Push this project to the default branch of a GitHub repository and ensure GitHub Actions is enabled.
2. Create a dedicated Google Cloud service account for the `kieltech` project and grant it only the **Cloud Datastore User** (`roles/datastore.user`) role needed to read and write the curriculum monitor/proposal documents.
3. Create a JSON key for that service account, then add its entire JSON content as a GitHub repository Actions secret named `FIREBASE_SERVICE_ACCOUNT`. Do not commit the key or paste it into source files, workflow logs, or chat. Rotate or revoke the key if it is ever exposed.
4. Open **Actions → Curriculum source refresh → Run workflow** to run and verify the first job. Scheduled runs will then execute in January and July.

GitHub-hosted runner usage is free for public repositories; private repositories use the free Actions minutes included in their GitHub plan. This workflow does not deploy or invoke Firebase Functions. The existing admin page's manual refresh and publish/reject operations still use Firebase callable Functions and will not work until those backend callables are deployed or replaced by a separate authenticated backend. An administrator reviews each proposal, writes original teaching content (overview, prerequisites, basics, progressive lessons with two explained examples each, advanced and extra topics, source reference, and a lesson-based knowledge check), then explicitly publishes or rejects it. Only published updates appear to authenticated students. These supplementary knowledge checks do not modify official assessment scores. Existing course stages, student progress, and official exams remain unchanged.

## Admin Operations Dashboard

An account with an effective `admin` or `owner` role sees its role tag in the header. Selecting that tag opens its role dashboard. A hamburger inside the role dashboard opens a right-side navigation drawer; the existing student navigation remains on the left. Administrators can open the admin dashboard and Curriculum review from that drawer. Only the CEO & Founder account can open **Manage workers** there. The admin dashboard provides recent student profiles, synced course progress, assessment outcomes, and a timeline of selected learning and account events. Reports are capped at 250 records per category. Assessment history and progress are read from the existing per-user `results` and `progress` subcollections.

Workers with an active vacancy assignment see their role tag in the header; selecting it opens their work dashboard. Its hamburger opens a right-side drawer with **My work dashboard**, showing only their assigned vacancy. The CEO & Founder can view all active vacancies and manage vacancies and assignments. Vacancy-specific job pages are not implemented yet. Removing an assignment requires a dismissal reason; the backend sends it to the worker's Firebase account email through the configured SMTP server before deleting the assignment. If email delivery fails, the assignment remains active. This does not disable the worker's Firebase account.

The activity timeline records sign-ins, account creation and sign-outs, course and stage selections, assessment starts and submissions, and lesson bookmark changes. It is academic telemetry, not a tamper-proof security audit log; the activity events do not collect code answers, keystrokes, or private content. Students can create only events attributed to their own account, while administrators and owners can read the global activity collection.

Deploy the updated Firestore rules before using the dashboard against the hosted Firebase project:

```sh
npx firebase-tools deploy --only firestore:rules,firestore:indexes
```

The rules authorize administrator and owner reads using `user_roles/{uid}` (falling back to the legacy profile role where no role document exists) and do not allow users to change their own role. The index definitions support the dashboard's latest progress and assessment queries. New activity logging and dashboard reads will not work against the hosted project until the rules and indexes are deployed and the indexes finish building.

## Owner and Administrator Roles

Roles are managed server-side in `user_roles/{Firebase UID}`. Clients cannot read or write these documents. The Express backend verifies Firebase ID tokens and uses Firebase Admin credentials for role checks and updates. The `users/{uid}.role` field remains a read-only compatibility fallback for existing administrators when no `user_roles` document exists.

To bootstrap the first owner once:

1. Sign in to KielTech Academy with the Google account that should own the platform.
2. Find that account's Firebase UID in Firebase Authentication, then create `user_roles/{UID}` in Firestore with `role: "CEO & Founder"` (exact spelling and capitalization).
3. Deploy the updated Firestore rules and deploy the Express backend with its Firebase Admin service-account credentials.
4. Sign out and back in. The **CEO & Founder** role tag appears in the header. Select it to open the CEO & Founder dashboard, then use the dashboard hamburger to open the right-side menu for all-worker vacancies, Curriculum review, and **Manage workers**.

The owner-management page lists Google-linked Firebase Authentication accounts, creates and removes vacancies, and assigns one vacancy per worker account. It can grant or revoke only the `admin` role; it cannot assign, modify, or revoke `CEO & Founder`. The API rejects self-role changes and founder-target changes. Firestore rules check `user_roles` first and treat it as authoritative, so recording `role: "student"` there revokes a legacy admin role too. All role changes are made with the backend Admin SDK; browser clients remain denied access to `user_roles`.

This feature requires the Node/Express backend to be deployed and reachable at the same origin for `/api/account/role`, `/api/work/dashboard`, and `/api/owner/*`. Its service account needs permission to read and write Firestore role, assignment, and vacancy documents and to look up/list Firebase Authentication users. SMTP settings are also required to email dismissal notices. Firebase Hosting by itself serves only static files and does not run these endpoints. Keep the service-account key and SMTP credentials private and provide them to the backend as secrets or protected file paths, never as frontend settings.
