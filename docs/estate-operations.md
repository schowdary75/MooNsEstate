# Estate operations

## Rollout

Back up MySQL and rehearse the release against a staging copy. Use Node 22.22, run npm ci in server and client, and run npx prisma migrate deploy followed by npx prisma generate in server. Verify migration 20261225000100_estate_lifecycle, organization memberships and existing inventory links before allowing writes. Keep provider credentials out of source control. Local launcher databases are separate development environments.

## Intake

In Leads, use Capture & routing to register each source, campaign and project. Share public enquiry links with customers. For a private connector, store the one-time channel key securely and POST JSON to /api/capture/{channelId} over HTTPS with x-lead-key. Reuse the eventId for retries.

```json
{"eventId":"portal-329","name":"Sample buyer","email":"buyer@example.test","location":"Hyderabad","budget":7000000,"days":60,"interest":"Interested","consent":false}
```

Map approved 99acres, Magicbricks, LinkedIn, X and Snapchat feeds through the connector. It requires a name and phone or email. Enter calls and walk-ins in Add lead. For Google lead forms use a private Google channel, its key as google_key and the native lead_id, user_column_data and gcl_id fields. Connect Meta with the signed /api/webhooks/meta callback and authorized page credentials. Check form and webhook tests before spending on ads.

Record consent only when permission covers contact and ad measurement. Unknown consent is the default. Normalized matches retain enquiry history. Conflicting identifiers require review. Set each team member's availability and assignment criteria. The most specific matching group rotates assignments. Daily rows group by enquiry date and show current pipeline progress.

## Follow-up and measurement

Configure approved WhatsApp, Twilio SMS and Resend email templates and credentials before enabling the scheduled worker with ESTATE_OUTREACH=enabled. Instagram, Snapchat and X open external profiles for manual follow-up. Test with internal recipients first.

Configure the Meta dataset and Conversions API credentials. For Google Data Manager configure customerId, OAuth clientId, clientSecret and refreshToken with Data Manager access. Map Lead, QualifiedLead, SiteVisitCompleted, BookingCompleted and Purchase to conversion action IDs. Google dispatch uses [events:ingest](https://developers.google.com/data-manager/api/reference/rest/v1/events/ingest). Check submitted request IDs in provider diagnostics before relying on attribution. Submission alone does not establish a match or a credited sale.

## Inventory and service

Choose a project and Availability. Select a unit in the grid or 3D site. Generated positions and interiors are illustrations. For exact geometry attach a self-contained HTTPS GLB under 30 MB with CORS access for the application origin. Use approved plans and access-controlled document links. Confirm server availability before quoting. Use the deal flow for reservations, manager approval and close.

Verify customer access in the resident portal with a test buyer or tenant. Check service requests against assigned work orders. Reconcile receipts, lease balances, journals and reversals with source documents. Finance entries and reports support management review. Bank transfers, payroll runs and statutory filing remain external.
