# Clevin's Fast Food — M-Pesa backend starter

This is a sandbox-first backend starter, not a live payment service.

## Features
- Daraja OAuth token generation on the server.
- M-Pesa Express STK Push initiation.
- Asynchronous callback handling.
- Payment status endpoint; only a callback with ResultCode 0 marks a payment PAID.
- SQLite payment record storage.

## Before testing
1. You currently have a personal M-Pesa number only. For production merchant STK Push, obtain a Clevin's Fast Food Buy Goods Till or PayBill and complete Safaricom Go-Live onboarding.
2. Confirm the sandbox shortcode and passkey in your Daraja Test Credentials. `174379` is a common Safaricom sandbox shortcode; use the exact values shown in your dashboard.
3. The callback URL must be publicly reachable over HTTPS. Localhost cannot receive Safaricom callbacks.
4. This starter does not yet create food orders or calculate menu totals server-side. Before launch, the backend must derive the amount from trusted menu/order data, not trust a browser-supplied amount.
5. For production, use a persistent managed database or persistent disk, backups, monitoring, HTTPS, and Safaricom's current callback/IP security guidance.

## Run locally
Requires Node.js 20+.

```bash
npm install
cp .env.example .env
```

Fill `.env` locally with your sandbox Consumer Key, Consumer Secret, Passkey, shortcode and a public HTTPS callback URL. Never send credentials in chat or commit `.env` to Git.

```bash
npm start
```

Health check: `GET /api/health`

Initiate a sandbox test:
```bash
curl -X POST http://localhost:3000/api/payments/stk-push \
  -H "Content-Type: application/json" \
  -d '{"phoneNumber":"2547XXXXXXXX","amount":1,"orderReference":"TEST001"}'
```

Use the test values and phone prescribed by Daraja's sandbox simulator. Sandbox is not a real customer payment.

## Website API
POST `/api/payments/stk-push` JSON:
`{"phoneNumber":"07XXXXXXXX","amount":1,"orderReference":"ORDER001"}`

Response contains `paymentId` and `status: PENDING`. Poll `GET /api/payments/{paymentId}`. Display success only for server status `PAID`; `PENDING` is not proof of payment.

## Hosting secrets
Set the variables from `.env.example` in your hosting provider's encrypted environment-variable settings. Do not put secrets in browser JavaScript.
