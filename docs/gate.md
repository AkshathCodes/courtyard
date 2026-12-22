# Gate API

All endpoints are under `/api/gate`. Authenticated site membership is required.

The pass, staff pass and material lists return every open record plus the latest 100 of any status. A home can hold 50 open records of each kind. Creating another returns 409.

- `GET /passes` returns passes visible to the resident's unit or all site passes for a guard/admin. Each item: `{id, visitor_name, phone, purpose, pass_type, status, valid_from, valid_until, unit_id, created_by, checked_in_at, checked_out_at}`. Residents also receive `code`, a random value that only their home can read.
- `GET /passes?code=...` returns the pass with that code, or an empty list. The visitor QR contains `courtyard-pass:` followed by the code, and the gate scanner accepts nothing else. Pass numbers are sequential, so a number alone does not identify a visitor.
- `POST /passes` resident creates a preapproval for their unit. Body: `{visitor_name, phone?, purpose, pass_type: "visitor"|"delivery", valid_from, valid_until}`. Returns the pass. The start may be scheduled up to 30 days ahead; duration is at most 24 hours.
- `POST /walk-ins` guard records an arriving walk-in. Body: `{visitor_name, phone?, purpose, pass_type: "visitor"|"delivery", unit_id}`. Returns a pending pass; resident can approve/deny it.
- `POST /passes/:id/decision` resident of the pass unit or admin decides. Body: `{decision: "approve"|"deny", valid_until?}`. Approval creates an expiring guest pass; the start may be scheduled up to 30 days ahead and duration is at most 24 hours.
- `POST /passes/:id/check-in` and `POST /passes/:id/check-out` guard records entry/exit; an approved, currently valid pass may check in once and check out once. Returns `{pass, event}`.
- `POST /passes/:id/cancel` resident cancels an approved, unexpired pass for their own unit that has not checked in. Returns `{id, status: "cancelled"}`. Guards cannot cancel passes.
- `GET /events` guard/admin returns the latest 100 audit events for this site.
- `GET /history` returns the latest 100 visitor and domestic staff movement events. Residents see only their unit; guards/admin see the site. Each item: `{id, event_type, created_at, name, details}`.
- `GET /materials` resident sees their unit's material movement records; guard/admin sees site records. Each item: `{id, unit_id, carrier, description, has_photo, status, created_at}`.
- `POST /materials` resident creates `{carrier, description, photo?}` for their unit. Optional photo must be a JPEG, PNG, or WebP data URL under 1 MB. New records are active and expire after 24 hours.
- `GET /materials/:id/photo` returns the image for an authorized viewer. `GET /passes?id=123` looks up an individual pass within the same access scope.
- `POST /materials/:id/revoke` resident of the unit or admin revokes an active record. `POST /materials/:id/release` guard/admin releases it. Either action can transition an active record once and alerts the unit.
- `GET /parcels` resident sees their unit's parcels; guard/admin sees site parcels. `POST /parcels` guard records `{unit_id, recipient_name, description}` and returns the parcel. `POST /parcels/:id/collect` resident of the parcel unit records collection; returns `{id, collected_at, collected_by}`.
- `GET /staff-passes` resident sees their unit's active passes; guard/admin sees site passes. `POST /staff-passes` resident creates `{staff_name, purpose, valid_from, valid_until}` for their unit (max 30 days). `POST /staff-passes/:id/revoke` resident owner or admin revokes. Guard endpoints `POST /staff-passes/:id/check-in` and `POST /staff-passes/:id/check-out` record attendance when the pass is valid and active. Returns `{pass, event}`.
- `GET /staff-passes/:id/attendance` returns the latest 100 `{id, event_type, created_at}` records. Residents can read passes for their unit; guard/admin can read site passes.

Dates are ISO-8601 timestamps. Errors use the application standard `{error}` response.
