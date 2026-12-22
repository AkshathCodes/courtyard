# Facilities and vehicles

GET /api/amenities?date=YYYY-MM-DD returns [{id,name,description,open_hour,close_hour,requires_approval,fee_cents,slots:[{hour,available}]}]. Hours and booking dates use UTC. Past dates and elapsed hours today are unavailable.

POST /api/amenities {name,description,open_hour,close_hour,requires_approval?,fee_cents?} is admin only; optional fields default to false and 0.

GET /api/bookings returns current and recent [{id,name,date,hour,duration,comment,status,unit,fee_cents}], scoped to current unit and owner except admin. Each row is one occurrence and fee_cents is the total fee for that occurrence (hourly fee times duration).

POST /api/bookings {amenity_id,date,hour,duration?,weeks?,comment?} returns {id,status,count}; duration defaults to 1 and ranges from 1 to 6 hours, weeks defaults to 1 and ranges from 1 to 12 including the first week, and comment is optional up to 400 characters. The response id/status identify the first occurrence and count is the number created. Each weekly occurrence is a separate booking with its own decision, cancellation, fee, and bill. The full series is atomic: an overlap or unavailable hour rejects every occurrence. Pending and booked duration ranges hold all covered hours. Admin POST /api/bookings/:id/decision {approve:boolean} returns {id,status,bill_id}; confirmation of a fee facility with or without admin approval creates an itemized due bill in the same transaction, with quantity equal to duration and hourly unit fee. Residents can cancel pending or unbilled booked reservations with POST /api/bookings/:id/cancel {}; bill-issued reservations require desk assistance.

GET /api/vehicles returns [{id,owner_id,plate,model,locked,approved,unit,history:[{direction,created_at}]}], scoped to current unit except guard/admin.

POST /api/vehicles {plate,model}, POST /api/vehicles/:id/lock {locked:boolean}, POST /api/vehicles/:id/move {direction:'in'|'out'} guard/admin only, locked blocks movement.

New vehicles wait for approval. POST /api/vehicles/:id/approve {} admin. Until then a vehicle cannot be locked or moved, and it does not stop another home from registering the same plate. Only one vehicle per plate can be approved on a site, ignoring spaces and punctuation. Vehicles registered before approval was added stay approved.

POST /api/vehicles/:id/remove {} owner or admin. Admin removal alerts the unit.

POST /api/bus {unit_id,direction:'pickup'|'dropoff'} guard/admin alerts unit. Each write returns {id} or updated record.

GET /api/qr?text=... returns SVG for same-origin links or pass codes.

Guards can search by plate with `GET /api/vehicles?plate=ABC`.
