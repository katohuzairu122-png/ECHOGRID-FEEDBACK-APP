# OD-37 block 5 — business images: designer pickers and customer delivery

Business customization of logo, background and product imagery, end to end, on the existing asset registry, card-design persistence and shared card face. Appearance only; rules, balances and progress are untouched.

## What changed
- **Customer delivery (API).** `GET /loyalty/me/accounts/:businessId/programme/media/:slot` (slot = `logo` | `background` | `product`). The customer names a slot, never an asset: the server resolves it from the business's PUBLISHED design for its ACTIVE programme, tenant-scoped, `ready` assets only, checksum re-verified, `private`, `nosniff`, sandbox CSP. Requires the customer to be a member of that business. Behind the existing `BUSINESS_ASSETS_ENABLED` switch (generic 404 when off) and an `ASSET_BUCKET` binding (503 when absent). `GET …/programme` now also returns `imageSlots` (which slots can be shown); it never returns an asset id.
- **Customer delivery (web).** Same-origin proxy `/loyalty/dashboard/:businessId/programme-media/:slot` forwards the customer token to that one API path; only the three slot names and a UUID are accepted, only an image comes back, any failure is a plain 404 (the card simply shows without the image). The customer card faces (points, stamps, milestones, streak, missions, off-peak) render the images.
- **Designer.** Image pickers for logo, background and product picture (choose from the business's own ready images of the matching kind), an upload control (existing `POST /business-assets`: type sniffing, metadata stripping and per-kind limits are the API's), and a live preview. Staff preview goes through `/dashboard/loyalty/card/asset/:id` (tenant-scoped content route). When the image feature is off or unconfigured the designer says so and keeps colours, layout and text working. The designer form emits only UUID-shaped asset ids; the API still re-checks ownership, kind and readiness at publish.
- Card face: background image URL is now quoted/escaped in CSS.

## Not in this block
- Stamp images (the face uses the stamp icon set and colours) and QR on the customer card.
- Nothing is provisioned: no bucket, no flag change. Until an Owner-approved staging bucket and `BUSINESS_ASSETS_ENABLED` exist, the designer shows "not available" and customer cards have no images.
- Image content moderation beyond the existing technical validation is not added.

## Verification
See the completion report. Screenshots use synthetic images (`od37-business-images-screenshots/`); in the designer screenshot the preview URLs are asserted and then swapped for the synthetic images because the static fixture cannot serve the proxy. Final visual acceptance remains with the Owner.
