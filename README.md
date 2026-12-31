# Skybeam CRM by InOrigin

Single-admin INR billing CRM with SQLite storage. This project runs independently of the studio portfolio.

## First launch

Use Node.js 24. From the extracted folder, run `npm ci` and `npm start`. Local address is http://127.0.0.1:3100/. The server automatically enters setup when it has no saved configuration. The equivalent command `npm run setup` also starts the server.

1. Open the final address where the CRM will be used. Read the one-time code with `cat data/setup-code.txt` on the server or use your own SETUP_CODE from the host's secret manager. On Windows, open the file in a text editor. Never send this code to a client. The generated code is invalidated once the owner is registered.
2. Create the administrator password (at least 14 characters). Store it in a password manager. Enter the business name, address, tax details if applicable, billing email and document terms. Review these before issuing an invoice.
3. Connect Razorpay or skip. Enter the live key ID, key secret and webhook secret. The application checks API access by reading one order listing and does not initiate a charge. In Razorpay, enable automatic capture and register the exact webhook address shown for payment.captured and order.paid. Choose the same webhook secret there. Only captured payments count as paid. Credentials alone cannot verify delivery of the webhook.
4. Connect SMTP or skip. Choose the outgoing mail host, port, encryption, username, app password and sender address. Common combinations are port 587 with STARTTLS or 465 with TLS. The app verifies TLS and authentication without emailing a customer. Confirm the sender address is permitted by the provider.
5. The Settings menu lets you edit the billing profile and connect or replace each integration later. Existing invoices retain their billing details. When the wizard is finished, future starts go to sign-in. There is no preconfigured password, sample ledger or simulated checkout.

## Publish

Use a single persistent Node instance and an HTTPS domain. Static hosting and ephemeral storage will not work. Run `npm ci --omit=dev` followed by `npm start`. Set HOST=0.0.0.0 for a platform that provides a private ingress and TLS. PORT defaults to 3100. Mount a persistent directory for DATA_DIR. A Dockerfile is provided with /app/data as its volume. Set SETUP_CODE to a random secret of at least 16 characters before the first deployment if server files aren't accessible.

Complete the wizard on the permanent domain. The CRM binds login, links and webhooks to that origin. For separate local testing, use a separate data directory. If using a prefix, set BASE_PATH=/crm and strip that prefix at the reverse proxy, preserving the browser Origin header. Otherwise host at the domain root. Use the public address for clients and webhooks. An owner-only preview cannot receive public webhooks.

The admin password is stored as a salted scrypt hash. Provider credentials are encrypted in live.sqlite. By default the encryption key is generated in data/settings.key. For a separate key, configure SETTINGS_KEY as 64 random hexadecimal characters before first launch. Keep the key and database together when restoring, protect them from public access, and back them up securely. The ledger itself contains client data. Use encrypted storage and a single application process. The session cookie lasts eight hours. Secure the host, reverse proxy and backups. There is no password recovery by email.

## Projects and documents

- Create a project with a client, fee and scope. Add optional deliverables with amounts totaling the project fee. The schedule accepts up to four lines such as "50% On approval". This is document text. It does not cause automatic charges.
- Open a project for its quotation PDF, valid for 14 days from generation. Quotations reflect the current project. Keep a copy of any version sent.
- Issue an invoice for 50%, the unbilled balance or a custom amount. Download the PDF, copy its private link or send the invoice with its PDF attached. The payment page reflects the current status. Anyone with the link can see the associated billing information. Share privately.
- Without Razorpay the payment page still provides the PDF. Record an externally received bank transfer only after checking its unique reference and full amount. Once a Razorpay order is started, use the capture webhook or Check Razorpay payment. Manual entry and voiding are then locked to prevent duplicate collection.
- After payment the receipt is queued automatically if SMTP is connected. Otherwise it stays Unsent until you choose to send it from the outbox. Failed emails retry up to five attempts. Sent indicates SMTP acceptance, not guaranteed inbox delivery.
- The PDF generator follows the supplied quotation layout with editable details and blank signature lines. It does not calculate GST, file returns, or handle refunds and disputes. Confirm the document and tax requirements of your business before billing.

Run `npm test` for offline tests of the ledger and provider flows. They use temporary data and mocked payment and email endpoints. No real transactions are initiated.
