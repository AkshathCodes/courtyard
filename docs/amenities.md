# Facilities and vehicles

GET /api/amenities?date=YYYY-MM-DD returns [{id,name,description,open_hour,close_hour,requires_approval,fee_cents,slots:[{hour,available}]}]. Hours and booking dates use UTC. Past dates and elapsed hours today are unavailable.

POST /api/amenities {name,description,open_hour,close_hour,requires_approval?,fee_cents?} is admin only; optional fields default to false and 0.

GET /api/bookings returns current and recent [{id,name,date,hour,status,unit,fee_cents}], scoped to current unit and owner except admin.

POST /api/bookings {amenity_id,date,hour} returns {id,status}; status is pending for approval amenities and booked otherwise. Pending and booked bookings hold their slot. Admin POST /api/bookings/:id/decision {approve:boolean} returns {id,status,bill_id}; confirmation of a fee facility with or without admin approval creates an itemized due bill in the same transaction. Residents can cancel pending or unbilled booked reservations with POST /api/bookings/:id/cancel {}; bill-issued reservations require desk assistance.

GET /api/vehicles returns [{id,owner_id,plate,model,locked,unit,history:[{direction,created_at}]}], scoped to current unit except guard/admin.

POST /api/vehicles {plate,model}, POST /api/vehicles/:id/lock {locked:boolean}, POST /api/vehicles/:id/move {direction:'in'|'out'} guard/admin only, locked blocks movement.

POST /api/vehicles/:id/remove {} owner.

POST /api/bus {unit_id,direction:'pickup'|'dropoff'} guard/admin alerts unit. Each write returns {id} or updated record.

GET /api/qr?text=... returns SVG for same-origin links or pass codes.

Guards can search by plate with `GET /api/vehicles?plate=ABC`.
